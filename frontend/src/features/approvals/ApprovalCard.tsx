import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "@/api/client";
import type { Approval, Trace } from "@/api/types";
import { t } from "@/shared/i18n";
import { Badge, Button, ErrorNote, Field, inputClass } from "@/shared/ui";

import { describe } from "./describe";

const STATUS: Record<string, string> = {
  pending: t("Pendiente"),
  approved: t("Aprobada"),
  rejected: t("Rechazada"),
  expired: t("Caducada"),
};

export function useDecision(item: Approval) {
  const client = useQueryClient();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const decide = async (approve: boolean, comment = "", extraTokens?: number) => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/approvals/${item.id}/decision`, { approve, comment, ...(extraTokens ? { extra_tokens: extraTokens } : {}) });
    } catch (failure) {
      setError(failure);
    }
    await Promise.all([["approvals"], ["status-bar"], ["token-limits"]].map((queryKey) => client.invalidateQueries({ queryKey })));
    setBusy(false);
  };
  return { decide, error, busy };
}

export function Facts({ facts }: { facts: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
      {facts.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-slate-300">{label}</dt>
          <dd className="markdown max-h-32 overflow-y-auto">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ApprovalCard({ item }: { item: Approval }) {
  const { title, facts, extra } = describe(item);
  const { decide, error, busy } = useDecision(item);
  const [comment, setComment] = useState("");
  const [tokens, setTokens] = useState(extra ?? 0);
  const [showTrace, setShowTrace] = useState(false);
  const trace = useQuery({
    queryKey: ["trace", item.task_id],
    enabled: showTrace && Boolean(item.task_id),
    queryFn: () => api.get<Trace[]>(`/tasks/${item.task_id}/trace`),
  });
  const mine = item.status === "pending" && item.approver_agent_id === null;
  return (
    <article className="space-y-2 rounded border border-ink-line bg-ink-soft p-3 text-sm">
      <header className="flex justify-between gap-2">
        <div>
          <strong>{title}</strong>
          <p className="text-xs text-slate-300">{t("Lo pide {0}", item.requester_name)}</p>
        </div>
        <span><Badge>{STATUS[item.status] ?? item.status}</Badge></span>
      </header>
      <Facts facts={facts} />
      {item.comment && item.status !== "pending" && <p className="text-xs text-slate-300">{t("Comentario")}: {item.comment}</p>}
      {item.task_id && <Button onClick={() => setShowTrace(!showTrace)}>{t("Ver la traza")}</Button>}
      {showTrace &&
        trace.data?.map((step) => (
          <p key={step.id} className="text-xs text-slate-300">
            {t("Paso")} {step.step} · {step.model}: {step.output.slice(0, 160)} {step.tool_calls.map((c) => c.name).join(", ")}
          </p>
        ))}
      <ErrorNote error={error} />
      {mine && (
        <div className="space-y-2">
          {extra !== null && (
            <Field label={t("Tokens que añades al límite")}>
              <input type="number" min="1" step="1" className={inputClass} value={tokens} onChange={(e) => setTokens(Number(e.target.value))} />
            </Field>
          )}
          <div className="flex gap-2">
            <input aria-label={t("Comentario")} className={inputClass} placeholder={t("Comentario")} value={comment} onChange={(e) => setComment(e.target.value)} />
            <Button tone="primary" disabled={busy || (extra !== null && tokens < 1)} onClick={() => decide(true, comment, extra === null ? undefined : tokens)}>{t("Aprobar")}</Button>
            <Button tone="danger" disabled={busy} onClick={() => decide(false, comment)}>{t("Rechazar")}</Button>
          </div>
        </div>
      )}
      {item.status === "pending" && !mine && <p className="text-xs text-slate-300">{t("Lo decide antes su supervisor; si no responde a tiempo, te llegará a ti.")}</p>}
    </article>
  );
}
