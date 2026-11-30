// Constrói a página (build:site) e sobe o servidor (iniciar). Sem depender do shell.
// HERDR_REMOTO_SITE define a pasta do build; sem ela, <tmp do sistema>/herdr-remoto-site
// (nunca dentro do repositório, que pode estar no OneDrive).
import { spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const pasta = process.env.HERDR_REMOTO_SITE || join(tmpdir(), "herdr-remoto-site");
const env = { ...process.env, HERDR_REMOTO_SITE: pasta };

const vite = join(aqui, "site", "node_modules", "vite", "bin", "vite.js");
const build = spawnSync(process.execPath, [vite, "build"], { cwd: join(aqui, "site"), env, stdio: "inherit" });
if (build.status !== 0) process.exit(build.status ?? 1);
console.log(`Página construída em ${pasta}`);

if (process.argv[2] !== "build") {
  const servidor = spawn(process.execPath, [join(aqui, "servidor", "principal.ts")], { cwd: aqui, env, stdio: "inherit" });
  servidor.on("exit", (codigo) => process.exit(codigo ?? 0));
  for (const sinal of ["SIGINT", "SIGTERM"]) process.on(sinal, () => servidor.kill());
}
