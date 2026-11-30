import { describe, expect, it, vi } from "vitest";
import { abrirSessao, type ConexaoTerminal } from "./sessao";
import { bytesParaBase64 } from "./bytes";

function conexaoFalsa() {
  const ouvintes = new Map<string, Set<(a: any) => void>>();
  const conectar = new Set<() => void>();
  const desconectar = new Set<() => void>();
  const pedir = vi.fn<(c: string, m: string, p?: any) => Promise<unknown>>();
  const con: ConexaoTerminal = {
    pedir: (...a) => pedir(...a),
    ouvir: (ev, fn) => {
      ouvintes.set(ev, (ouvintes.get(ev) ?? new Set()).add(fn));
      return () => void ouvintes.get(ev)?.delete(fn);
    },
    aoConectar: (fn) => (conectar.add(fn), () => void conectar.delete(fn)),
    aoDesconectar: (fn) => (desconectar.add(fn), () => void desconectar.delete(fn)),
  };
  const avisar = (evento: string, dados: unknown, computador = "pc1") =>
    [...(ouvintes.get(evento) ?? [])].forEach((f) => f({ tipo: "aviso", computador, evento, dados }));
  const total = () => [...ouvintes.values()].reduce((n, s) => n + s.size, 0) + conectar.size + desconectar.size;
  return { con, pedir, avisar, total, reconectar: () => conectar.forEach((f) => f()), cair: () => desconectar.forEach((f) => f()) };
}

const esperar = () => new Promise((r) => setTimeout(r, 0));
const eventos = () => ({ aberto: vi.fn(), saida: vi.fn(), tamanho: vi.fn(), fim: vi.fn(), erro: vi.fn() });
const b64 = (...b: number[]) => bytesParaBase64(new Uint8Array(b));
const metodos = (pedir: ReturnType<typeof conexaoFalsa>["pedir"]) => pedir.mock.calls.map((c) => [c[1], c[2]]);

describe("sessao de terminal", () => {
  it("saida_antes_da_resposta_nao_se_perde", async () => {
    const f = conexaoFalsa();
    let responder!: (v: unknown) => void;
    f.pedir.mockImplementation((_c, m) => (m === "terminal.abrir" ? new Promise((r) => (responder = r)) : Promise.resolve({})));
    const ev = eventos();
    abrirSessao(f.con, "pc1", "fedora/t3", ev);
    expect(f.pedir).toHaveBeenCalledWith("pc1", "terminal.abrir", { terminal: "fedora/t3" });
    f.avisar("terminal.saida", { fluxo: "f1", dados: b64(0x41) });
    f.avisar("terminal.saida", { fluxo: "outro", dados: b64(0x5a) });
    f.avisar("terminal.saida", { fluxo: "f1", dados: b64(0x42) }, "pc2");
    responder({ fluxo: "f1", cols: 100, rows: 30 });
    await esperar();
    expect(ev.aberto).toHaveBeenCalledWith(100, 30);
    expect(ev.saida.mock.calls.map((c) => [...c[0]])).toEqual([[0x41]]);
    f.avisar("terminal.saida", { fluxo: "f1", dados: b64(0x43) });
    expect(ev.saida.mock.calls.map((c) => [...c[0]])).toEqual([[0x41], [0x43]]);
    expect(ev.aberto.mock.invocationCallOrder[0]).toBeLessThan(ev.saida.mock.invocationCallOrder[0]);
  });

  it("digitar_manda_cada_evento_num_pedido", async () => {
    const f = conexaoFalsa();
    f.pedir.mockImplementation(async (_c, m) => (m === "terminal.abrir" ? { fluxo: "f1", cols: 80, rows: 24 } : {}));
    const s = abrirSessao(f.con, "pc1", "t1", eventos());
    await esperar();
    s.digitar("\x1b");
    s.digitar("a");
    s.digitar(new Uint8Array([0x03]));
    expect(metodos(f.pedir).filter((c) => c[0] === "terminal.digitar")).toEqual([
      ["terminal.digitar", { fluxo: "f1", dados: b64(0x1b) }],
      ["terminal.digitar", { fluxo: "f1", dados: b64(0x61) }],
      ["terminal.digitar", { fluxo: "f1", dados: b64(0x03) }],
    ]);
  });

  it("reconectar_reabre_com_fluxo_novo", async () => {
    const f = conexaoFalsa();
    let n = 0;
    f.pedir.mockImplementation(async (_c, m) => (m === "terminal.abrir" ? { fluxo: `f${++n}`, cols: 80, rows: 24 } : {}));
    const ev = eventos();
    const s = abrirSessao(f.con, "pc1", "t1", ev);
    await esperar();
    f.cair();
    s.digitar("x"); // sem fluxo vivo: não manda
    f.reconectar();
    await esperar();
    expect(ev.aberto).toHaveBeenCalledTimes(2);
    expect(metodos(f.pedir)).toEqual([
      ["terminal.abrir", { terminal: "t1" }],
      ["terminal.fechar", { fluxo: "f1" }],
      ["terminal.abrir", { terminal: "t1" }],
    ]);
    f.avisar("terminal.saida", { fluxo: "f1", dados: b64(0x31) });
    f.avisar("terminal.saida", { fluxo: "f2", dados: b64(0x32) });
    expect(ev.saida.mock.calls.map((c) => [...c[0]])).toEqual([[0x32]]);

    f.avisar("ponte.online", undefined, "pc2");
    f.avisar("ponte.online", undefined);
    await esperar();
    expect(ev.aberto).toHaveBeenCalledTimes(3);
  });

  it("fechar_solta_o_fluxo_e_os_ouvintes", async () => {
    const f = conexaoFalsa();
    let responder!: (v: unknown) => void;
    f.pedir.mockImplementation((_c, m) => (m === "terminal.abrir" ? new Promise((r) => (responder = r)) : Promise.resolve({})));
    const ev = eventos();
    const s = abrirSessao(f.con, "pc1", "t1", ev);
    s.fechar();
    expect(f.total()).toBe(0);
    responder({ fluxo: "f1", cols: 80, rows: 24 });
    await esperar();
    // A resposta chegou depois de sair: o fluxo é fechado e nada é pintado.
    expect(f.pedir).toHaveBeenLastCalledWith("pc1", "terminal.fechar", { fluxo: "f1" });
    expect(ev.aberto).not.toHaveBeenCalled();
  });

  it("fim_nao_reabre_e_erro_avisa", async () => {
    const f = conexaoFalsa();
    f.pedir.mockImplementation(async (_c, m) => (m === "terminal.abrir" ? { fluxo: "f1", cols: 80, rows: 24 } : {}));
    const ev = eventos();
    abrirSessao(f.con, "pc1", "t1", ev);
    await esperar();
    f.avisar("terminal.tamanho", { fluxo: "f1", cols: 120, rows: 40 });
    expect(ev.tamanho).toHaveBeenCalledWith(120, 40);
    f.avisar("terminal.fim", { fluxo: "f1" });
    expect(ev.fim).toHaveBeenCalledTimes(1);
    f.reconectar();
    await esperar();
    expect(ev.aberto).toHaveBeenCalledTimes(1);

    const g = conexaoFalsa();
    g.pedir.mockRejectedValue(new Error("Terminal não existe"));
    const ev2 = eventos();
    abrirSessao(g.con, "pc1", "t9", ev2);
    await esperar();
    expect(ev2.erro).toHaveBeenCalledWith("Terminal não existe");
  });
});
