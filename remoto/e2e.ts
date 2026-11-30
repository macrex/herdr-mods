// Ponta a ponta: servidor e ponte reais, página simulada por um cliente do protocolo /api/herdr/navegador.
// A ponte exige a contrasenha: o teste a define num ponte.json temporário e desbloqueia antes de pedir.
// Só usa um terminal descartável criado aqui; não toca nos terminais nem no herdr-app do usuário.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { criarServidor } from "./servidor/principal.ts";

const aqui = dirname(fileURLToPath(import.meta.url));
const repo = join(aqui, "..");
const ponteTs = join(repo, "mods", "conexao", "ponte", "principal.ts");
const pastaSite = process.env.HERDR_REMOTO_SITE || join(tmpdir(), "herdr-remoto-site");
const nomeTerminal = `e2e-remoto-${process.pid}`;

const passos: string[] = [];
const ok = (texto: string) => {
  passos.push(texto);
  console.log(`  ok  ${texto}`);
};
function exigir(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ate<T>(descricao: string, f: () => T | Promise<T>, ms = 15000): Promise<NonNullable<T>> {
  const fim = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v as NonNullable<T>;
    if (Date.now() > fim) throw new Error(`Tempo esgotado: ${descricao}`);
    await dormir(100);
  }
}

let servidor: Awaited<ReturnType<typeof criarServidor>> | undefined;
let ponte: ChildProcess | undefined;
let ponteSaiu: number | undefined;
let terminalCriado = false;
const temp = mkdtempSync(join(tmpdir(), "herdr-e2e-"));

async function principal() {
  exigir(existsSync(join(pastaSite, "index.html")), `Site não construído em ${pastaSite} (rode npm run build:site).`);
  servidor = await criarServidor({ porta: 0, arquivoDados: join(temp, "dados.json"), pastaSite });
  const base = `http://127.0.0.1:${servidor.porta}`;
  ok(`servidor no ar em ${base}`);

  const pagina = await fetch(`${base}/`);
  exigir(pagina.ok && (await pagina.text()).includes("<div id="), "a página não foi servida em /");
  ok("a página é servida em /");

  const { codigo } = (await (await fetch(`${base}/api/herdr/codigos`, { method: "POST" })).json()) as { codigo: string };
  exigir(/^\d{6}$/.test(codigo), "código de 6 dígitos");
  ok(`código de pareamento gerado (${codigo.length} dígitos)`);

  const arquivoConfig = join(temp, "ponte.json");
  const env = { ...process.env, HERDR_PONTE_CONFIG: arquivoConfig };
  // Assíncrono: o servidor roda neste mesmo processo e um spawnSync o travaria.
  const parear = await new Promise<{ status: number | null; saida: string }>((res) => {
    const p = spawn(process.execPath, [ponteTs, "parear", "--servidor", base, "--codigo", codigo, "--nome", "e2e"], { env });
    let saida = "";
    p.stdout.on("data", (d) => (saida += d));
    p.stderr.on("data", (d) => (saida += d));
    p.on("exit", (status) => res({ status, saida }));
  });
  exigir(parear.status === 0, `parear falhou: ${parear.saida}`);
  ok(`ponte pareada: ${parear.saida.trim()}`);
  const id: string = JSON.parse(readFileSync(arquivoConfig, "utf8")).computadorId;

  // Contrasenha pelo mesmo caminho do mod: arquivo temporário que a ponte apaga.
  // Gerada a cada execução: vale só no ponte.json temporário deste teste.
  const SENHA = randomBytes(12).toString("base64url");
  const arquivoSenha = join(temp, "contrasenha.tmp");
  writeFileSync(arquivoSenha, SENHA);
  const definiu = spawnSync(process.execPath, [ponteTs, "contrasenha", "--arquivo", arquivoSenha], { env, encoding: "utf8" });
  exigir(definiu.status === 0, `contrasenha falhou: ${definiu.stderr}`);
  exigir(!existsSync(arquivoSenha), "o arquivo da contrasenha ficou no disco");
  exigir(!readFileSync(arquivoConfig, "utf8").includes(SENHA), "a contrasenha foi gravada em texto");
  ok("contrasenha definida (só o hash no ponte.json, arquivo temporário apagado)");

  ponte = spawn(process.execPath, [ponteTs], { env, stdio: ["ignore", "pipe", "pipe"] });
  ponte.stdout?.on("data", () => {});
  ponte.stderr?.on("data", (d) => process.stderr.write(`  [ponte] ${d}`));
  ponte.on("exit", (c) => (ponteSaiu = c ?? -1));

  // Cliente do protocolo do navegador.
  const ws = new WebSocket(`ws://127.0.0.1:${servidor.porta}/api/herdr/navegador`);
  const pend = new Map<string, (r: any) => void>();
  const avisos: any[] = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    if (m.tipo === "resposta") pend.get(m.id)?.(m);
    else if (m.tipo === "aviso") avisos.push(m);
  };
  await new Promise<void>((res, rej) => {
    ws.onopen = () => res();
    ws.onerror = () => rej(new Error("WebSocket /navegador não abriu"));
  });
  let n = 0;
  let liberacao: string | undefined;
  const pedir = (metodo: string, params: unknown = {}, ms = 20000) =>
    new Promise<any>((res, rej) => {
      const pid = String(++n);
      const t = setTimeout(() => rej(new Error(`sem resposta de ${metodo}`)), ms);
      pend.set(pid, (r) => {
        clearTimeout(t);
        pend.delete(pid);
        r.ok ? res(r.resultado) : rej(new Error(`${metodo}: ${r.erro}`));
      });
      ws.send(JSON.stringify({ tipo: "pedido", id: pid, computador: id, metodo, params, liberacao }));
    });

  const lista = async () => (await (await fetch(`${base}/api/herdr/computadores`)).json()) as any[];
  const c = await ate("computador online", async () => (await lista()).find((x) => x.id === id && x.online));
  ok(`computador "${c.nome}" aparece online`);

  const recusa = await pedir("estado").then(() => "", (e: Error) => e.message);
  exigir(recusa === "estado: bloqueado", `sem liberação a ponte devia recusar, veio "${recusa}"`);
  const errada = await pedir("desbloquear", { senha: randomBytes(12).toString("base64url") }).then(() => "", (e: Error) => e.message);
  exigir(errada === "desbloquear: Contrasenha incorreta.", `senha errada: "${errada}"`);
  liberacao = (await pedir("desbloquear", { senha: SENHA })).liberacao;
  exigir(typeof liberacao === "string" && liberacao.length >= 40, "desbloquear sem liberação");
  ok("sem liberação a ponte recusa (bloqueado); senha errada recusada; a certa libera");

  const estado = await pedir("estado");
  exigir(estado.herdrApp === "aberto", `herdrApp = ${estado.herdrApp} (abra o herdr-app para o teste)`);
  exigir(Array.isArray(estado.espacos) && estado.espacos.length > 0, "estado sem espaços");
  ok(`estado: herdrApp aberto, ${estado.espacos.length} espaço(s)`);

  // Terminal descartável com um eco de linhas.
  const eco = "import sys\nfor l in sys.stdin:\n    print('eco:' + l.strip(), flush=True)\n";
  const run = spawnSync("hc", ["run", "--bg", "--no-parent", "--name", nomeTerminal, "python", "-u", "-c", eco], { encoding: "utf8" });
  terminalCriado = true; // mesmo com falha parcial, o finally tenta remover
  exigir(run.status === 0, `hc run falhou: ${run.stderr}${run.stdout}`);
  ok(`terminal descartável ${nomeTerminal} criado`);

  const aberto = await pedir("terminal.abrir", { terminal: nomeTerminal });
  exigir(aberto.fluxo, "terminal.abrir sem fluxo");
  ok(`terminal.abrir: fluxo ${aberto.fluxo} (${aberto.cols}x${aberto.rows})`);

  const dec = (a: any) => Buffer.from(a.dados.dados, "base64").toString("utf8");
  await dormir(500);
  await pedir("terminal.digitar", { fluxo: aberto.fluxo, dados: Buffer.from("oi\r").toString("base64") });
  const saida = await ate("eco em terminal.saida", () => {
    const txt = avisos.filter((a) => a.evento === "terminal.saida" && a.dados.fluxo === aberto.fluxo).map(dec).join("");
    return txt.includes("eco:oi") ? txt : "";
  });
  ok(`eco recebido em terminal.saida (${JSON.stringify(saida.trim().slice(-30))})`);

  await pedir("terminal.fechar", { fluxo: aberto.fluxo });
  ok("terminal.fechar");

  const arqs = await pedir("arquivos.listar", { maquina: null, pasta: repo });
  exigir(arqs.some((e: any) => e.nome === "README.md"), "README.md não veio em arquivos.listar");
  ok(`arquivos.listar: ${arqs.length} entradas, com README.md`);

  const mud = await pedir("mudancas.listar", { maquina: null, pasta: repo });
  exigir(mud && typeof mud === "object", "mudancas.listar sem resultado");
  ok(`mudancas.listar respondeu (${Array.isArray(mud) ? mud.length + " itens" : Object.keys(mud).join(",")})`);

  const conv = await pedir("conversas.listar", { maquina: null });
  exigir(conv && typeof conv === "object", "conversas.listar sem resultado");
  ok(`conversas.listar respondeu (${Array.isArray(conv) ? conv.length + " grupos/itens" : Object.keys(conv).join(",")})`);

  await pedir("bloquear");
  const depois = await pedir("estado").then(() => "", (e: Error) => e.message);
  exigir(depois === "estado: bloqueado", `depois de bloquear: "${depois}"`);
  ok("bloquear encerra a liberação");

  ws.close();
  const del = await fetch(`${base}/api/herdr/computadores/${id}`, { method: "DELETE" });
  exigir(del.ok, "DELETE do computador falhou");
  await ate("ponte sair", () => ponteSaiu !== undefined, 15000);
  exigir(ponteSaiu !== 0, `a ponte saiu com código ${ponteSaiu}`);
  const erro = JSON.parse(readFileSync(arquivoConfig, "utf8")).erro;
  exigir(erro === "pareamento revogado", `erro gravado: ${erro}`);
  ok(`computador revogado: a ponte saiu (código ${ponteSaiu}) com "${erro}"`);
}

let falhou = false;
try {
  await principal();
} catch (e) {
  falhou = true;
  console.error(`  FALHA ${e instanceof Error ? e.message : e}`);
} finally {
  if (ponte && ponteSaiu === undefined) {
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(ponte.pid), "/t", "/f"]);
    else ponte.kill();
  }
  if (terminalCriado) {
    spawnSync("hc", ["kill", nomeTerminal]);
    spawnSync("hc", ["rm", nomeTerminal]);
  }
  await servidor?.fechar();
  rmSync(temp, { recursive: true, force: true });
}
console.log(falhou ? `\nE2E FALHOU (${passos.length} passos ok)` : `\nE2E OK: ${passos.length} passos`);
process.exit(falhou ? 1 : 0);
