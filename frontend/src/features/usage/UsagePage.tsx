import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { api } from "@/api/client";
import type { Usage, UsageRow } from "@/api/types";
import { count, duration } from "@/shared/format";
import { t } from "@/shared/i18n";
import { ErrorNote, inputClass } from "@/shared/ui";
import { useOffice } from "@/store/office";

import { DayChart, RankBars } from "./charts";
import { PERIOD, useTokenLimits } from "./limits";
import { LimitMeter, TokenLimitField } from "./TokenLimitField";

export const USAGE_PERIODS: Record<Usage["period"], string> = {
  day: t("Hoy"),
  week: t("Esta semana"),
  month: t("Este mes"),
  all: t("Desde el principio"),
};

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded bg-ink-soft p-3">
      <p className="text-xs text-slate-300">{label}</p>
      <p className="text-2xl font-semibold text-slate-50">{value}</p>
      {hint && <p className="text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

export function UsagePage() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState<Usage["period"]>("week");
  const { data, error } = useQuery({ queryKey: ["usage", period], queryFn: () => api.get<Usage>(`/usage?period=${period}`) });
  const { limits } = useTokenLimits();
  const departments = useOffice((s) => s.snapshot?.departments ?? []);
  const { openAgent, openRoom } = useOffice.getState();
  const named = (rows: UsageRow[], gone: string) => rows.map((row) => ({ ...row, name: row.name || gone }));
  const others = limits.filter((l) => l.scope !== "company");
  return (
    <div className="page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title">{t("Consumo")}</h1>
        <select aria-label={t("Periodo")} className={`${inputClass} !w-48`} value={period} onChange={(e) => setPeriod(e.target.value as Usage["period"])}>
          {Object.entries(USAGE_PERIODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <ErrorNote error={error} />
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label={t("Tokens")} value={count(data.totals.tokens)} hint={t("{0} leídos · {1} escritos", count(data.totals.input), count(data.totals.output))} />
            <Tile label={t("Llamadas al modelo")} value={count(data.totals.calls)} />
            <Tile label={t("Tiempo de modelo")} value={duration(data.totals.seconds)} />
            <Tile label={t("Coste")} value={`${data.totals.cost_eur.toFixed(2)} €`} hint={t("Los modelos locales no cuestan dinero")} />
          </div>
          <div className="rounded bg-ink-soft p-3"><DayChart rows={data.by_day} /></div>
          <div className="grid gap-3 lg:grid-cols-2">
            <RankBars title={t("Por agente")} rows={named(data.by_agent, t("Agente dado de baja"))} onPick={(id) => openAgent(id, "cost")} />
            <RankBars title={t("Por sala")} rows={named(data.by_room, t("Sala eliminada"))} onPick={(id) => { openRoom(id); navigate("/"); }} />
            <RankBars title={t("Por objetivo")} rows={named(data.by_goal, t("Objetivo eliminado"))} onPick={(id) => navigate(`/goals/${id}`)} />
            <RankBars
              title={t("Por departamento")}
              rows={data.by_department.map((row) => ({ ...row, name: departments.find((d) => d.id === row.key)?.name ?? t("Sin departamento") }))}
            />
          </div>
        </>
      )}
      <section className="space-y-3 rounded bg-ink-soft p-3 text-sm">
        <h2 className="font-semibold">{t("Límites de tokens")}</h2>
        <p className="text-slate-300">
          {t("Son topes duros: si a una llamada no le alcanza, no se hace. El trabajo espera, te llega una petición para ampliar y, si la apruebas, sigue donde estaba.")}
        </p>
        <div className="grid gap-3 lg:grid-cols-2">
          <TokenLimitField scope="company" period="day" label={t("Toda la empresa, al día")} />
          <TokenLimitField scope="company" period="month" label={t("Toda la empresa, al mes")} />
        </div>
        {others.length > 0 && (
          <ul className="grid gap-3 lg:grid-cols-2">
            {others.map((limit) => (
              <li key={limit.id}>
                <button
                  className="underline-offset-2 hover:underline"
                  onClick={() => (limit.scope === "agent" ? openAgent(limit.scope_id) : navigate(`/goals/${limit.scope_id}`))}
                >
                  {limit.name || "—"} <span className="text-slate-300">{PERIOD[limit.period]}</span>
                </button>
                <LimitMeter used={limit.used} max={limit.max_tokens} label={limit.name} />
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-slate-400">{t("El tope de un agente se pone en su ficha y el de un objetivo, en su página.")}</p>
      </section>
    </div>
  );
}
