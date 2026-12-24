import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { api, fileUrl } from "@/api/client";
import type { Goal, Task } from "@/api/types";
import { TokenLimitField } from "@/features/usage/TokenLimitField";
import { useOffice } from "@/store/office";
import { Badge, blockedLabel, Button, Empty, ErrorNote, Field, inputClass, statusLabel } from "@/shared/ui";
import { t } from "@/shared/i18n";

import { type Plan, PlanEditor, planProblem } from "./PlanEditor";
import { GOAL_TEMPLATES } from "./templates";

function TaskNode({ task }: { task: Task }) {
  const client = useQueryClient();
  const act = async (verb: string) => {
    await api.post(`/tasks/${task.id}/${verb}`);
    await client.invalidateQueries({ queryKey: ["goal"] });
  };
  return (
    <li className="ml-3 border-l border-ink-line pl-2">
      <p className="flex flex-wrap items-center gap-2 py-0.5">
        {task.title} <Badge>{statusLabel(task.status)}</Badge>
        {task.blocked_reason && ["blocked", "in_review"].includes(task.status) && <Badge>{blockedLabel(task.blocked_reason)}</Badge>}
        {task.rejections > 0 && <Badge>{task.rejections} {t("devoluciones")}</Badge>}
        {task.result_file_id && <a className="underline" href={fileUrl(task.result_file_id, true)} target="_blank" rel="noreferrer">{t("Resultado")}</a>}
        {task.status === "failed" && <Button onClick={() => act("retry")}>{t("Reintentar")}</Button>}
        {["pending", "in_progress", "blocked"].includes(task.status) && <Button onClick={() => act("cancel")}>{t("Cancelar")}</Button>}
      </p>
      {task.error && <p className="text-xs text-red-200">{task.error}</p>}
      {task.children && task.children.length > 0 && <ul>{task.children.map((c) => <TaskNode key={c.id} task={c} />)}</ul>}
    </li>
  );
}

function GoalDetail({ id }: { id: string }) {
  const client = useQueryClient();
  const { data: goal } = useQuery({ queryKey: ["goal", id], queryFn: () => api.get<Goal>(`/goals/${id}`) });
  const [editing, setEditing] = useState<Plan | null>(null);
  const roles = Object.values(useOffice((s) => s.agents)).map((a) => a.role);
  const [error, setError] = useState<unknown>(null);
  if (!goal) return null;
  const problem = editing && planProblem(editing, roles);
  const decide = async (verb: "approve-plan" | "reject-plan") => {
    setError(null);
    try {
      const body = verb === "approve-plan" && editing !== null ? { plan: editing } : {};
      await api.post(`/goals/${id}/${verb}`, body);
      setEditing(null);
      await client.invalidateQueries({ queryKey: ["goal"] });
      await client.invalidateQueries({ queryKey: ["goals"] });
    } catch (failure) {
      setError(failure);
    }
  };
  return (
    <section className="space-y-3 text-sm">
      <h2 className="flex items-center gap-2 text-lg font-semibold">{goal.title} <Badge>{statusLabel(goal.status)}</Badge></h2>
      <p className="text-slate-300">{goal.description}</p>
      {goal.status === "planning" && <p>{t("La CEO está preparando el plan…")}</p>}
      {goal.status === "waiting_tokens" && <p>{t("Sin tokens para seguir planificando: amplía el límite y continúa solo.")}</p>}
      <TokenLimitField key={id} scope="goal" scopeId={id} period="total" label={t("Límite de tokens de este objetivo")} />
      {goal.plan && (
        <div className="rounded border border-ink-line bg-ink-soft p-3">
          <h3 className="font-semibold">{t("Plan de la CEO")}</h3>
          {editing === null && <p className="mb-2">{goal.plan.summary}</p>}
          {editing === null ? (
            <ul className="list-disc pl-4">
              {goal.plan.tasks.map((task) => <li key={`${task.role}:${task.title}`}><strong>{task.role}:</strong> {task.title}. <span className="text-slate-300">{task.instructions}</span></li>)}
            </ul>
          ) : (
            <PlanEditor plan={editing} onChange={setEditing} />
          )}
          {problem && <p role="status" className="mt-2 text-amber-300">⚠ {problem}</p>}
          <ErrorNote error={error} />
          {goal.status === "plan_review" && (
            <div className="mt-2 flex gap-2">
              <Button tone="primary" disabled={Boolean(problem)} onClick={() => decide("approve-plan")}>{t("Aprobar plan")}</Button>
              <Button onClick={() => setEditing(editing === null ? goal.plan : null)}>{editing === null ? t("Editar") : t("Descartar cambios")}</Button>
              <Button tone="danger" onClick={() => decide("reject-plan")}>{t("Rechazar")}</Button>
            </div>
          )}
        </div>
      )}
      {goal.tasks && goal.tasks.length > 0 && (
        <div>
          <h3 className="font-semibold">{t("Árbol de tareas")}</h3>
          <ul>{goal.tasks.map((task) => <TaskNode key={task.id} task={task} />)}</ul>
        </div>
      )}
    </section>
  );
}

export function GoalsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { data: goals = [] } = useQuery({ queryKey: ["goals"], queryFn: () => api.get<Goal[]>("/goals") });
  const [form, setForm] = useState({ title: "", description: "", max_tokens: "" });
  const [error, setError] = useState<unknown>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const goal = await api.post<Goal>("/goals", { ...form, max_tokens: form.max_tokens === "" ? null : Number(form.max_tokens) });
      setForm({ title: "", description: "", max_tokens: "" });
      setError(null);
      await client.invalidateQueries({ queryKey: ["goals"] });
      navigate(`/goals/${goal.id}`);
    } catch (failure) {
      setError(failure);
    }
  };
  return (
    <div className="flex h-full min-h-0">
      <aside className="w-80 shrink-0 space-y-3 overflow-y-auto border-r border-ink-line p-3">
        <form onSubmit={submit} className="space-y-2">
          <h1 className="page-title">{t("Nuevo objetivo para la CEO")}</h1>
          <Field label={t("Empezar desde una plantilla")}>
            <select
              className={inputClass} value=""
              onChange={(e) => {
                const chosen = GOAL_TEMPLATES[Number(e.target.value)];
                if (chosen) setForm({ ...form, title: chosen.title, description: chosen.description });
              }}
            >
              <option value="">{t("Elegir…")}</option>
              {GOAL_TEMPLATES.map((template, index) => <option key={template.name} value={index}>{template.name}</option>)}
            </select>
          </Field>
          <Field label={t("Título")}>
            <input required className={inputClass} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field label={t("Descripción")}>
            <textarea rows={4} className={inputClass} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label={t("Máximo de tokens (opcional)")}>
            <input type="number" min="0" step="1" className={inputClass} placeholder={t("Sin límite")} value={form.max_tokens} onChange={(e) => setForm({ ...form, max_tokens: e.target.value })} />
          </Field>
          <ErrorNote error={error} />
          <Button type="submit" tone="primary">{t("Dar objetivo")}</Button>
        </form>
        <ul className="space-y-1 text-sm">
          {goals.map((goal) => (
            <li key={goal.id}>
              <button className="flex w-full justify-between gap-2 rounded p-1 text-left hover:bg-ink-soft" onClick={() => navigate(`/goals/${goal.id}`)}>
                <span>{goal.title}</span>
                <Badge>{statusLabel(goal.status)}</Badge>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto p-4">{id ? <GoalDetail key={id} id={id} /> : <Empty>{t("Da un objetivo o elige uno de la lista")}</Empty>}</div>
    </div>
  );
}
