import type { Approval } from "@/api/types";
import { compact, count } from "@/shared/format";
import { t } from "@/shared/i18n";
import { PERIOD } from "@/features/usage/limits";

const FIELDS: Record<string, string> = {
  amount_eur: t("Importe (€)"), concept: t("Concepto"), category: t("Categoría"), reason: t("Motivo"), description: t("Descripción"),
  file_id: t("Fichero"), path: t("Ruta"), action: t("Acción"), summary: t("Resumen"), details: t("Detalles"), title: t("Título"), result: t("Resultado"),
};

/** Estado interno para reanudar la tarea: no ayuda a decidir. */
const INTERNAL = new Set(["input", "calls", "results"]);

export interface Described {
  title: string;
  /** Pares ya legibles: lo que hace falta para decidir sin abrir la traza. */
  facts: [string, string][];
  /** Tokens propuestos cuando lo que se pide es ampliar un límite. */
  extra: number | null;
}

const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : JSON.stringify(value));

export function describe(item: Approval): Described {
  const facts: [string, string][] = [];
  if (item.details?.task_title) facts.push([t("Tarea"), item.details.task_title]);
  if (item.action_type === "extend_tokens") {
    const { scope, name, period, max_tokens, used, needed, suggested } = item.payload;
    const whose = scope === "agent" ? t("de {0}", name) : scope === "goal" ? t("del objetivo «{0}»", name) : t("de la empresa");
    facts.push(
      [t("Límite"), t("{0} tokens {1}", count(max_tokens), PERIOD[period as keyof typeof PERIOD] ?? "")],
      [t("Gastado"), count(used)],
      [t("Necesita ahora"), count(needed)],
    );
    return { title: t("Ampliar los tokens {0} (+{1})", whose, compact(suggested)), facts, extra: suggested };
  }
  const input = (item.payload.input ?? {}) as Record<string, unknown>;
  for (const [key, value] of Object.entries(input)) {
    if (value === null || value === "") continue;
    const named = key === "file_id" ? item.details?.file_name : null;
    facts.push([FIELDS[key] ?? key, named ?? text(value)]);
  }
  // Lo que no se reconoce también se enseña: nadie debe decidir sin saber que había algo más.
  for (const [key, value] of Object.entries(item.payload)) {
    if (!INTERNAL.has(key) && value !== null && value !== "") facts.push([FIELDS[key] ?? key, text(value)]);
  }
  const titles: Record<string, string> = {
    delete_file: t("Borrar un fichero"),
    spend_budget: t("Gastar presupuesto"),
    request_approval: t("Pide tu visto bueno"),
    review_escalation: t("Decidir sobre un trabajo devuelto varias veces"),
  };
  return { title: titles[item.action_type] ?? item.action_type, facts, extra: null };
}
