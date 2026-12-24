import { language } from "./i18n";

const locale = language === "en" ? "en-GB" : "es-ES";
const whole = new Intl.NumberFormat(locale, { useGrouping: "always" } as unknown as Intl.NumberFormatOptions);
const short = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });

/** Cifra exacta con separador de miles: 12.345. */
export const count = (value: number) => whole.format(Math.round(value));

/** Cifra corta para sitios estrechos: 12,3 mil. */
export const compact = (value: number) => short.format(value);

/** Porcentaje gastado de un tope; un tope de cero está siempre agotado. */
export const share = (used: number, max: number) => (max > 0 ? Math.round((used / max) * 100) : 100);

export function duration(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
