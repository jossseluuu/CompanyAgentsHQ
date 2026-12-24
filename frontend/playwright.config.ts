import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1, // los ficheros comparten empresa y van en orden alfabético
  timeout: 120000,
  expect: { timeout: 15000 }, // en un equipo cargado, crear o borrar la empresa tarda más de los 5 s por defecto
  use: {
    baseURL: process.env.E2E_URL ?? "http://localhost:5173",
    viewport: { width: 1440, height: 900 },
    channel: process.env.E2E_CHANNEL,
  },
});
