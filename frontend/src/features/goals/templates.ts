import { t } from "@/shared/i18n";

/** Puntos de partida: el título y el encargo se pueden cambiar antes de darlo. */
export const GOAL_TEMPLATES = [
  {
    name: t("Boletín semanal"),
    title: t("Boletín de esta semana"),
    description: t("Redacta un boletín breve para nuestros clientes con una novedad, un consejo útil y una llamada a la acción. Tono cercano, máximo 300 palabras."),
  },
  {
    name: t("Estudio de competencia"),
    title: t("Estudio de tres competidores"),
    description: t("Compara a tres competidores nuestros: qué ofrecen, a qué precio y en qué somos mejores. Entrega una tabla y tres recomendaciones."),
  },
  {
    name: t("Página de producto"),
    title: t("Texto de la página de producto"),
    description: t("Escribe el texto de la página de nuestro producto principal: titular, tres ventajas, preguntas frecuentes y cierre."),
  },
  {
    name: t("Documento técnico"),
    title: t("Guía técnica para usuarios nuevos"),
    description: t("Prepara una guía paso a paso para que una persona nueva empiece a usar nuestro producto. Incluye requisitos, pasos y problemas habituales."),
  },
  {
    name: t("Revisión de gastos"),
    title: t("Revisión de los gastos del mes"),
    description: t("Repasa los gastos registrados este mes, señala los tres mayores y propone un ahorro realista."),
  },
];
