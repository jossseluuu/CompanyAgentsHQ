"""Topes de tokens: se comprueban antes de cada llamada, con lo gastado y lo que está en vuelo."""

import asyncio
import json
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.events import emit
from app.domains.audit import service as audit_service
from app.domains.finance.models import TokenLimit

TOOLS_PREAMBLE = 256  # lo que la plantilla del modelo añade en cuanto hay una herramienta
MESSAGE_FRAME = 16  # marcas de turno alrededor de cada mensaje
MIN_OUTPUT = 512  # con menos salida la respuesta llegaría cortada: mejor no llamar
WARN_AT = (100, 80)


@dataclass(frozen=True)
class Breach:
    limit_id: uuid.UUID
    scope: str
    scope_id: uuid.UUID
    period: str
    max_tokens: int
    used: int
    needed: int

    @property
    def message(self) -> str:
        whose = {"company": "la empresa", "agent": "el agente", "goal": "el objetivo"}[self.scope]
        return f"Límite de tokens de {whose}: {self.used} usados de {self.max_tokens} y hacen falta {self.needed}"


@dataclass(frozen=True)
class Grant:
    key: uuid.UUID
    max_output: int


@dataclass(frozen=True)
class _Flight:
    scopes: frozenset[uuid.UUID]
    tokens: int


# Reservas de este proceso. Con varios workers cada uno solo ve las suyas (ADR 0011).
_in_flight: dict[uuid.UUID, _Flight] = {}
_lock = asyncio.Lock()


def _tokens(text: str) -> float:
    """Al alza según el carácter: una letra es un tercio de token, pero cada cifra o emoji gasta el suyo."""
    letters = digits = marks = symbols = 0
    for char in text:
        if char.isdigit():
            digits += 1
        elif char.isalpha() or char.isspace():
            letters += 1
        elif char.isascii():
            marks += 1
        else:
            symbols += len(char.encode())
    return letters / 3 + digits + marks * 0.75 + symbols


def estimate(system: str, messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> int:
    """Tokens de entrada, por arriba; medido contra qwen3.5:4b (ADR 0011)."""
    size = _tokens(system) + _tokens(json.dumps([messages, tools], ensure_ascii=False, default=str))
    return int(size) + 1 + MESSAGE_FRAME * len(messages) + (TOOLS_PREAMBLE if tools else 0)


def period_start(period: str) -> datetime | None:
    today = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    return {"day": today, "week": today - timedelta(days=6), "month": today.replace(day=1)}.get(period)


async def used(db: AsyncSession, limit: TokenLimit) -> int:
    return await audit_service.tokens(
        db, limit.company_id, agent_id=limit.scope_id if limit.scope == "agent" else None,
        goal_id=limit.scope_id if limit.scope == "goal" else None, since=period_start(limit.period),
    )  # fmt: skip


async def applicable(
    db: AsyncSession, company_id: uuid.UUID, agent_id: uuid.UUID | None, goal_id: uuid.UUID | None
) -> list[TokenLimit]:
    stmt = select(TokenLimit).where(
        TokenLimit.company_id == company_id,
        or_(
            TokenLimit.scope == "company",
            and_(TokenLimit.scope == "agent", TokenLimit.scope_id == agent_id),
            and_(TokenLimit.scope == "goal", TokenLimit.scope_id == goal_id),
        ),
    )
    return list((await db.execute(stmt.order_by(TokenLimit.created_at))).scalars())


async def reserve(
    db: AsyncSession, company_id: uuid.UUID, agent_id: uuid.UUID, goal_id: uuid.UUID | None, prompt: int, max_output: int
) -> Grant | Breach | None:
    """Aparta los tokens de una llamada. None: otra llamada en curso los tiene apartados, hay que esperar."""
    async with _lock:
        flying = list(_in_flight.values())  # antes de consultar: lo que acabe mientras se cuenta dos veces, no cero
        room = max_output
        for limit in await applicable(db, company_id, agent_id, goal_id):
            spent = await used(db, limit)
            free = limit.max_tokens - spent
            needed = prompt + MIN_OUTPUT
            if free < needed:
                return Breach(limit.id, limit.scope, limit.scope_id, limit.period, limit.max_tokens, spent, needed)
            taken = sum(f.tokens for f in flying if limit.scope_id in f.scopes)
            if taken and free - taken < prompt + max_output:
                return None
            room = min(room, free - prompt)
        grant = Grant(uuid.uuid4(), room)
        scopes = frozenset(i for i in (company_id, agent_id, goal_id) if i)
        _in_flight[grant.key] = _Flight(scopes, prompt + room)
        return grant


async def breached(
    db: AsyncSession, company_id: uuid.UUID, agent_id: uuid.UUID | None, goal_id: uuid.UUID | None, needed: int
) -> Breach | None:
    """El primer tope sin saldo para `needed` tokens."""
    for limit in await applicable(db, company_id, agent_id, goal_id):
        spent = await used(db, limit)
        if limit.max_tokens - spent < needed:
            return Breach(limit.id, limit.scope, limit.scope_id, limit.period, limit.max_tokens, spent, needed)
    return None


def release(grant: Grant) -> None:
    _in_flight.pop(grant.key, None)


async def free(
    db: AsyncSession, company_id: uuid.UUID, agent_id: uuid.UUID | None, goal_id: uuid.UUID | None
) -> int | None:
    """Saldo más pequeño entre los topes que le tocan; None si no tiene ninguno."""
    left = [limit.max_tokens - await used(db, limit) for limit in await applicable(db, company_id, agent_id, goal_id)]
    return min(left, default=None)


async def get(db: AsyncSession, limit_id: uuid.UUID) -> TokenLimit | None:
    return await db.get(TokenLimit, limit_id)


async def company_day(db: AsyncSession, company_id: uuid.UUID) -> int | None:
    stmt = select(TokenLimit.max_tokens).where(
        TokenLimit.company_id == company_id, TokenLimit.scope == "company", TokenLimit.period == "day"
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def put(
    db: AsyncSession, company_id: uuid.UUID, scope: str, scope_id: uuid.UUID, period: str, max_tokens: int | None
) -> TokenLimit | None:
    """Fija el tope; None lo quita. Solo lo llama el dueño."""
    stmt = select(TokenLimit).where(
        TokenLimit.company_id == company_id, TokenLimit.scope == scope, TokenLimit.scope_id == scope_id,
        TokenLimit.period == period,
    )  # fmt: skip
    limit = (await db.execute(stmt)).scalar_one_or_none()
    before = limit.max_tokens if limit else None
    if max_tokens is None:
        if limit is not None:
            await db.delete(limit)
            limit = None
    elif limit is None:
        limit = TokenLimit(company_id=company_id, scope=scope, scope_id=scope_id, period=period, max_tokens=max_tokens)
        db.add(limit)
    else:
        limit.max_tokens = max_tokens
    await db.flush()
    await audit_service.record(
        db, company_id, "owner", "tokens.limit_changed", str(scope_id),
        {"scope": scope, "period": period, "before": before, "after": max_tokens},
    )  # fmt: skip
    await emit(db, "tokens.limits", {"scope": scope, "scope_id": scope_id})
    return limit


async def overview(db: AsyncSession, company_id: uuid.UUID) -> list[dict[str, Any]]:
    stmt = select(TokenLimit).where(TokenLimit.company_id == company_id).order_by(TokenLimit.created_at)
    return [
        {"id": limit.id, "scope": limit.scope, "scope_id": limit.scope_id, "period": limit.period,
         "max_tokens": limit.max_tokens, "used": await used(db, limit)}
        for limit in (await db.execute(stmt)).scalars()
    ]  # fmt: skip


async def warn(
    db: AsyncSession, company_id: uuid.UUID, agent_id: uuid.UUID | None, goal_id: uuid.UUID | None, owner: uuid.UUID
) -> None:
    """Avisa una vez al día por tope al cruzar el 80 % y el 100 %."""
    for limit in await applicable(db, company_id, agent_id, goal_id):
        spent = await used(db, limit)
        for percent in WARN_AT:
            if spent * 100 < limit.max_tokens * percent:
                continue
            kind = f"t{percent}:{limit.id.hex}"
            if not await audit_service.notified_today(db, owner, kind):
                whose = {"company": "de la empresa", "agent": "de un agente", "goal": "de un objetivo"}[limit.scope]
                title = f"Tokens {whose} al {percent} % de su límite"
                await audit_service.notify(db, company_id, kind, title, "/usage")
            break
