import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Response, UploadFile
from pydantic import BaseModel, Field

from app.core.db import Db
from app.core.errors import AppError
from app.core.util import row, rows
from app.domains.audit import service as audit_service
from app.domains.company.service import CompanyDep
from app.domains.finance import service
from app.domains.runtime import service as runtime_service

router = APIRouter(tags=["finance"])


class BudgetIn(BaseModel):
    category: str = Field(min_length=1, max_length=120)
    period: str = Field(pattern=r"^\d{4}-\d{2}$")
    amount_eur: Decimal = Field(ge=0)


class TokenLimitIn(BaseModel):
    scope: Literal["company", "agent", "goal"]
    scope_id: uuid.UUID | None = None
    period: Literal["day", "month", "total"]
    max_tokens: int | None = Field(ge=0, le=10**12)


@router.get("/usage")
async def usage(
    company: CompanyDep, db: Db, period: Literal["day", "week", "month", "all"] = "month"
) -> dict[str, Any]:
    """Tokens, llamadas y tiempo de modelo por agente, sala, objetivo, departamento y día."""
    return await runtime_service.usage(db, company.id, period)


@router.get("/token-limits")
async def token_limits(company: CompanyDep, db: Db) -> list[dict[str, Any]]:
    return await runtime_service.token_limits(db, company.id)


@router.put("/token-limits")
async def put_token_limit(body: TokenLimitIn, company: CompanyDep, db: Db) -> list[dict[str, Any]]:
    """Crea, cambia o, con max_tokens nulo, quita un tope. Lo que esperaba saldo se retoma si ya le alcanza."""
    if body.scope != "company" and body.scope_id is None:
        raise AppError("scope_id", "Indica de qué agente u objetivo es el límite", 422)
    scope_id = company.id if body.scope == "company" or body.scope_id is None else body.scope_id
    await runtime_service.set_token_limit(db, company.id, body.scope, scope_id, body.period, body.max_tokens)
    return await runtime_service.token_limits(db, company.id)


@router.get("/finance/dashboard")
async def dashboard(company: CompanyDep, db: Db, period: str = "month") -> dict[str, Any]:
    return await service.dashboard(db, company.id, period)


@router.post("/finance/entries/import", status_code=201)
async def import_entries(file: UploadFile, company: CompanyDep, db: Db) -> dict[str, int]:
    return {"imported": await service.import_csv(db, company.id, await file.read(), file.filename or "csv")}


@router.get("/finance/budgets")
async def budgets(company: CompanyDep, db: Db) -> list[dict[str, Any]]:
    return rows(await service.budgets(db, company.id))


@router.post("/finance/budgets", status_code=201)
async def add_budget(body: BudgetIn, company: CompanyDep, db: Db) -> dict[str, Any]:
    return row(await service.add_budget(db, company.id, body.category, body.period, body.amount_eur))


@router.get("/finance/export")
async def export(company: CompanyDep, db: Db) -> Response:
    data = await service.dashboard(db, company.id)
    lines = ["fecha,categoria,importe_eur,tipo"]
    lines += [f"{e['date']},{e['category']},{e['amount_eur']},{e['kind']}" for e in data["recent"]]
    return Response("\n".join(lines), media_type="text/csv",
                    headers={"Content-Disposition": "attachment; filename=finanzas.csv"})  # fmt: skip


@router.get("/costs")
async def costs(company: CompanyDep, db: Db, group_by: str = "agent") -> Any:
    since = datetime.now(UTC).date().replace(day=1)
    if group_by == "day":
        return await audit_service.spend_by_day(db, company.id, since)
    data = await service.dashboard(db, company.id)
    return data["ai_by_department"] if group_by == "department" else data["ai_by_agent"]
