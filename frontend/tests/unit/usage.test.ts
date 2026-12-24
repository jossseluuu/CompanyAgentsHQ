import { planProblem } from "@/features/goals/PlanEditor";
import { fillDays } from "@/features/usage/charts";
import { heatColor } from "@/office/heat";
import { count, duration, share } from "@/shared/format";
import { useOffice } from "@/store/office";

describe("cifras de consumo", () => {
  it("formatea cantidades, tiempos y porcentajes", () => {
    expect(count(1234)).toBe("1.234");
    expect(duration(45)).toBe("45 s");
    expect(duration(3700)).toBe("1 h 2 min");
    expect(share(80, 100)).toBe(80);
    expect(share(0, 0)).toBe(100);
  });

  it("rellena los días sin actividad y no pasa de sesenta", () => {
    const days = fillDays([{ key: "2026-01-01", tokens: 5 }, { key: "2026-01-04", tokens: 7 }], "2026-01-05");
    expect(days.map((d) => d.tokens)).toEqual([5, 0, 0, 7, 0]);
    expect(fillDays([{ key: "2025-01-01", tokens: 5 }], "2026-01-05")).toHaveLength(60);
    expect(fillDays([])).toEqual([]);
  });

  it("más tokens, más oscuro; sin consumo, gris", () => {
    expect(heatColor(0, 10)).toBe("#e7e7e7");
    expect(heatColor(10, 10)).toBe("#0e3d7e");
    expect(heatColor(1, 10)).toBe("#cce3fd");
  });

  it("solo el tope diario de un agente llega a su avatar", () => {
    const base = { id: "1", max_tokens: 10, used: 4, name: "" };
    useOffice.getState().setTokenLimits([
      { ...base, scope: "agent", scope_id: "a", period: "day" },
      { ...base, scope: "agent", scope_id: "b", period: "month" },
      { ...base, scope: "company", scope_id: "c", period: "day" },
    ]);
    expect(useOffice.getState().agentTokens).toEqual({ a: { used: 4, max: 10 } });
  });

  it("detecta los planes que el servidor rechazaría", () => {
    const task = { role: "cfo", title: "T", instructions: "" };
    expect(planProblem({ summary: "", tasks: [task] }, ["cfo"])).toBeNull();
    expect(planProblem({ summary: "", tasks: [] }, ["cfo"])).toMatch(/al menos una/);
    expect(planProblem({ summary: "", tasks: [task] }, ["ceo"])).toMatch(/rol que nadie/);
  });
});
