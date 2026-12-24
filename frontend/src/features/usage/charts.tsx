import { useState } from "react";

import type { UsageRow } from "@/api/types";
import { compact, count, duration } from "@/shared/format";
import { language, t } from "@/shared/i18n";
import { Empty } from "@/shared/ui";

const DAY = 86_400_000;
const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(language, { day: "numeric", month: "short", timeZone: "UTC" });

/** Los días sin actividad también cuentan: sin ellos, dos días lejanos parecerían seguidos. */
export function fillDays(rows: { key: string; tokens: number }[], last = new Date().toISOString().slice(0, 10)) {
  if (!rows.length) return [];
  const known = new Map(rows.map((row) => [row.key, row.tokens]));
  const end = Math.max(Date.parse(last), Date.parse(rows[rows.length - 1].key));
  const start = Math.max(Date.parse(rows[0].key), end - 59 * DAY);
  const days = [];
  for (let time = start; time <= end; time += DAY) {
    const key = new Date(time).toISOString().slice(0, 10);
    days.push({ key, tokens: known.get(key) ?? 0 });
  }
  return days;
}

export function DayChart({ rows }: { rows: UsageRow[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const days = fillDays(rows);
  if (!days.length) return <Empty>{t("Todavía no se ha llamado a ningún modelo en este periodo")}</Empty>;
  const max = Math.max(...days.map((d) => d.tokens), 1);
  const shown = days[hover ?? days.length - 1];
  return (
    <figure>
      <figcaption className="mb-2 flex justify-between text-sm">
        <span className="font-semibold">{t("Tokens por día")}</span>
        <span className="tabular-nums text-slate-300">{dayLabel(shown.key)}: {count(shown.tokens)}</span>
      </figcaption>
      <div className="flex gap-2">
        <div className="flex h-36 flex-col justify-between text-right text-xs tabular-nums text-slate-400" aria-hidden>
          <span>{compact(max)}</span><span>0</span>
        </div>
        <div className="flex h-36 flex-1 items-end gap-0.5 border-b border-t border-ink-line" onMouseLeave={() => setHover(null)}>
          {days.map((day, index) => (
            <div key={day.key} className="flex h-full flex-1 items-end justify-center" onMouseEnter={() => setHover(index)}>
              <div
                className={`w-full max-w-6 rounded-t ${index === hover ? "bg-indigo-300" : "bg-indigo-400"}`}
                style={{ height: day.tokens ? `max(2px, ${(day.tokens / max) * 100}%)` : 0 }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between pl-10 text-xs text-slate-400" aria-hidden>
        <span>{dayLabel(days[0].key)}</span>
        {days.length > 1 && <span>{dayLabel(days[days.length - 1].key)}</span>}
      </div>
      <details className="mt-1 text-xs text-slate-300">
        <summary className="cursor-pointer">{t("Ver tabla")}</summary>
        <table className="w-full">
          <tbody>
            {days.map((day) => <tr key={day.key}><td>{dayLabel(day.key)}</td><td className="text-right tabular-nums">{count(day.tokens)}</td></tr>)}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

export interface Ranked {
  key: string;
  name: string;
  tokens: number;
  calls?: number;
  seconds?: number;
}

/** Barras horizontales con su cifra al lado: la lista es a la vez gráfico y tabla. */
export function RankBars({ title, rows, onPick }: { title: string; rows: Ranked[]; onPick?: (key: string) => void }) {
  const [all, setAll] = useState(false);
  const max = Math.max(...rows.map((r) => r.tokens), 1);
  const visible = all ? rows : rows.slice(0, 8);
  return (
    <section className="rounded bg-ink-soft p-3">
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      {rows.length === 0 && <p className="text-sm text-slate-400">{t("Sin consumo en este periodo")}</p>}
      <ul className="space-y-1.5 text-sm">
        {visible.map((row) => (
          <li key={row.key} title={row.calls === undefined ? undefined : t("{0} llamadas · {1} de modelo", count(row.calls), duration(row.seconds ?? 0))}>
            <div className="flex justify-between gap-2">
              {onPick ? (
                <button className="truncate text-left underline-offset-2 hover:underline" onClick={() => onPick(row.key)}>{row.name}</button>
              ) : <span className="truncate">{row.name}</span>}
              <span className="tabular-nums text-slate-300">{count(row.tokens)}</span>
            </div>
            <div className="mt-0.5 h-2 rounded-r bg-indigo-400" style={{ width: `max(2px, ${(row.tokens / max) * 100}%)` }} aria-hidden />
          </li>
        ))}
      </ul>
      {rows.length > 8 && <button className="mt-2 text-xs underline" onClick={() => setAll(!all)}>{all ? t("Ver menos") : t("Ver los {0}", rows.length)}</button>}
    </section>
  );
}
