import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { api } from "@/api/client";
import type { Approval } from "@/api/types";
import { t } from "@/shared/i18n";
import { Button, ErrorNote } from "@/shared/ui";

import { Facts, useDecision } from "./ApprovalCard";
import { describe } from "./describe";

const SHOWN = 4;

function Toast({ item, more, onLater }: { item: Approval; more: number; onLater: () => void }) {
  const navigate = useNavigate();
  const { title, facts } = describe(item);
  const { decide, error, busy } = useDecision(item);
  // Las teclas solo valen con el foco dentro del aviso: escribir en otra parte nunca decide nada.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (busy || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "a") void decide(true);
    else if (key === "r") void decide(false);
    else if (key === "escape") onLater();
  };
  return (
    <section
      role="group" aria-label={t("Aprobación pendiente")} tabIndex={0} onKeyDown={onKeyDown}
      className="fixed bottom-4 left-1/2 z-50 w-96 max-w-[92vw] -translate-x-1/2 space-y-2 rounded border border-amber-500 bg-ink-soft p-3 text-sm shadow-2xl"
    >
      <div aria-live="polite">
        <p className="flex justify-between gap-2"><strong>{title}</strong>{more > 0 && <span className="text-xs text-slate-300">{t("y {0} más", more)}</span>}</p>
        <p className="mb-1 text-xs text-slate-300">{t("Lo pide {0}", item.requester_name)}</p>
        <Facts facts={facts.slice(0, SHOWN)} />
        {facts.length > SHOWN && <p className="text-xs text-amber-300">{t("Hay {0} datos más en Detalle", facts.length - SHOWN)}</p>}
      </div>
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        <Button tone="primary" disabled={busy} onClick={() => decide(true)}>{t("Aprobar")} <kbd aria-hidden className="text-xs opacity-70">A</kbd></Button>
        <Button tone="danger" disabled={busy} onClick={() => decide(false)}>{t("Rechazar")} <kbd aria-hidden className="text-xs opacity-70">R</kbd></Button>
        <Button onClick={() => { onLater(); navigate("/approvals"); }}>{t("Detalle")}</Button>
        <Button className="ml-auto" onClick={onLater}>{t("Luego")}</Button>
      </div>
    </section>
  );
}

/** Decidir en un clic sin salir de lo que se estaba haciendo. */
export function ApprovalToast() {
  const { data } = useQuery({ queryKey: ["approvals", "pending"], queryFn: () => api.get<Approval[]>("/approvals?status=pending") });
  const [later, setLater] = useState<string[]>([]);
  const mine = (Array.isArray(data) ? data : []).filter((a) => a.approver_agent_id === null && !later.includes(a.id));
  if (!mine.length) return null;
  const item = mine[mine.length - 1];
  return <Toast key={item.id} item={item} more={mine.length - 1} onLater={() => setLater((ids) => [...ids, ...mine.map((a) => a.id)])} />;
}
