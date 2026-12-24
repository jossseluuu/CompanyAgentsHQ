import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";

import { api } from "@/api/client";
import type { StatusBar, Usage } from "@/api/types";
import { RankBars } from "@/features/usage/charts";
import { TokenLimitField } from "@/features/usage/TokenLimitField";
import type { ModuleProps } from "@/modules/registry";
import { count } from "@/shared/format";
import { t } from "@/shared/i18n";
import { Button } from "@/shared/ui";
import { useOffice } from "@/store/office";

export function CostMonitor(_: ModuleProps) {
  const navigate = useNavigate();
  const { openAgent } = useOffice.getState();
  const { data } = useQuery({ queryKey: ["status-bar"], queryFn: () => api.get<StatusBar>("/company/status-bar") });
  const usage = useQuery({ queryKey: ["usage", "day"], queryFn: () => api.get<Usage>("/usage?period=day") });
  if (!data) return null;
  return (
    <div className="space-y-3 text-sm">
      <div>
        <p className="text-3xl font-semibold">{count(data.tokens_today ?? 0)}</p>
        <p className="text-slate-300">{t("tokens hoy")}{data.spend_today_eur > 0 && ` · ${data.spend_today_eur.toFixed(3)} €`}</p>
      </div>
      <TokenLimitField scope="company" period="day" label={t("Límite de la empresa al día")} />
      {data.spend_today_eur > 0 && data.daily_limit_eur > 0 && (
        <p className="text-slate-300">{t("Presupuesto:")} {data.spend_today_eur.toFixed(3)} € / {data.daily_limit_eur.toFixed(2)} €</p>
      )}
      <RankBars title={t("Quién gasta hoy")} rows={usage.data?.by_agent ?? []} onPick={(id) => openAgent(id, "cost")} />
      <Button onClick={() => navigate("/usage")}>{t("Ver todo el consumo")}</Button>
    </div>
  );
}
