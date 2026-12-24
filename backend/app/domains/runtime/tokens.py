"""Qué ocurre con el trabajo cuando se agotan los tokens: se bloquea, se pide ampliar y se retoma."""

import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.util import as_uuid
from app.domains.agents import service as agents_service
from app.domains.approvals import service as approvals_service
from app.domains.audit import service as audit_service
from app.domains.finance.service import limits
from app.domains.office import service as office_service
from app.domains.runtime.queue import enqueue
from app.domains.tasks import service as tasks_service

EXTEND = "extend_tokens"
WAITING = "tokens"  # blocked_reason de las tareas a la espera de saldo
ROUND_TO = 1000


def _suggested(breach: limits.Breach) -> int:
    missing = max(breach.max_tokens // 2, breach.used + breach.needed - breach.max_tokens)
    return -(-missing // ROUND_TO) * ROUND_TO


async def _label(db: AsyncSession, company_id: uuid.UUID, scope: str, scope_id: uuid.UUID) -> str:
    if scope == "agent":
        return str((await agents_service.require(db, scope_id)).name)
    if scope == "goal":
        return (await tasks_service.get_goal(db, company_id, scope_id)).title
    return ""


async def request_extension(db: AsyncSession, company_id: uuid.UUID, agent_id: uuid.UUID, breach: limits.Breach) -> None:
    """Una petición por tope, no una por tarea; si el dueño ya dijo que no a ese tope, no se insiste."""
    await db.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"tokens:{breach.limit_id}"})
    since = limits.period_start(breach.period)
    for past in await approvals_service.of_type(db, company_id, EXTEND):
        same = past.payload["limit_id"] == str(breach.limit_id) and past.payload["max_tokens"] == breach.max_tokens
        if same and (past.status == "pending" or since is None or past.created_at >= since):
            return
    await approvals_service.create(
        db, company_id, requester_id=agent_id, task_id=None, action_type=EXTEND,
        payload={
            "limit_id": str(breach.limit_id), "scope": breach.scope, "period": breach.period,
            "name": await _label(db, company_id, breach.scope, breach.scope_id), "max_tokens": breach.max_tokens,
            "used": breach.used, "needed": breach.needed, "suggested": _suggested(breach),
        },
    )  # fmt: skip


async def apply_extension(db: AsyncSession, approval: Any, extra: int | None) -> None:
    if approval.status != "approved":
        return
    limit = await limits.get(db, as_uuid(approval.payload["limit_id"]))
    if limit is not None:
        wanted = limit.max_tokens + (extra or approval.payload["suggested"])
        await limits.put(db, limit.company_id, limit.scope, limit.scope_id, limit.period, wanted)
    await resume_waiting(db, approval.company_id)


async def set_limit(
    db: AsyncSession, company_id: uuid.UUID, scope: str, scope_id: uuid.UUID, period: str, max_tokens: int | None
) -> None:
    """El dueño cambia un tope: las peticiones sobre el anterior ya no tienen sentido."""
    if scope == "agent":
        await agents_service.get(db, company_id, scope_id)
    elif scope == "goal":
        await tasks_service.get_goal(db, company_id, scope_id)
    limit = await limits.put(db, company_id, scope, scope_id, period, max_tokens)
    for approval in await approvals_service.of_type(db, company_id, EXTEND):
        gone = await limits.get(db, as_uuid(approval.payload["limit_id"])) is None
        if approval.status == "pending" and (gone or (limit and approval.payload["limit_id"] == str(limit.id))):
            await approvals_service.decide(db, approval, True, "El dueño cambió el límite", "owner")
    await resume_waiting(db, company_id)


async def resume_waiting(db: AsyncSession, company_id: uuid.UUID) -> int:
    """Retoma lo que esperaba saldo si ya le alcanza: tras ampliar, quitar el tope o empezar otro periodo."""
    resumed = 0

    async def enough(agent_id: uuid.UUID | None, goal_id: uuid.UUID | None, needed: int) -> bool:
        left = await limits.free(db, company_id, agent_id, goal_id)
        return left is None or left >= needed

    for task in await tasks_service.waiting_tokens(db, company_id):
        reviewing = task.status == "in_review"
        who = task.reviewer_agent_id if reviewing else task.assigned_agent_id
        if not await enough(who, task.goal_id, task.tokens_needed):
            continue
        resumed += 1
        await tasks_service.set_status(db, task, "in_review" if reviewing else "pending")
        enqueue(db, "review_task" if reviewing else "run_task", task.id)
    goals = [g for g in await tasks_service.list_goals(db, company_id) if g.status == "waiting_tokens"]
    ceo = await agents_service.by_role(db, company_id, "ceo") if goals else None
    for goal in goals:
        if ceo is not None and await enough(ceo.id, goal.id, goal.tokens_needed):
            resumed += 1
            await tasks_service.set_goal_status(db, goal, "planning")
            enqueue(db, "plan_goal", goal.id)
    return resumed


async def usage(db: AsyncSession, company_id: uuid.UUID, period: str) -> dict[str, Any]:
    """Consumo por agente, sala, objetivo, departamento y día; todo sale de las trazas."""
    since = limits.period_start(period)
    groups = {name: await audit_service.usage(db, company_id, name, since) for name in ("agent", "room", "goal", "day")}
    agents = {str(a.id): a for a in await agents_service.list_active(db, company_id)}
    names = {
        "agent": {key: a.name for key, a in agents.items()},
        "room": {str(r.id): r.name for r in await office_service.list_rooms(db, company_id)},
        "goal": {str(g.id): g.title for g in await tasks_service.list_goals(db, company_id)},
    }
    for group, known in names.items():
        for item in groups[group]:
            item["name"] = known.get(item["key"], "")
    departments: dict[str, int] = {}
    for item in groups["agent"]:
        agent = agents.get(item["key"])
        key = str(agent.department_id) if agent and agent.department_id else ""
        departments[key] = departments.get(key, 0) + item["tokens"]
    totals = {
        key: sum(item[key] for item in groups["agent"])
        for key in ("tokens", "input", "output", "calls", "cost_eur", "seconds")
    }
    return {
        "period": period, "totals": totals, "by_agent": groups["agent"], "by_room": groups["room"],
        "by_goal": groups["goal"], "by_day": groups["day"],
        "by_department": [{"key": k, "tokens": n} for k, n in sorted(departments.items(), key=lambda i: -i[1])],
    }  # fmt: skip


async def overview(db: AsyncSession, company_id: uuid.UUID) -> list[dict[str, Any]]:
    found = await limits.overview(db, company_id)
    agents = {a.id: a.name for a in await agents_service.list_active(db, company_id)}
    goals = {g.id: g.title for g in await tasks_service.list_goals(db, company_id)}
    names = {**agents, **goals}
    return [{**item, "name": names.get(item["scope_id"], "")} for item in found]
