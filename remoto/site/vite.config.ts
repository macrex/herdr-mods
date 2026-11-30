import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import { proxyPara } from "./proxy";

export default defineConfig({
  plugins: [vue()],
  // HERDR_REMOTO_SITE: pasta do build (o servidor serve a mesma). Padrão: <tmp>/herdr-remoto-site.
  build: { outDir: process.env.HERDR_REMOTO_SITE || join(tmpdir(), "herdr-remoto-site"), emptyOutDir: true },
  server: {
    port: 5173,
    fs: { allow: [".."] },
    // O servidor só aceita Host e Origin do próprio 127.0.0.1:7878; o proxy tira só a Origin do Vite (ver proxy.ts).
    proxy: proxyPara("http://127.0.0.1:7878"),
  },
  test: { environment: "jsdom", globals: true },
});
