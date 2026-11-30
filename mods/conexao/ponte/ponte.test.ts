import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarServidor } from "../../../remoto/servidor/principal.ts";
import { parearComputador, lerConfig } from "./config.ts";
import { executarPonte } from "./conexao.ts";
import { definirGuarda, registrar } from "./despacho.ts";

// Estes testes exercitam os métodos, não a contrasenha (coberta em contrasenha.test.ts): guarda que aceita tudo.
export const LIVRE = { desbloquear: async () => ({}), conferir: () => "teste", bloquear() {} };
definirGuarda(LIVRE);

const pasta = mkdtempSync(join(tmpdir(), "ponte-teste-"));
after(() => rmSync(pasta, { recursive: true, force: true }));

async function servidorFalso() {
  const s = await criarServidor({ porta: 0, arquivoDados: join(pasta, `dados-${Math.random()}.json`), pastaSite: pasta });
  return { ...s, url: `http://127.0.0.1:${s.porta}` };
}
async function post(url: string, caminho: string, corpo?: unknown) {
  const r = await fetch(url + caminho, { method: "POST", body: JSON.stringify(corpo ?? {}) });
  return r.json() as Promise<any>;
}

test("parear_grava_config_com_token", async () => {
  const s = await servidorFalso();
  try {
    const arquivo = join(pasta, "pareada.json");
    const { codigo } = await post(s.url, "/api/herdr/codigos");
    await parearComputador({ servidor: s.url, codigo, nome: "PC teste", arquivo });
    const c = JSON.parse(readFileSync(arquivo, "utf8"));
    assert.equal(c.servidor, s.url);
    assert.equal(c.nome, "PC teste");
    assert.match(c.token, /^[0-9a-f]{64}$/);
    assert.ok(c.computadorId);
    assert.deepEqual(lerConfig(arquivo), c);
  } finally {
    await s.fechar();
  }
});

test("reconecta_com_espera_crescente_ate_30s", async () => {
  const s = await servidorFalso();
  const url = s.url;
  await s.fechar(); // porta sem ninguém: toda tentativa falha
  const arquivo = join(pasta, "reconecta.json");
  writeFileSync(arquivo, JSON.stringify({ servidor: url, computadorId: "x", token: "t", nome: "n" }));
  const esperas: number[] = [];
  const ctl = new AbortController();
  await executarPonte({
    arquivoConfig: arquivo,
    sinal: ctl.signal,
    log: () => {},
    esperar: async (ms) => {
      esperas.push(ms);
      if (esperas.length >= 8) ctl.abort();
    },
  });
  assert.deepEqual(esperas, [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
});

test("para_de_tentar_com_401_e_grava_erro", async () => {
  const s = await servidorFalso();
  try {
    const arquivo = join(pasta, "revogada.json");
    writeFileSync(arquivo, JSON.stringify({ servidor: s.url, computadorId: "x", token: "invalido", nome: "n" }));
    let esperas = 0;
    const codigo = await executarPonte({ arquivoConfig: arquivo, log: () => {}, esperar: async () => void esperas++ });
    assert.notEqual(codigo, 0);
    assert.equal(esperas, 0);
    assert.equal(lerConfig(arquivo).erro, "pareamento revogado");
  } finally {
    await s.fechar();
  }
});

test("metodo_desconhecido_responde_ok_false", async () => {
  const s = await servidorFalso();
  const ctl = new AbortController();
  try {
    const arquivo = join(pasta, "pedidos.json");
    await parearComputador({ servidor: s.url, codigo: (await post(s.url, "/api/herdr/codigos")).codigo, nome: "n", arquivo });
    registrar("eco", async (p) => ({ eco: p.x }));
    const rodando = executarPonte({ arquivoConfig: arquivo, sinal: ctl.signal, log: () => {} });
    const id = lerConfig(arquivo).computadorId;
    const nav = new WebSocket(`ws://127.0.0.1:${s.porta}/api/herdr/navegador`);
    await new Promise((ok) => (nav.onopen = ok));
    const pedir = (metodo: string, params: unknown) =>
      new Promise<any>((ok) => {
        const rid = String(Math.random());
        nav.addEventListener("message", function f(e) {
          const m = JSON.parse(String(e.data));
          if (m.tipo === "resposta" && m.id === rid) {
            nav.removeEventListener("message", f);
            ok(m);
          }
        });
        const enviar = () => nav.send(JSON.stringify({ tipo: "pedido", id: rid, computador: id, metodo, params }));
        enviar();
      });
    // espera a ponte conectar: tenta até uma resposta que não seja "sem ponte"
    let r: any;
    for (let i = 0; i < 50; i++) {
      r = await pedir("nao.existe", {});
      if (!/sem ponte/i.test(r.erro ?? "")) break;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    assert.equal(r.ok, false);
    assert.match(r.erro, /nao\.existe/);
    const e = await pedir("eco", { x: 7 });
    assert.deepEqual(e, { tipo: "resposta", id: e.id, ok: true, resultado: { eco: 7 } });
    nav.close();
    ctl.abort();
    await rodando;
  } finally {
    ctl.abort();
    await s.fechar();
  }
});

test("resultado_nao_serializavel_responde_ok_false_sem_derrubar", async () => {
  const s = await servidorFalso();
  const ctl = new AbortController();
  const rejeicoes: unknown[] = [];
  const ouvir = (e: unknown) => void rejeicoes.push(e);
  process.on("unhandledRejection", ouvir);
  try {
    const arquivo = join(pasta, "ciclo.json");
    await parearComputador({ servidor: s.url, codigo: (await post(s.url, "/api/herdr/codigos")).codigo, nome: "n", arquivo });
    registrar("ciclo", async () => {
      const a: any = {};
      a.a = a;
      return a;
    });
    registrar("grande", async () => ({ n: 10n }));
    registrar("ok", async () => "vivo");
    const rodando = executarPonte({ arquivoConfig: arquivo, sinal: ctl.signal, log: () => {} });
    const id = lerConfig(arquivo).computadorId;
    const nav = new WebSocket(`ws://127.0.0.1:${s.porta}/api/herdr/navegador`);
    await new Promise((ok) => (nav.onopen = ok));
    const pedir = (metodo: string) =>
      new Promise<any>((ok) => {
        const rid = String(Math.random());
        nav.addEventListener("message", function f(e) {
          const m = JSON.parse(String(e.data));
          if (m.tipo === "resposta" && m.id === rid) {
            nav.removeEventListener("message", f);
            ok(m);
          }
        });
        nav.send(JSON.stringify({ tipo: "pedido", id: rid, computador: id, metodo, params: {} }));
      });
    let r: any;
    for (let i = 0; i < 50; i++) {
      r = await pedir("ciclo");
      if (!/sem ponte/i.test(r.erro ?? "")) break;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    assert.equal(r.ok, false);
    assert.equal(r.erro, "resposta não serializável");
    assert.equal((await pedir("grande")).erro, "resposta não serializável");
    assert.equal((await pedir("ok")).resultado, "vivo");
    await new Promise((ok) => setTimeout(ok, 50));
    assert.deepEqual(rejeicoes, []);
    nav.close();
    ctl.abort();
    await rodando;
  } finally {
    process.off("unhandledRejection", ouvir);
    ctl.abort();
    await s.fechar();
  }
});

test("despacho_sem_liberacao_responde_bloqueado", async () => {
  const { responder } = await import("./despacho.ts");
  const { criarGuarda, definirContrasenha, lerContrasenha } = await import("./contrasenha.ts");
  const arquivo = join(pasta, "guarda.json");
  writeFileSync(arquivo, JSON.stringify({ servidor: "http://x", computadorId: "c", token: "t", nome: "PC" }));
  await definirContrasenha(arquivo, "segredo-forte");
  definirGuarda(criarGuarda({ ler: () => lerContrasenha(arquivo) }));
  try {
    registrar("eco2", async (p) => p);
    assert.deepEqual(await responder({ tipo: "pedido", id: "1", metodo: "eco2", params: { x: 1 } }), { tipo: "resposta", id: "1", ok: false, erro: "bloqueado" });
    // desbloquear_nao_exige_liberacao
    const r: any = await responder({ tipo: "pedido", id: "2", metodo: "desbloquear", params: { senha: "segredo-forte" } });
    assert.equal(r.ok, true);
    const ok: any = await responder({ tipo: "pedido", id: "3", metodo: "eco2", params: { x: 1 }, liberacao: r.resultado.liberacao });
    assert.deepEqual(ok.resultado, { x: 1 });
    await responder({ tipo: "pedido", id: "4", metodo: "bloquear", liberacao: r.resultado.liberacao });
    assert.equal((await responder({ tipo: "pedido", id: "5", metodo: "eco2", params: {}, liberacao: r.resultado.liberacao })).erro, "bloqueado");
  } finally {
    definirGuarda(LIVRE);
  }
});

test("parear_de_novo_preserva_a_contrasenha", async () => {
  const s = await servidorFalso();
  try {
    const arquivo = join(pasta, "repareada.json");
    writeFileSync(arquivo, JSON.stringify({ servidor: "http://velho", computadorId: "x", token: "t", nome: "n", contrasenha: { sal: "c2Fs", hash: "aGFzaA==" } }));
    const { codigo } = await post(s.url, "/api/herdr/codigos");
    await parearComputador({ servidor: s.url, codigo, nome: "PC", arquivo });
    assert.deepEqual(lerConfig(arquivo).contrasenha, { sal: "c2Fs", hash: "aGFzaA==" });
  } finally {
    await s.fechar();
  }
});

test("terminal_fechar_nao_exige_liberacao", async () => {
  const { responder, definirGuarda } = await import("./despacho.ts");
  const fechados: unknown[] = [];
  registrar("terminal.fechar", async (p) => (fechados.push(p.fluxo), {}));
  definirGuarda({ desbloquear: async () => ({}), conferir: () => { throw new Error("bloqueado"); }, bloquear() {} });
  try {
    const r = await responder({ tipo: "pedido", id: "1", metodo: "terminal.fechar", params: { fluxo: "f9" } });
    assert.equal(r.ok, true, r.erro);
    assert.deepEqual(fechados, ["f9"]);
  } finally {
    definirGuarda(LIVRE);
  }
});
