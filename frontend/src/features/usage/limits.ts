import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/api/client";
import type { TokenLimit } from "@/api/types";
import { t } from "@/shared/i18n";

export type LimitScope = TokenLimit["scope"];
export type LimitPeriod = TokenLimit["period"];

export const PERIOD: Record<LimitPeriod, string> = { day: t("al día"), month: t("al mes"), total: t("en total") };

export function useTokenLimits() {
  const client = useQueryClient();
  const { data } = useQuery({ queryKey: ["token-limits"], queryFn: () => api.get<TokenLimit[]>("/token-limits") });
  const limits = Array.isArray(data) ? data : [];
  const save = async (scope: LimitScope, scopeId: string | null, period: LimitPeriod, maxTokens: number | null) => {
    await api.put("/token-limits", { scope, scope_id: scopeId, period, max_tokens: maxTokens });
    await Promise.all(
      [["token-limits"], ["status-bar"], ["approvals"], ["goal"], ["goals"]].map((queryKey) => client.invalidateQueries({ queryKey })),
    );
  };
  return { limits, save };
}
