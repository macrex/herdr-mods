import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarConversas, cwdsDoCore } from "./conversas.ts";
import { ErroProgramaAusente, type Maquinas } from "./maquina.ts";

const SCRIPT = join(import.meta.dirname, "..", "..", "conversas", "conversas.py");

test("conversas_listar_devolve_grupos", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ponte-conv-"));
  const antes = process.env.CLAUDE_CONFIG_DIR, codexAntes = process.env.CODEX_HOME;
  try {
    const pasta = join(dir, "projects", "proj");
    await mkdir(pasta, { recursive: true });
    const linha = (o: object) => JSON.stringify(o);
    await writeFile(
      join(pasta, "11111111-2222-3333-4444-555555555555.jsonl"),
      [
        linha({ type: "user", cwd: dir, sessionId: "11111111-2222-3333-4444-555555555555", timestamp: "2026-01-01T10:00:00Z", message: { role: "user", content: "Oi, Claude" } }),
        linha({ type: "assistant", cwd: dir, timestamp: "2026-01-01T10:00:05Z", message: { role: "assistant", content: [{ type: "text", text: "Olá!" }] } }),
      ].join("\n") + "\n",
    );
    process.env.CLAUDE_CONFIG_DIR = dir;
    process.env.CODEX_HOME = dir; // sem sessões do Codex: as reais da máquina não entram
    const grupos: any[] = await criarConversas({ script: SCRIPT }).listar({ maquina: null });
    assert.ok(Array.isArray(grupos));
    assert.equal(grupos.length, 1);
    assert.equal(grupos[0].conversas[0].id, "11111111-2222-3333-4444-555555555555");
  } finally {
    if (antes === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = antes;
    if (codexAntes === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = codexAntes;
    await rm(dir, { recursive: true, force: true });
  }
});

const LS = {
  spaces: [
    { id: "sp1", folder: "C:\\x", machine: null, tabs: [{ id: "tb1", terminals: [] }] },
    { id: "sp2", folder: "/home/u/proj", machine: "fedora", tabs: [{ id: "tb2", terminals: [] }] },
    { id: "sp3", folder: "/home/u", machine: "fedora", tabs: [{ id: "tb3", terminals: [{ terminal: "t3", pane: "p3" }] }] },
  ],
};

function comLs(ls: unknown, cwds = new Map<string, string>()) {
  const chamadas: string[][] = [];
  const exec = async (args: string[]) => { chamadas.push(args); return args[0] === "ls" ? JSON.stringify(ls) : "{}"; };
  return { chamadas, conv: criarConversas({ script: SCRIPT, exec, cwds: async () => cwds }) };
}

test("retomar_usa_aba_nova_no_espaco_da_pasta_na_maquina", async () => {
  const { chamadas, conv } = comLs(LS);
  await conv.retomar({ maquina: "fedora", id: "abc", cwd: "/home/u/proj/", titulo: "Meu título" });
  const [fazer] = chamadas.filter((c) => c[0] === "do");
  assert.deepEqual(fazer, [
    "do", "tab.new", "--space", "sp2", "--folder", "/home/u/proj/",
    "--argv", JSON.stringify(["claude", "--dangerously-skip-permissions", "--resume", "abc"]),
    "--name", "Meu título", "--focus", "false",
  ]);
});

test("retomar_conversa_do_codex_usa_codex_resume", async () => {
  const { chamadas, conv } = comLs(LS);
  await conv.retomar({ maquina: "fedora", id: "01a2", cwd: "/home/u/proj", titulo: "t", agente: "codex" });
  const [fazer] = chamadas.filter((c) => c[0] === "do");
  assert.equal(fazer[fazer.indexOf("--argv") + 1], JSON.stringify(["codex", "resume", "01a2"]));
});

test("retomar_sem_espaco_na_pasta_cria_espaco_novo_na_maquina", async () => {
  const { chamadas, conv } = comLs(LS);
  await conv.retomar({ maquina: "fedora", id: "abc", cwd: "/outra", titulo: "t" });
  const [fazer] = chamadas.filter((c) => c[0] === "do");
  assert.deepEqual(fazer.slice(0, 4), ["do", "space.new", "--folder", "/outra"]);
  assert.ok(fazer.join(" ").includes("--machine fedora"));
  assert.deepEqual(fazer.slice(-2), ["--focus", "false"]);
  // máquina local: sem --machine, e não reaproveita espaço de outra máquina
  const l = comLs(LS);
  await l.conv.retomar({ maquina: null, id: "z", cwd: "/home/u/proj", titulo: "t" });
  const [local] = l.chamadas.filter((c) => c[0] === "do");
  assert.equal(local[1], "space.new");
  assert.ok(!local.includes("--machine"));
});

test("retomar_usa_o_espaco_do_painel_na_pasta", async () => {
  const ls = {
    spaces: [
      { id: "spPasta", folder: "/work/x", machine: "fedora", tabs: [{ id: "tbA", terminals: [{ terminal: "t1" }] }] },
      { id: "spPainel", folder: "/work", machine: "fedora", tabs: [{ id: "tbB", terminals: [{ terminal: "t2" }] }] },
      { id: "spOutra", folder: "/work", machine: null, tabs: [{ id: "tbC", terminals: [{ terminal: "t3" }] }] },
    ],
  };
  // t2 (espaço da máquina fedora) e t3 (outra máquina) estão na pasta; vale o painel da mesma máquina, antes de `folder`.
  const { chamadas, conv } = comLs(ls, new Map([["t1", "/work"], ["t2", "/work/x/"], ["t3", "/work/x"]]));
  await conv.retomar({ maquina: "fedora", id: "abc", cwd: "/work/x", titulo: "t" });
  const [fazer] = chamadas.filter((c) => c[0] === "do");
  assert.equal(fazer[1], "tab.new");
  assert.equal(fazer[fazer.indexOf("--space") + 1], "spPainel");
});

function maquinasFalsas(respostas: ((maquina: string | null, argv: string[]) => any)[]) {
  const chamadas: string[][] = [];
  const m: Maquinas = {
    exec: async (maquina, argv) => {
      chamadas.push(argv);
      const r = respostas[chamadas.length - 1](maquina, argv);
      if (r instanceof Error) throw r;
      return r;
    },
    listar: async () => [],
    lerTexto: async () => "",
  };
  return { chamadas, m };
}

test("plano_b_python_so_quando_python3_nao_existe", async () => {
  // python3 não existe (o core responde spawn_failed): tenta `python`.
  const a = maquinasFalsas([() => new ErroProgramaAusente("python3"), () => ({ code: 0, stdout: "{}", stderr: "" })]);
  await criarConversas({ script: SCRIPT, maquinas: a.m }).renomear({ maquina: "fedora", id: "i", nome: "n" });
  assert.deepEqual(a.chamadas.map((c) => c[0]), ["python3", "python"]);
  // código 127 também vale como "não existe".
  const b = maquinasFalsas([() => ({ code: 127, stdout: "", stderr: "not found" }), () => ({ code: 0, stdout: "{}", stderr: "" })]);
  await criarConversas({ script: SCRIPT, maquinas: b.m }).renomear({ maquina: "fedora", id: "i", nome: "n" });
  assert.deepEqual(b.chamadas.map((c) => c[0]), ["python3", "python"]);
  // outro erro do python3: nenhuma segunda chamada, e o erro original aparece.
  const c = maquinasFalsas([() => ({ code: 1, stdout: "", stderr: "boom do python3" })]);
  await assert.rejects(criarConversas({ script: SCRIPT, maquinas: c.m }).renomear({ maquina: "fedora", id: "i", nome: "n" }), /boom do python3/);
  assert.equal(c.chamadas.length, 1);
});

test("retomar_acha_painel_de_outra_maquina_com_endereco_prefixado", async () => {
  // `herdr-app ls` e `terminal.list` usam o mesmo endereço, com o prefixo da máquina nas remotas (fedora/t3).
  const ls = {
    spaces: [
      { id: "spLocal", folder: "C:\\x", machine: null, tabs: [{ id: "tbA", terminals: [{ terminal: "t3" }] }] },
      { id: "spFedora", folder: "/home/u", machine: "fedora", tabs: [{ id: "tbB", terminals: [{ terminal: "fedora/t3" }] }] },
    ],
  };
  const { chamadas, conv } = comLs(ls, new Map([["t3", "/work/x"], ["fedora/t3", "/work/x"]]));
  await conv.retomar({ maquina: "fedora", id: "abc", cwd: "/work/x", titulo: "t" });
  const [fazer] = chamadas.filter((c) => c[0] === "do");
  assert.equal(fazer[fazer.indexOf("--space") + 1], "spFedora");
});

test("cwdsDoCore_registra_falha_do_terminal_list", async () => {
  const linhas: string[] = [];
  const m = await cwdsDoCore(async () => { throw new Error("core fora"); }, (l) => linhas.push(l));
  assert.equal(m.size, 0);
  assert.match(linhas[0], /terminal\.list.*core fora/);
});
