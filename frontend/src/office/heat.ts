/** Rampa de un solo tono, de claro a oscuro: más oscuro, más tokens. */
const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];

export const HEAT_GRADIENT = `linear-gradient(90deg, ${RAMP.join(", ")})`;

export function heatColor(value: number, max: number) {
  if (!value || !max) return "#e7e7e7";
  return RAMP[Math.min(Math.floor((value / max) * RAMP.length), RAMP.length - 1)];
}

/** Tinta legible sobre ese color. */
export const heatInk = (value: number, max: number) => (value && value / max >= 3 / RAMP.length ? "#ffffff" : "#0f172a");
