import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  // Primeiro cenário inclui cold start do browser/servidor; 60 s evita flake de setup.
  timeout: 60_000,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    // Emula navegador em português: o idioma padrão do produto é pt-BR e o
    // Accept-Language do Chromium headless costuma vir en-US.
    locale: "pt-BR",
  },
  expect: { timeout: 15_000 },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Permite usar o Chrome instalado localmente sem baixar o Chromium.
        channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
      },
    },
  ],
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: !process.env.CI,
    // Inclui `npm run build` + `next start`: em máquinas mais lentas o build
    // pode passar de 7 minutos, então o limite precisa comportar o build frio.
    timeout: 900_000,
    env: {
      DEMO_MODE: "true",
      // Allowlist explícita apenas para E2E local em HTTP (nunca aceita com VERCEL_ENV=production).
      ALLOW_LOCAL_DEMO_MODE: "true",
      NEXT_PUBLIC_APP_URL: baseURL,
      AUTH_SECRET: "test-secret-with-at-least-32-bytes-length!!",
      ENCRYPTION_KEY: "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
      IP_HASH_SALT: "test-ip-hash-salt-with-at-least-32-bytes!!",
      E2E_DISABLE_RATE_LIMIT: "true",
      E2E_DISABLE_EXTERNAL_APIS: "true",
    },
  },
});
