import { expect, type Page, test } from "@playwright/test";

/** Se ejecuta tras main-flow y office-tools: usa su cuenta y su empresa. */
const shot = (page: Page, name: string) => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });

test("límite de tokens: frena, pide ampliar, se amplía y el trabajo termina", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Correo").fill("duena@example.com");
  await page.getByLabel(/Contraseña/).fill("contraseña-1");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("● En vivo")).toBeVisible();

  await page.getByRole("link", { name: "Objetivos" }).click();
  await page.getByLabel("Empezar desde una plantilla").selectOption({ label: "Boletín semanal" });
  await expect(page.getByLabel("Título")).toHaveValue("Boletín de esta semana");
  await page.getByLabel("Máximo de tokens (opcional)").fill("100");
  await page.getByRole("button", { name: "Dar objetivo" }).click();

  const heading = page.getByRole("heading", { name: /Boletín de esta semana/ });
  await expect(heading).toContainText("Esperando tokens", { timeout: 15000 });
  const toast = page.getByRole("group", { name: "Aprobación pendiente" });
  await expect(toast).toContainText("Ampliar los tokens del objetivo");
  await shot(page, "10-aviso");
  await toast.getByRole("button", { name: "Detalle" }).click();
  await page.getByLabel("Tokens que añades al límite").fill("900000");
  await shot(page, "11-aprobacion");
  await page.getByRole("button", { name: "Aprobar", exact: true }).click();

  await page.getByRole("link", { name: "Objetivos" }).click();
  await page.getByRole("button", { name: /Boletín de esta semana/ }).click();
  await page.getByRole("button", { name: "Editar", exact: true }).click({ timeout: 15000 });
  await page.getByLabel("Tarea 1", { exact: true }).fill("Tarea cambiada por la dueña");
  await shot(page, "12-plan");
  await page.getByRole("button", { name: "Aprobar plan" }).click();
  await expect(page.getByRole("listitem").getByText("Tarea cambiada por la dueña").first()).toBeVisible();
  await expect(heading).toContainText("Hecha", { timeout: 40000 });

  await page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Consumo" }).click();
  await expect(page.getByText("Llamadas al modelo")).toBeVisible();
  await shot(page, "13-consumo");

  await page.getByRole("link", { name: "Oficina" }).click();
  await page.getByRole("navigation", { name: "Salas y agentes" }).getByRole("button", { name: /Ada/ }).click();
  await page.getByLabel("Límite de tokens al día").fill("1000000");
  await page.getByRole("complementary", { name: "Ficha del agente" }).getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("progressbar", { name: "Límite de tokens al día" })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar ficha" }).click();
  await page.getByLabel("Mapa de calor de tokens").check();
  await expect(page.getByRole("region", { name: "Mapa de calor de tokens" })).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, "14-calor");
});
