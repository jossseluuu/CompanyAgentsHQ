"""Contabilidad y topes de tokens: cuentan, frenan antes de llamar y el trabajo sigue al ampliar."""

import asyncio
import io
import json
import uuid
import zipfile
from datetime import timedelta

from sqlalchemy import func, select, update

from app.core.db import session_scope, utcnow
from app.domains.audit.models import Trace
from app.domains.company.models import Company
from app.domains.finance.service import limits
from app.domains.runtime import service as runtime_service
from app.domains.runtime.llm.base import LLMRequest, LLMResponse
from app.domains.runtime.llm.router import fake
from tests.conftest import Api, agent_id, settle
from tests.test_portability import exported, upload, wipe_company


def answer(text: str = "Texto", tokens_in: int = 100, tokens_out: int = 50, stop: str = "end_turn") -> LLMResponse:
    return LLMResponse(text, [], [{"type": "text", "text": text}], tokens_in, tokens_out, "fake", stop)


async def limit(api: Api, scope: str, period: str, tokens: int | None, scope_id: str | None = None) -> list[dict]:
    body = {"scope": scope, "scope_id": scope_id, "period": period, "max_tokens": tokens}
    return (await api.request("PUT", "/token-limits", 200, json=body)).json()


async def task_for(api: Api, role: str = "redactor") -> dict:
    task = await api.post("/tasks", {"title": "Trabajo", "instructions": "Haz algo", "agent_id": await agent_id(api, role)})
    await settle()
    return await api.get(f"/tasks/{task['id']}")


async def extensions(api: Api, status: str = "pending") -> list[dict]:
    return [a for a in await api.get(f"/approvals?status={status}") if a["action_type"] == "extend_tokens"]


async def tick() -> None:
    async with session_scope() as db:
        company = (await db.execute(select(Company))).scalar_one()
        await runtime_service.tick(db, company)
    await settle()


def test_estimate_stays_above_what_the_real_model_counted() -> None:
    """Entradas medidas con qwen3.5:4b: con un tercio por carácter, cifras y emojis se quedaban en la mitad."""
    numbers = json.dumps([{"id": i, "importe": i * 3.17, "fecha": f"2026-01-{i % 28 + 1:02}"} for i in range(60)])
    for text, real in ((numbers, 2047), ("☕🚀|--|--| ñ «» → " * 60, 799), ("Hola", 20)):
        messages = [{"role": "user", "content": [{"type": "text", "text": text}]}]
        assert real <= limits.estimate("Eres Ada.", messages, []) <= real * 3


async def test_auditor_waits_for_something_to_audit(api: Api) -> None:
    """Recién creada la empresa, el informe del auditor tenía ocupado el modelo mientras la CEO esperaba su turno."""

    async def reports() -> int:
        async with session_scope() as db:
            stmt = select(func.count()).select_from(Trace).where(Trace.kind == "audit_report")
            return (await db.execute(stmt)).scalar_one()

    await tick()
    assert await reports() == 0
    await api.post("/goals", {"title": "Boletín"})
    await settle()
    await tick()
    await tick()
    assert await reports() == 1


async def test_usage_adds_up_to_the_traces(api: Api) -> None:
    goal = await api.post("/goals", {"title": "Boletín"})
    await settle()
    await api.post(f"/goals/{goal['id']}/approve-plan", {})
    await settle()
    async with session_scope() as db:
        total = (await db.execute(select(func.sum(Trace.input_tokens + Trace.output_tokens)))).scalar_one()
        assert (await db.execute(select(func.count()).where(Trace.room_id.is_(None)))).scalar_one() == 0
        assert (await db.execute(select(func.count()).where(Trace.kind == "plan", Trace.goal_id.is_(None)))).scalar_one() == 0
    usage = await api.get("/usage?period=day")
    assert usage["totals"]["tokens"] == total > 0
    for group in ("by_agent", "by_room", "by_department", "by_day", "by_goal"):
        assert sum(item["tokens"] for item in usage[group]) == total, group
    assert usage["by_goal"][0]["name"] == "Boletín"
    assert usage["by_agent"][0]["tokens"] >= usage["by_agent"][-1]["tokens"]
    assert (await api.get("/company/status-bar"))["tokens_today"] == total


async def test_without_limits_nothing_is_capped(api: Api) -> None:
    assert (await task_for(api))["status"] == "done"
    assert all(r.max_tokens == fake.max_output for r in fake.requests)
    assert limits._in_flight == {}


async def test_hard_limit_stops_before_calling_and_extension_resumes(api: Api) -> None:
    await limit(api, "company", "day", 10)
    task = await task_for(api)
    assert (task["status"], task["blocked_reason"]) == ("blocked", "tokens")
    assert fake.requests == []  # ni una llamada
    agent = await api.get(f"/agents/{task['assigned_agent_id']}")
    assert agent["status"] == "idle" and agent["current_task_id"] is None
    other = await task_for(api, "desarrollador")
    assert other["blocked_reason"] == "tokens"
    pending = await extensions(api)
    assert len(pending) == 1  # una por tope, no una por tarea
    assert pending[0]["payload"]["scope"] == "company" and pending[0]["payload"]["needed"] > 10

    await api.post(f"/approvals/{pending[0]['id']}/decision", {"approve": True, "extra_tokens": 1_000_000})
    await settle()
    for blocked in (task, other):
        assert (await api.get(f"/tasks/{blocked['id']}"))["status"] == "done"
    assert (await api.get("/token-limits"))[0]["max_tokens"] == 1_000_010
    assert (await api.get("/audit/verify"))["valid"] is True
    types = {e["type"] for e in await api.get("/audit/events?limit=1000")}
    assert {"tokens.blocked", "tokens.limit_changed"} <= types


async def test_rejected_extension_is_not_asked_again(api: Api) -> None:
    await limit(api, "company", "day", 10)
    task = await task_for(api)
    pending = await extensions(api)
    await api.post(f"/approvals/{pending[0]['id']}/decision", {"approve": False})
    await tick()
    await task_for(api, "desarrollador")
    assert await extensions(api) == []
    assert (await api.get(f"/tasks/{task['id']}"))["blocked_reason"] == "tokens"
    # Cambiar o quitar el tope a mano también lo desbloquea.
    await limit(api, "company", "day", None)
    await settle()
    assert (await api.get(f"/tasks/{task['id']}"))["status"] == "done"


async def test_owner_change_settles_the_pending_request(api: Api) -> None:
    await limit(api, "company", "day", 10)
    await task_for(api)
    await limit(api, "company", "day", 1_000_000)
    await settle()
    assert await extensions(api) == []
    assert len(await extensions(api, "approved")) == 1
    assert (await api.get("/token-limits"))[0]["max_tokens"] == 1_000_000


async def test_a_new_day_gives_the_balance_back(api: Api) -> None:
    await limit(api, "company", "day", 3000)
    fake.push(answer("Uno", 2900, 50))
    await task_for(api)  # gasta casi todo; la revisión ya no cabe
    waiting = [t for t in await api.get("/tasks") if t["blocked_reason"] == "tokens"]
    assert [t["status"] for t in waiting] == ["in_review"]
    await tick()
    assert (await api.get(f"/tasks/{waiting[0]['id']}"))["status"] == "in_review"
    async with session_scope() as db:
        await db.execute(update(Trace).values(created_at=utcnow() - timedelta(days=2)))
    await tick()
    assert (await api.get(f"/tasks/{waiting[0]['id']}"))["status"] == "done"


async def test_goal_limit_covers_the_plan(api: Api) -> None:
    goal = await api.post("/goals", {"title": "Caro", "max_tokens": 10})
    await settle()
    assert (await api.get(f"/goals/{goal['id']}"))["status"] == "waiting_tokens"
    pending = await extensions(api)
    assert pending[0]["payload"]["name"] == "Caro"
    # Otro objetivo, sin tope, no se entera.
    free = await api.post("/goals", {"title": "Libre"})
    await settle()
    assert (await api.get(f"/goals/{free['id']}"))["status"] == "plan_review"
    await api.post(f"/approvals/{pending[0]['id']}/decision", {"approve": True, "extra_tokens": 100_000})
    await settle()
    assert (await api.get(f"/goals/{goal['id']}"))["status"] == "plan_review"


async def test_agent_limit_only_stops_that_agent(api: Api) -> None:
    redactor = await agent_id(api, "redactor")
    await limit(api, "agent", "day", 10, redactor)
    assert (await task_for(api))["blocked_reason"] == "tokens"
    assert (await task_for(api, "desarrollador"))["status"] == "done"
    assert (await api.get("/token-limits"))[0]["name"] == "Diego"


async def test_answer_cut_by_the_balance_is_not_delivered(api: Api) -> None:
    await limit(api, "company", "day", 3000)
    fake.push(answer("A medias", 1000, 1500, "max_tokens"))
    task = await task_for(api)
    assert fake.requests[0].max_tokens < fake.max_output
    assert task["blocked_reason"] == "tokens" and task["result_text"] == ""
    pending = await extensions(api)
    await api.post(f"/approvals/{pending[0]['id']}/decision", {"approve": True, "extra_tokens": 1_000_000})
    await settle()
    found = await api.get(f"/tasks/{task['id']}")
    assert found["status"] == "done" and "A medias" not in found["result_text"]


async def test_parallel_calls_never_overspend(api: Api, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    """Cuatro a la vez con saldo para pocas: cada una gasta todo lo que se le concede."""
    top = 20_000

    async def greedy(request: LLMRequest, on_text: object = None) -> LLMResponse:
        await asyncio.sleep(0.05)
        spent = limits.estimate(request.system, request.messages, request.tools)
        return answer("Texto", spent, request.max_tokens)

    monkeypatch.setattr(fake, "complete", greedy)
    await limit(api, "company", "day", top)
    for role in ("redactor", "desarrollador", "cfo", "chief_of_staff"):
        await api.post("/tasks", {"title": role, "agent_id": await agent_id(api, role)})
    await settle()
    used = (await api.get("/token-limits"))[0]["used"]
    assert top / 2 < used <= top
    assert limits._in_flight == {}


async def test_limits_warn_once_and_validate(api: Api) -> None:
    await limit(api, "company", "month", 1000)
    fake.push(answer("Texto", 900, 1))
    await api.request("PUT", "/token-limits", 422, json={"scope": "agent", "period": "day", "max_tokens": 5})
    unknown = {"scope": "agent", "scope_id": str(uuid.uuid4()), "period": "day", "max_tokens": 5}
    await api.request("PUT", "/token-limits", 404, json=unknown)
    await limit(api, "company", "month", 10_000)
    fake.forced.clear()
    fake.push(answer("Texto", 8500, 1), answer("Texto", 100, 1))
    await task_for(api)
    titles = [n["title"] for n in await api.get("/notifications")]
    assert titles.count("Tokens de la empresa al 80 % de su límite") == 1


async def test_servers_without_usage_are_estimated(api: Api) -> None:
    fake.push(answer("Texto", 0, 0))
    await task_for(api)
    async with session_scope() as db:
        first = (await db.execute(select(Trace).where(Trace.kind == "task"))).scalars().first()
    assert first is not None and first.input_tokens > 100


async def test_copies_from_before_the_limits_still_import(api: Api) -> None:
    source = zipfile.ZipFile(io.BytesIO(await exported(api)))
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as target:
        for name in source.namelist():
            if name == "data/token_limits.json":
                continue
            content = source.read(name)
            if name in ("data/tasks.json", "data/goals.json", "data/traces.json"):
                old = [{k: v for k, v in r.items() if k not in ("tokens_needed", "room_id")} for r in json.loads(content)]
                content = json.dumps(old).encode()
            target.writestr(name, content)
    await wipe_company()
    await api.request("POST", "/company/import", 201, **upload(buffer.getvalue()))
    assert await api.get("/token-limits") == []
