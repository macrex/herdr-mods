import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { ConexaoCore, QUADRO, caminhoSocket, chamar } from "./core.ts";
import { abrirFluxo, registrarMetodosTerminal, type Fluxo } from "./terminal.ts";
import { definirGuarda, definirEnviador, responder } from "./despacho.ts";

// Estes testes exercitam os métodos, não a contrasenha (coberta em contrasenha.test.ts): guarda que aceita tudo.
export const LIVRE = { desbloquear: async () => ({}), conferir: () => "teste", bloquear() {} };
definirGuarda(LIVRE);

// Os testes de integração falam com o herdr-core de verdade; só rodam com HERDR_TESTE=1.
// Cada um cria o seu terminal descartável e o remove no fim (nunca toca nos do usuário).
const integracao = { skip: process.env.HERDR_TESTE !== "1" && "precisa de HERDR_TESTE=1", timeout: 30000 };

const pasta = mkdtempSync(join(tmpdir(), "ponte-terminal-"));
after(() => rmSync(pasta, { recursive: true, force: true }));

// Programa de teste: mostra "pronto" em vermelho, ecoa o código de cada tecla,
// sai com "q" e, com "g", escreve o TEXTO várias vezes.
const TEXTO = "ação, coração e pão — 🎉👍🏽 çÇ ü ñ 日本語 ✓";
const REPETICOES = 300;
const programa = join(pasta, "teclas.py");
writeFileSync(
  programa,
  `import sys
try:
    import msvcrt
    ler = msvcrt.getwch
except ImportError:
    import tty
    tty.setraw(0)
    ler = lambda: sys.stdin.read(1)
def escrever(s):
    sys.stdout.write(s)
    sys.stdout.flush()
escrever("\\x1b[31mvermelho\\x1b[0m pronto\\r\\n")
while True:
    c = ler()
    if c == "q":
        break
    if c == "g":
        for i in range(${REPETICOES}):
            escrever("%03d ${TEXTO}\\r\\n" % i)
        escrever("fim-da-saida\\r\\n")
        continue
    escrever("tecla %04x\\r\\n" % ord(c))
`,
  "utf8",
);

let contador = 0;
function criarDescartavel(): string {
  const nome = `ponte-teste-${process.pid}-${++contador}`;
  const python = process.platform === "win32" ? "python" : "python3";
  execFileSync("hc", ["run", "--bg", "--no-parent", "--name", nome, "--label", "teste=ponte", python, programa], { stdio: "ignore" });
  return nome;
}
function removerDescartavel(nome: string) {
  for (const args of [["kill", nome], ["rm", nome]]) {
    try {
      execFileSync("hc", args, { stdio: "ignore" });
    } catch {}
  }
}

async function esperarAte(cond: () => boolean, ms = 10000, oque = "condição") {
  const limite = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > limite) throw new Error(`não aconteceu em ${ms} ms: ${oque}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

function coletar(fluxo: Fluxo) {
  const pedacos: Buffer[] = [];
  fluxo.on("saida", (b: Uint8Array) => pedacos.push(Buffer.from(b)));
  return { bytes: () => Buffer.concat(pedacos), texto: () => Buffer.concat(pedacos).toString("utf8") };
}

test("socket_vem_do_ambiente_ou_do_padrao_da_plataforma", () => {
  assert.equal(caminhoSocket({ HC_SOCKET: "/x.sock", HC_TERMINAL_SOCKET: "/y.sock" }, "linux"), "/x.sock");
  assert.equal(caminhoSocket({ HC_TERMINAL_SOCKET: "/y.sock" }, "linux"), "/y.sock");
  assert.equal(caminhoSocket({ XDG_RUNTIME_DIR: "/run/user/1000" }, "linux"), "/run/user/1000/herdr-core/default.sock");
  assert.match(caminhoSocket({}, "win32"), /^\\\\\.\\pipe\\herdr-core-.+-default\.sock$/);
});

test("fluxos_fecham_quando_a_conexao_com_o_servidor_cai", async () => {
  // Fluxos falsos: nada de core aqui, só o mapa de fluxos e o gancho de desconexão.
  const fechados: string[] = [];
  let n = 0;
  const abrirFalso = async () => {
    const f = Object.assign(new EventEmitter(), { id: `falso-${++n}`, cols: 80, rows: 24, digitar() {}, fechar() { fechados.push(f.id); } });
    return f as unknown as Fluxo;
  };
  registrarMetodosTerminal(abrirFalso);
  try {
    definirEnviador(() => {}); // a ponte conectada ao servidor (como no onopen de conexao.ts)
    const ids: string[] = [];
    for (const t of ["t1", "t2", "t3"]) {
      const r = await responder({ tipo: "pedido", id: t, metodo: "terminal.abrir", params: { terminal: t } });
      assert.equal(r.ok, true, r.erro);
      ids.push((r.resultado as any).fluxo);
    }
    definirEnviador(null); // a conexão caiu (como no onclose de conexao.ts)
    assert.deepEqual([...fechados].sort(), [...ids].sort());
    for (const fluxo of ids) {
      const r = await responder({ tipo: "pedido", id: "d", metodo: "terminal.digitar", params: { fluxo, dados: "" } });
      assert.equal(r.ok, false);
      assert.match(r.erro!, /Fluxo desconhecido/);
    }
  } finally {
    definirEnviador(null);
    registrarMetodosTerminal();
  }
});

test("digita_e_le_no_terminal_descartavel", integracao, async () => {
  const nome = criarDescartavel();
  const avisos: any[] = [];
  definirEnviador((m) => avisos.push(m));
  let fluxo: string | undefined;
  try {
    registrarMetodosTerminal();
    const r = await responder({ tipo: "pedido", id: "1", metodo: "terminal.abrir", params: { terminal: nome } });
    assert.equal(r.ok, true, r.erro);
    fluxo = (r.resultado as any).fluxo;
    const saida = () =>
      Buffer.concat(
        avisos.filter((a) => a.evento === "terminal.saida" && a.dados.fluxo === fluxo).map((a) => Buffer.from(a.dados.dados, "base64")),
      ).toString("utf8");
    await esperarAte(() => saida().includes("pronto"), 10000, "pronto");
    // a saída chega com cores (sequências ESC de cor)
    assert.match(saida(), /\x1b\[[0-9;]*m/);

    // Uma tecla por pedido, como o xterm da página manda (um Esc colado na tecla
    // seguinte vira Alt+tecla no terminal, como em qualquer terminal).
    const teclas = ["a", "b", "c", "\r", "\x1b", "\x03", "é", "ã"];
    for (const [i, t] of teclas.entries()) {
      const r2 = await responder({
        tipo: "pedido",
        id: `d${i}`,
        metodo: "terminal.digitar",
        params: { fluxo, dados: Buffer.from(t, "utf8").toString("base64") },
      });
      assert.equal(r2.ok, true, r2.erro);
      // intervalo de gente digitando: sem ele, o Esc e a tecla seguinte podem chegar juntos
      await new Promise((r) => setTimeout(r, 30));
    }
    const esperado = teclas.map((c) => `tecla ${c.codePointAt(0)!.toString(16).padStart(4, "0")}`);
    await esperarAte(() => esperado.every((l) => saida().includes(l)), 10000, "teclas ecoadas");
    const ordem = esperado.map((l) => saida().indexOf(l));
    assert.deepEqual(ordem, [...ordem].sort((a, b) => a - b));
  } finally {
    if (fluxo) await responder({ tipo: "pedido", id: "3", metodo: "terminal.fechar", params: { fluxo } });
    definirEnviador(null);
    removerDescartavel(nome);
  }
});

test("nao_muda_o_tamanho_do_terminal", integracao, async () => {
  const nome = criarDescartavel();
  try {
    const antes: any = await chamar("terminal.get", { terminal: nome });
    const fluxo = await abrirFluxo(nome);
    const s = coletar(fluxo);
    assert.equal(fluxo.cols, antes.cols);
    assert.equal(fluxo.rows, antes.rows);
    await esperarAte(() => s.texto().includes("pronto"), 10000, "pronto");
    fluxo.digitar(Buffer.from("xyz"));
    await esperarAte(() => s.texto().includes("tecla 007a"), 10000, "eco do z");
    const durante: any = await chamar("terminal.get", { terminal: nome });
    fluxo.fechar();
    const depois: any = await chamar("terminal.get", { terminal: nome });
    assert.deepEqual([durante.cols, durante.rows], [antes.cols, antes.rows]);
    assert.deepEqual([depois.cols, depois.rows], [antes.cols, antes.rows]);
  } finally {
    removerDescartavel(nome);
  }
});

test("avisa_fim_quando_o_programa_sai", integracao, async () => {
  const nome = criarDescartavel();
  try {
    const fluxo = await abrirFluxo(nome);
    const s = coletar(fluxo);
    let fim = false;
    fluxo.on("fim", () => (fim = true));
    await esperarAte(() => s.texto().includes("pronto"), 10000, "pronto");
    fluxo.digitar(Buffer.from("q"));
    await esperarAte(() => fim, 10000, "fim");
  } finally {
    removerDescartavel(nome);
  }
});

test("saida_com_acentos_e_emoji_intacta", integracao, async () => {
  const nome = criarDescartavel();
  try {
    const fluxo = await abrirFluxo(nome);
    const s = coletar(fluxo);
    await esperarAte(() => s.texto().includes("pronto"), 10000, "pronto");
    fluxo.digitar(Buffer.from("g"));
    await esperarAte(() => s.texto().includes("fim-da-saida"), 20000, "fim da saída grande");
    const bytes = s.bytes();
    for (let i = 0; i < REPETICOES; i++) {
      const linha = Buffer.from(`${String(i).padStart(3, "0")} ${TEXTO}`, "utf8");
      assert.ok(bytes.includes(linha), `linha ${i} não chegou íntegra`);
    }
    fluxo.fechar();
  } finally {
    removerDescartavel(nome);
  }
});

// Testemunha independente: todas as mudanças de tamanho do terminal, pelo events.subscribe.
async function testemunharTamanhos(terminal: string) {
  const con = await ConexaoCore.abrir();
  const sub = await con.chamar("events.subscribe", { terminal });
  const vistos: string[] = [];
  let resto = "";
  con.ouvir(sub.channel, (tipo, dados) => {
    if (tipo !== QUADRO.DADOS) return;
    resto += dados.toString("utf8");
    const linhas = resto.split("\n");
    resto = linhas.pop()!;
    for (const l of linhas) {
      const ev = JSON.parse(l).params;
      if (ev?.type === "size") vistos.push(`${ev.data.cols}x${ev.data.rows}`);
    }
  });
  return { vistos, fechar: () => con.fechar() };
}

test("acompanha_o_tamanho_definido_pelo_pc", integracao, async () => {
  const nome = criarDescartavel();
  let pc: ConexaoCore | undefined;
  let testemunha: Awaited<ReturnType<typeof testemunharTamanhos>> | undefined;
  try {
    const fluxo = await abrirFluxo(nome);
    const s = coletar(fluxo);
    const tamanhos: string[] = [];
    fluxo.on("tamanho", (c: number, r: number) => tamanhos.push(`${c}x${r}`));
    await esperarAte(() => s.texto().includes("pronto"), 10000, "pronto");
    testemunha = await testemunharTamanhos(nome);
    // Um segundo visualizador faz o papel do herdr-app no PC, noutro tamanho, e digita uma tecla.
    const novo = { cols: fluxo.cols - 37, rows: fluxo.rows - 11 };
    const doPc = `${novo.cols}x${novo.rows}`;
    pc = await ConexaoCore.abrir();
    const anexo = await pc.chamar("terminal.attach", { terminal: nome, cols: novo.cols, rows: novo.rows });
    pc.ouvir(anexo.channel, () => {});
    pc.quadro(anexo.channel, QUADRO.DADOS, Buffer.from("p"));
    await esperarAte(() => tamanhos.includes(doPc), 10000, "tamanho do PC");
    assert.deepEqual([fluxo.cols, fluxo.rows], [novo.cols, novo.rows]);
    // A página digita: o terminal fica no tamanho do PC, sem ir e voltar.
    fluxo.digitar(Buffer.from("x"));
    await esperarAte(() => s.texto().includes("tecla 0078"), 10000, "eco do x");
    await new Promise((r) => setTimeout(r, 500));
    const t: any = await chamar("terminal.get", { terminal: nome });
    assert.deepEqual([t.cols, t.rows], [novo.cols, novo.rows]);
    assert.deepEqual(tamanhos, [doPc]);
    assert.deepEqual(testemunha.vistos, [doPc]);
    fluxo.fechar();
  } finally {
    testemunha?.fechar();
    pc?.fechar();
    removerDescartavel(nome);
  }
});

test("liberacao_vencida_fecha_os_fluxos_dela", async () => {
  const fechados: string[] = [];
  let n = 0;
  const abrirFalso = async () => {
    const f = Object.assign(new EventEmitter(), { id: `lib-${++n}`, cols: 80, rows: 24, digitar() {}, fechar() { fechados.push(f.id); } });
    return f as unknown as Fluxo;
  };
  let vencer: (hash: string) => void = () => {};
  // conferir devolve a própria liberação como "hash", para o teste saber quem é quem
  definirGuarda({ desbloquear: async () => ({}), conferir: (l: unknown) => String(l), bloquear() {} });
  registrarMetodosTerminal(abrirFalso, (fn) => (vencer = fn));
  try {
    definirEnviador(() => {});
    const abrir = async (liberacao: string) =>
      ((await responder({ tipo: "pedido", id: liberacao, metodo: "terminal.abrir", params: { terminal: "t" }, liberacao })).resultado as any).fluxo;
    const deA = await abrir("A");
    const deB = await abrir("B");
    vencer("A");
    assert.deepEqual(fechados, [deA]);
    const r = await responder({ tipo: "pedido", id: "d", metodo: "terminal.digitar", params: { fluxo: deB, dados: "" }, liberacao: "B" });
    assert.equal(r.ok, true, r.erro); // o de outra liberação fica
  } finally {
    definirEnviador(null);
    definirGuarda(LIVRE);
    registrarMetodosTerminal();
  }
});
