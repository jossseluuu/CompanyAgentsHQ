import type { Goal } from "@/api/types";
import { t } from "@/shared/i18n";
import { Button, Field, inputClass } from "@/shared/ui";
import { useOffice } from "@/store/office";

export type Plan = NonNullable<Goal["plan"]>;

/** Qué impide aprobar el plan, o null si está listo. */
export function planProblem(plan: Plan, roles: string[]): string | null {
  if (!plan.tasks.length) return t("El plan necesita al menos una tarea");
  if (plan.tasks.some((task) => !task.title.trim())) return t("Hay una tarea sin título");
  if (plan.tasks.some((task) => !roles.includes(task.role))) return t("Hay una tarea para un rol que nadie tiene");
  return null;
}

export function PlanEditor({ plan, onChange }: { plan: Plan; onChange: (plan: Plan) => void }) {
  const agents = Object.values(useOffice((s) => s.agents));
  const roles = [...new Map(agents.map((a) => [a.role, a.name])).entries()];
  const change = (index: number, fields: Partial<Plan["tasks"][number]>) =>
    onChange({ ...plan, tasks: plan.tasks.map((task, i) => (i === index ? { ...task, ...fields } : task)) });
  return (
    <div className="space-y-2">
      <Field label={t("Resumen del plan")}>
        <textarea className={inputClass} value={plan.summary} onChange={(e) => onChange({ ...plan, summary: e.target.value })} />
      </Field>
      <ol className="space-y-2">
        {plan.tasks.map((task, index) => (
          <li key={index} className="space-y-1 rounded border border-ink-line p-2">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field label={t("Tarea {0}", index + 1)}>
                  <input className={inputClass} maxLength={200} value={task.title} onChange={(e) => change(index, { title: e.target.value })} />
                </Field>
              </div>
              <div className="w-48">
                <Field label={t("Responsable de la tarea {0}", index + 1)}>
                  <select className={inputClass} value={task.role} onChange={(e) => change(index, { role: e.target.value })}>
                    {!roles.some(([role]) => role === task.role) && <option value={task.role}>{t("⚠ Nadie es «{0}»", task.role)}</option>}
                    {roles.map(([role, name]) => <option key={role} value={role}>{name} ({role})</option>)}
                  </select>
                </Field>
              </div>
              <Button aria-label={t("Quitar la tarea {0}", index + 1)} onClick={() => onChange({ ...plan, tasks: plan.tasks.filter((_, i) => i !== index) })}>✕</Button>
            </div>
            <Field label={t("Instrucciones de la tarea {0}", index + 1)}>
              <textarea className={inputClass} rows={3} value={task.instructions} onChange={(e) => change(index, { instructions: e.target.value })} />
            </Field>
          </li>
        ))}
      </ol>
      <Button onClick={() => onChange({ ...plan, tasks: [...plan.tasks, { role: roles.find(([role]) => role !== "ceo")?.[0] ?? "ceo", title: "", instructions: "" }] })}>
        {t("＋ Añadir tarea")}
      </Button>
    </div>
  );
}
