import { useQuery } from "@tanstack/react-query";

import { api } from "@/api/client";
import type { Approval } from "@/api/types";
import { t } from "@/shared/i18n";
import { Empty } from "@/shared/ui";

import { ApprovalCard } from "./ApprovalCard";

export function ApprovalsPage() {
  const pending = useQuery({ queryKey: ["approvals", "pending"], queryFn: () => api.get<Approval[]>("/approvals?status=pending") });
  const history = useQuery({ queryKey: ["approvals", "all"], queryFn: () => api.get<Approval[]>("/approvals") });
  const decided = history.data?.filter((a) => a.status !== "pending") ?? [];
  return (
    <div className="mx-auto h-full max-w-3xl space-y-3 overflow-y-auto p-4">
      <h1 className="page-title">{t("Bandeja de aprobaciones")}</h1>
      {pending.data?.length === 0 && <Empty>{t("No hay decisiones pendientes")}</Empty>}
      {pending.data?.map((item) => <ApprovalCard key={item.id} item={item} />)}
      {decided.length > 0 && <h2 className="font-semibold">{t("Decididas")}</h2>}
      {decided.map((item) => <ApprovalCard key={item.id} item={item} />)}
    </div>
  );
}
