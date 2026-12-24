import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api } from "@/api/client";
import type { Usage } from "@/api/types";
import { USAGE_PERIODS } from "@/features/usage/UsagePage";
import { compact, count } from "@/shared/format";
import { t } from "@/shared/i18n";
import { inputClass } from "@/shared/ui";
import { useOffice } from "@/store/office";

import { HEAT_GRADIENT } from "./heat";

/** Leyenda y tabla del mapa de calor; mientras está montada, las salas se tiñen según su consumo. */
export function HeatLayer() {
  const [period, setPeriod] = useState<Usage["period"]>("week");
  const rooms = useOffice((s) => s.snapshot?.office.rooms ?? []);
  const { data } = useQuery({ queryKey: ["usage", period], queryFn: () => api.get<Usage>(`/usage?period=${period}`) });
  useEffect(() => {
    useOffice.getState().setHeat(Object.fromEntries((data?.by_room ?? []).map((row) => [row.key, row.tokens])));
  }, [data]);
  useEffect(() => () => useOffice.getState().setHeat(null), []);
  const tokens = new Map((data?.by_room ?? []).map((row) => [row.key, row.tokens]));
  const max = Math.max(...rooms.map((room) => tokens.get(room.id) ?? 0), 0);
  return (
    <section aria-label={t("Mapa de calor de tokens")} className="absolute bottom-3 right-3 w-60 space-y-1 rounded border border-ink-line bg-ink-soft p-2 text-xs shadow-lg">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{t("Tokens por sala")}</h2>
        <select aria-label={t("Periodo")} className={`${inputClass} !w-32 !py-0.5 !text-xs`} value={period} onChange={(e) => setPeriod(e.target.value as Usage["period"])}>
          {Object.entries(USAGE_PERIODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <div className="h-2 rounded" style={{ background: HEAT_GRADIENT }} aria-hidden />
      <p className="flex justify-between tabular-nums text-slate-300"><span>0</span><span>{compact(max)}</span></p>
      <details>
        <summary className="cursor-pointer">{t("Ver tabla")}</summary>
        <table className="w-full">
          <tbody>
            {[...rooms].sort((a, b) => (tokens.get(b.id) ?? 0) - (tokens.get(a.id) ?? 0)).map((room) => (
              <tr key={room.id}><td>{room.name}</td><td className="text-right tabular-nums">{count(tokens.get(room.id) ?? 0)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
