import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarApp } from "./app.ts";
import { criarMaquinas, type Maquinas } from "./maquina.ts";

const LS = {
  spaces: [
    { id: "sp1", name: "a", folder: "C:\a", machine: null, active: false, extra: 1, tabs: [{ id: "tb1", name: "1", active: true, terminals: [] }] },
    { id: "sp2", name: "b", folder: "/b", machine: "fedora", active: true, tabs: [
      { id: "tb2", name: "x", active: false, terminals: [] },
      { id: "tb3", name: "y", active: true, terminals: [{ terminal: "t1", status: "idle", app: "claude-code", name: null, sub_agents: [] }] },
    ] },
  ],
  recent: [{ folder: "C:\r" }],
};

// Por padrão nada de git nem de shared.json de verdade: branch e cor saem nulos.
const SEM_GIT = { exec: async () => ({ code: 128, stdout: "", stderr: "not a git repository" }) } as unknown as Maquinas;

function criar(exec: (args: string[]) => Promise<string>, avisos: [string, unknown][] = [], aoConectar: (fn: () => void) => void = () => {}, extra: Record<string, unknown> = {}) {
  return criarApp({ exec, caminhoTema: "/nao/existe/tema.json", caminhoCores: "/nao/existe/shared.json", maquinas: SEM_GIT, avisar: (e, d) => avisos.push([e, d]), aoConectar, ...extra });
}

test("ls_vira_estado_com_foco_no_espaco_e_aba_ativos", async () => {
  const app = criar(async () => JSON.stringify(LS), [], () => {}, { agora: () => 42 });
  const e = await app.estado();
  assert.equal(e.herdrApp, "aberto");
  assert.deepEqual(e.foco, { espaco: "sp2", aba: "tb3" });
  assert.deepEqual(e.maquinas, [null, "fedora"]);
  assert.deepEqual(e.espacos, LS.spaces.map((x) => ({ ...x, tabs: x.tabs.map((a) => ({ ...a, terminals: a.terminals.map((t) => ({ ...t, desde: 42 })) })), branch: null, cor: null })));
  assert.deepEqual(e.recentes, LS.recent);
  assert.equal(e.tema, null);
});

test("ls_que_falha_vira_herdrApp_fechado", async () => {
  const app = criar(async () => { throw new Error("janela fechada"); });
  assert.deepEqual(await app.estado(), { herdrApp: "fechado", espacos: [], recentes: [], foco: null, maquinas: [], tema: null });
});

test("aba_nova_passa_focus_false", async () => {
  const chamadas: string[][] = [];
  const app = criar(async (args) => { if (args[0] === "do") chamadas.push(args); return "{}"; });
  await app.abaNova({ espaco: "sp1" });
  await app.abaFechar({ aba: "tb1" });
  assert.deepEqual(chamadas[0], ["do", "tab.new", "--space", "sp1", "--focus", "false"]);
  assert.deepEqual(chamadas[1], ["do", "tab.close", "--id", "tb1", "--confirmed", "true"]);
});

test("so_avisa_quando_o_estado_muda", async () => {
  const avisos: [string, unknown][] = [];
  let ls: unknown = LS;
  const app = criar(async () => { if (!ls) throw new Error("fechado"); return JSON.stringify(ls); }, avisos);
  await app.atualizar();
  await app.atualizar();
  assert.equal(avisos.length, 1);
  // estado_mudou_nao_leva_o_estado: o aviso vai a todos os navegadores do dono, liberados ou não
  assert.deepEqual(avisos[0], ["estado.mudou", { herdrApp: "aberto" }]);
  ls = null;
  await app.atualizar(); // 1ª falha: mantém o estado anterior, nada a avisar
  assert.equal(avisos.length, 1);
  await app.atualizar();
  assert.equal(avisos.length, 2);
  assert.equal((avisos[1][1] as any).herdrApp, "fechado");
});

test("reenvia_estado_ao_reconectar", async () => {
  const avisos: [string, unknown][] = [];
  let aoConectar = () => {};
  const app = criar(async () => JSON.stringify(LS), avisos, (fn) => { aoConectar = fn; });
  await app.atualizar();
  assert.equal(avisos.length, 1);
  aoConectar(); // a ponte reconectou ao servidor
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(avisos.length, 2);
  assert.equal((avisos[1][1] as any).herdrApp, "aberto");
});

test("uma_falha_isolada_nao_fecha", async () => {
  let falha = false;
  const app = criar(async () => { if (falha) throw new Error("timeout"); return JSON.stringify(LS); });
  await app.atualizar();
  falha = true;
  const e = await app.atualizar();
  assert.equal(e.herdrApp, "aberto");
  assert.deepEqual(e.foco, { espaco: "sp2", aba: "tb3" });
});

test("duas_falhas_seguidas_fecham", async () => {
  let falha = false;
  const app = criar(async () => { if (falha) throw new Error("timeout"); return JSON.stringify(LS); });
  await app.atualizar();
  falha = true;
  await app.atualizar();
  assert.equal((await app.atualizar()).herdrApp, "fechado");
});

test("fechado_volta_a_aberto", async () => {
  const avisos: [string, unknown][] = [];
  let falha = false;
  const app = criar(async () => { if (falha) throw new Error("fechado"); return JSON.stringify(LS); }, avisos);
  await app.atualizar();
  falha = true;
  await app.atualizar();
  await app.atualizar();
  falha = false;
  assert.equal((await app.atualizar()).herdrApp, "aberto");
  assert.deepEqual(avisos.map(([, d]) => (d as any).herdrApp), ["aberto", "fechado", "aberto"]);
});

type Chamada = { maquina: string | null; argv: string[]; opcoes?: any };
function maquinasFalsas(respostas: Record<string, string>, chamadas: Chamada[]): Maquinas {
  return {
    exec: async (maquina, argv, opcoes) => {
      chamadas.push({ maquina, argv, opcoes });
      const b = respostas[`${maquina}|${argv[2]}`];
      return b === undefined ? { code: 128, stdout: "", stderr: "fatal" } : { code: 0, stdout: b, stderr: "" };
    },
  } as Maquinas;
}

test("estado_traz_branch_do_espaco", async () => {
  const chamadas: Chamada[] = [];
  const maquinas = maquinasFalsas({ [`null|${LS.spaces[0].folder}`]: "main\n", "fedora|/b": "feature/x\n" }, chamadas);
  const app = criar(async () => JSON.stringify(LS), [], undefined, { maquinas });
  assert.deepEqual((await app.estado()).espacos.map((x) => x.branch), [null, null]); // 1ª vez: busca em segundo plano
  await app.esperarBranches();
  const e = await app.estado();
  assert.deepEqual(e.espacos.map((x) => x.branch), ["main", "feature/x"]);
  assert.equal(e.espacos[0].extra, 1); // campos do ls continuam
  assert.deepEqual(chamadas[0].argv, ["git", "-C", LS.spaces[0].folder, "branch", "--show-current"]);
  assert.equal(chamadas[0].opcoes.timeout, 5);
  assert.equal(chamadas[1].maquina, "fedora");
});

test("estado_traz_branch_pelo_core_em_outra_maquina", async () => {
  const chamadasCore: [string, any][] = [];
  const maquinas = criarMaquinas(async (metodo, params) => {
    chamadasCore.push([metodo, params]);
    return { code: 0, timed_out: false, stdout: Buffer.from("dev\n").toString("base64"), stderr: "" };
  });
  const ls = { spaces: [{ id: "sp2", name: "b", folder: "/b", machine: "fedora", tabs: [] }], recent: [] };
  const app = criar(async () => JSON.stringify(ls), [], undefined, { maquinas });
  await app.estado();
  await app.esperarBranches();
  const e = await app.estado();
  assert.equal(e.espacos[0].branch, "dev");
  assert.equal(chamadasCore[0][0], "machine.exec");
  assert.equal(chamadasCore[0][1].on, "fedora");
  assert.deepEqual(chamadasCore[0][1].argv, ["git", "-C", "/b", "branch", "--show-current"]);
});

test("pasta_sem_git_tem_branch_nulo", async () => {
  const pasta = await mkdtemp(join(tmpdir(), "ponte-semgit-"));
  const repo = await mkdtemp(join(tmpdir(), "ponte-git-"));
  try {
    execFileSync("git", ["init", "-b", "principal", repo], { stdio: "ignore" });
    const ls = { spaces: [{ id: "a", name: "a", folder: pasta, machine: null, tabs: [] }, { id: "b", name: "b", folder: repo, machine: null, tabs: [] }], recent: [] };
    const app = criarApp({ exec: async () => JSON.stringify(ls), caminhoTema: "/x/t.json", caminhoCores: "/x/s.json", avisar: () => {}, aoConectar: () => {} });
    await app.estado();
    await app.esperarBranches();
    const e = await app.estado();
    assert.equal(e.espacos[0].branch, null);
    assert.equal(e.espacos[1].branch, "principal");
  } finally {
    await rm(pasta, { recursive: true, force: true });
    await rm(repo, { recursive: true, force: true });
  }
});

test("branch_fica_em_cache_15s", async () => {
  const chamadas: Chamada[] = [];
  const maquinas = maquinasFalsas({ [`null|${LS.spaces[0].folder}`]: "main\n" }, chamadas); // fedora falha: erro também fica em cache
  let agora = 1000;
  const app = criar(async () => JSON.stringify(LS), [], undefined, { maquinas, agora: () => agora });
  await app.estado();
  await app.esperarBranches();
  assert.equal(chamadas.length, 2);
  agora += 14_000;
  await app.estado();
  await app.esperarBranches();
  assert.equal(chamadas.length, 2);
  agora += 2_000; // 16 s
  await app.estado();
  await app.esperarBranches();
  assert.equal(chamadas.length, 4);
});

test("cor_vem_de_space_colors", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ponte-cores-"));
  try {
    const caminhoCores = join(dir, "shared.json");
    await writeFile(caminhoCores, JSON.stringify({ "space.colors": { sp1: "ansi4" }, outra: 1 }));
    const avisos: [string, unknown][] = [];
    const app = criar(async () => JSON.stringify(LS), avisos, undefined, { caminhoCores });
    const e = await app.atualizar();
    assert.deepEqual(e.espacos.map((x) => x.cor), ["ansi4", null]);
    assert.equal(avisos.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("shared_json_invalido_mantem_ultima_cor", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ponte-cores-"));
  try {
    const caminhoCores = join(dir, "shared.json");
    await writeFile(caminhoCores, JSON.stringify({ "space.colors": { sp1: "#112233" } }));
    let agora = 0;
    const app = criar(async () => JSON.stringify(LS), [], undefined, { caminhoCores, agora: () => agora });
    assert.equal((await app.estado()).espacos[0].cor, "#112233");
    await writeFile(caminhoCores, '{"space.colors": {"sp1": "ans');
    agora += 3000;
    assert.equal((await app.estado()).espacos[0].cor, "#112233");
    await writeFile(caminhoCores, JSON.stringify({ "space.colors": { sp1: "ansi2" } }));
    agora += 3000;
    assert.equal((await app.estado()).espacos[0].cor, "ansi2");
    // dentro de 2 s não relê
    await writeFile(caminhoCores, JSON.stringify({ "space.colors": { sp1: "ansi5" } }));
    agora += 1000;
    assert.equal((await app.estado()).espacos[0].cor, "ansi2");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("maquina_remota_lenta_nao_atrasa_o_estado", async () => {
  const maquinas = { exec: async (m: string | null) => (m ? new Promise(() => {}) : { code: 0, stdout: "main\n", stderr: "" }) } as unknown as Maquinas;
  const app = criar(async () => JSON.stringify(LS), [], undefined, { maquinas });
  const t0 = Date.now();
  const e = await app.estado();
  assert.ok(Date.now() - t0 < 200);
  assert.equal(e.espacos[1].branch, null);
  await new Promise((r) => setTimeout(r, 20));
  const e2 = await app.estado(); // o local já chegou, o remoto continua pendente sem travar nada
  assert.equal(e2.espacos[0].branch, "main");
  assert.equal(e2.espacos[1].branch, null);
});

test("branch_atualizada_em_segundo_plano_aparece_no_proximo_tick", async () => {
  let branch = "main\n";
  let agora = 0;
  const maquinas = { exec: async () => ({ code: 0, stdout: branch, stderr: "" }) } as unknown as Maquinas;
  const avisos: [string, unknown][] = [];
  const app = criar(async () => JSON.stringify(LS), avisos, undefined, { maquinas, agora: () => agora });
  await app.atualizar();
  await app.esperarBranches();
  await app.atualizar();
  assert.equal(avisos.length, 2); // null -> main
  branch = "outra\n";
  agora += 16_000;
  const antes = await app.atualizar(); // devolve o antigo e atualiza ao fundo
  assert.equal(antes.espacos[0].branch, "main");
  await app.esperarBranches();
  const depois = await app.atualizar();
  assert.equal(avisos.length, 3); // mudou: avisa (sem dados do estado)
  assert.equal(depois.espacos[0].branch, "outra");
});

test("cor_nao_string_e_ignorada", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ponte-cores-"));
  try {
    const caminhoCores = join(dir, "shared.json");
    await writeFile(caminhoCores, JSON.stringify({ "space.colors": { sp1: 5, sp2: { a: 1 } } }));
    const e = await criar(async () => JSON.stringify(LS), [], undefined, { caminhoCores }).estado();
    assert.deepEqual(e.espacos.map((x) => x.cor), [null, null]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("terminal_traz_desde_da_ultima_mudanca_de_status", async () => {
  let t = 1000;
  let status = "working";
  const ls = () => JSON.stringify({ spaces: [{ id: "sp1", name: "a", machine: "fedora", active: true, tabs: [{ id: "tb1", name: "1", active: true, terminals: [
    { terminal: "t1", status, app: "claude-code", name: null, sub_agents: [] },
  ] }] }] });
  const app = criar(async () => ls(), [], () => {}, { agora: () => t });
  const desde = async () => (await app.estado()).espacos[0].tabs[0].terminals[0].desde;
  assert.equal(await desde(), 1000);
  t = 5000;
  assert.equal(await desde(), 1000); // mesmo status: o instante não muda
  status = "idle";
  t = 9000;
  assert.equal(await desde(), 9000);
});
