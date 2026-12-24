import { type FormEvent, useState } from "react";

import { count, share } from "@/shared/format";
import { t } from "@/shared/i18n";
import { Button, ErrorNote, Field, inputClass } from "@/shared/ui";

import { type LimitPeriod, type LimitScope, useTokenLimits } from "./limits";

export function LimitMeter({ used, max, label }: { used: number; max: number; label: string }) {
  const percent = share(used, max);
  const tone = percent >= 100 ? "bg-red-500" : percent >= 80 ? "bg-amber-500" : "bg-indigo-400";
  return (
    <div>
      <div
        role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(percent, 100)}
        className="h-2 overflow-hidden rounded-full bg-ink-line"
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.min(percent, 100)}%` }} />
      </div>
      <p className="mt-0.5 text-xs tabular-nums text-slate-300">
        {percent >= 100 ? "⛔ " : percent >= 80 ? "⚠ " : ""}
        {t("{0} de {1} tokens ({2} %)", count(used), count(max), percent)}
      </p>
    </div>
  );
}

/** Un tope: vacío significa sin límite. Al subirlo o quitarlo, lo que esperaba saldo sigue solo. */
export function TokenLimitField({
  scope, scopeId = null, period, label,
}: { scope: LimitScope; scopeId?: string | null; period: LimitPeriod; label: string }) {
  const { limits, save } = useTokenLimits();
  const current = limits.find((l) => l.scope === scope && l.period === period && (scope === "company" || l.scope_id === scopeId));
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const value = draft ?? (current ? String(current.max_tokens) : "");
  const apply = async (next: string) => {
    setError(null);
    try {
      await save(scope, scopeId, period, next === "" ? null : Number(next));
      setDraft(null);
    } catch (failure) {
      setError(failure);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void apply(value);
  };
  return (
    <form onSubmit={submit} className="space-y-1">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field label={label}>
            <input
              type="number" min="0" step="1" inputMode="numeric" className={inputClass} placeholder={t("Sin límite")}
              value={value} onChange={(e) => setDraft(e.target.value)}
            />
          </Field>
        </div>
        <Button type="submit" disabled={draft === null}>{t("Guardar")}</Button>
        {current && <Button onClick={() => apply("")}>{t("Quitar límite")}</Button>}
      </div>
      {current && <LimitMeter used={current.used} max={current.max_tokens} label={label} />}
      <ErrorNote error={error} />
    </form>
  );
}
