import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const ouvintes = new Map<string, Set<(a: any) => void>>();
const emitir = (evento: string, dados: unknown) =>
  [...(ouvintes.get(evento) ?? [])].forEach((f) => f({ tipo: "aviso", computador: "pc1", evento, dados }));
const pedir = vi.fn();
const conectar = new Set<() => void>();
vi.mock("../api/conexao", () => ({
  conexao: {
    pedir: (...a: unknown[]) => pedir(...a),
    ouvir: (ev: string, fn: (a: any) => void) => {
      ouvintes.set(ev, (ouvintes.get(ev) ?? new Set()).add(fn));
      return () => ouvintes.get(ev)?.delete(fn);
    },
    aoConectar: (fn: () => void) => {
      conectar.add(fn);
      return () => conectar.delete(fn);
    },
    aoDesconectar: () => () => {},
  },
}));
vi.mock("@xterm/xterm", async () => ({ Terminal: (await import("../terminal/xterm-falso")).TerminalFalso }));

import Terminal from "./Terminal.vue";
import { RIS, TerminalFalso } from "../terminal/xterm-falso";
import { bytesParaBase64 } from "../terminal/bytes";

const b64 = (...b: number[]) => bytesParaBase64(new Uint8Array(b));

async function montar() {
  pedir.mockImplementation(async (_c: string, metodo: string) =>
    metodo === "terminal.abrir" ? { fluxo: "f1", cols: 100, rows: 30 } : {},
  );
  const w = mount(Terminal, { props: { computador: "pc1", terminal: "fedora/t3" } });
  await flushPromises();
  const term = TerminalFalso.instancias.at(-1)!;
  return { w, term };
}

describe("Terminal", () => {
  beforeEach(() => {
    ouvintes.clear();
    conectar.clear();
    pedir.mockReset();
    TerminalFalso.instancias = [];
    delete (window as any).matchMedia;
  });

  it("saida_base64_vira_bytes_sem_quebrar_utf8", async () => {
    const { term } = await montar();
    expect([term.cols, term.rows]).toEqual([100, 30]);
    // "é" = C3 A9, partido entre duas mensagens.
    emitir("terminal.saida", { fluxo: "f1", dados: b64(0xc3) });
    emitir("terminal.saida", { fluxo: "f1", dados: b64(0xa9) });
    const saida = term.escritos.filter((d) => d !== RIS);
    expect(saida.every((d) => d instanceof Uint8Array)).toBe(true);
    const juntos = new Uint8Array(saida.flatMap((d) => [...(d as Uint8Array)]));
    expect([...juntos]).toEqual([0xc3, 0xa9]);
    expect(new TextDecoder().decode(juntos)).toBe("é");
  });

  it("fim_mostra_encerrado", async () => {
    const { w } = await montar();
    expect(w.text()).not.toContain("terminal encerrado");
    emitir("terminal.fim", { fluxo: "f1" });
    await flushPromises();
    expect(w.text()).toContain("terminal encerrado");
  });

  it("tamanho_do_pc_redimensiona_o_xterm", async () => {
    const { term } = await montar();
    emitir("terminal.tamanho", { fluxo: "f1", cols: 132, rows: 43 });
    expect([term.cols, term.rows]).toEqual([132, 43]);
  });

  it("digitar_e_sair_falam_com_o_fluxo", async () => {
    const { w, term } = await montar();
    term.digitar("\x1b");
    term.digitar("é");
    const digitados = pedir.mock.calls.filter((c) => c[1] === "terminal.digitar").map((c) => c[2]);
    expect(digitados).toEqual([
      { fluxo: "f1", dados: b64(0x1b) },
      { fluxo: "f1", dados: b64(0xc3, 0xa9) },
    ]);
    w.unmount();
    expect(pedir).toHaveBeenLastCalledWith("pc1", "terminal.fechar", { fluxo: "f1" });
    expect(term.descartado).toBe(true);
    expect([...ouvintes.values()].reduce((n, s) => n + s.size, 0)).toBe(0);
  });

  it("fileira_de_teclas_no_toque_manda_cada_tecla", async () => {
    (window as any).matchMedia = (q: string) => ({ matches: q.includes("coarse") });
    const { w } = await montar();
    await w.find('[data-tecla="shiftTab"]').trigger("click");
    await w.find('[data-tecla="ctrlC"]').trigger("click");
    const digitados = pedir.mock.calls.filter((c) => c[1] === "terminal.digitar").map((c) => c[2].dados);
    expect(digitados).toEqual([b64(0x1b, 0x5b, 0x5a), b64(0x03)]);
  });

  it("sem_toque_nao_mostra_a_fileira_e_zoom_muda_a_fonte", async () => {
    const { w, term } = await montar();
    expect(w.find("[data-tecla]").exists()).toBe(false);
    // A escala é a fonte do xterm (um CSS transform desencontraria mouse e seleção); cols/rows não mudam.
    expect(term.options.fontSize).toBe(14);
    await w.find("[data-zoom-mais]").trigger("click");
    expect(term.options.fontSize).toBe(17.5);
    expect(w.find(".zoom").text()).toBe("125%");
    await w.find("[data-zoom-menos]").trigger("click");
    await w.find("[data-zoom-menos]").trigger("click");
    expect(term.options.fontSize).toBe(11); // 14 / 1,25 = 11,2, arredondado para baixo em passos de 0,25
    expect([term.cols, term.rows]).toEqual([100, 30]);
    expect(pedir.mock.calls.some((c) => c[1] !== "terminal.abrir")).toBe(false);
  });

  it("consultas_do_programa_nao_viram_teclas_no_pc", async () => {
    const { term } = await montar();
    const consultas = [
      "[c", // DA1
      "[0c",
      "[>c", // DA2
      "[6n", // DSR/CPR
      "[?6n",
      "[?2004$p", // DECRQM
      "[4$p",
      "P$qm\\", // DECRQSS
      "]10;?", // cores
      "]11;?\\",
      "]12;?",
      "]4;1;?",
      "[?1004h", // relatório de foco (Neovim liga)
    ].join("");
    emitir("terminal.saida", { fluxo: "f1", dados: bytesParaBase64(new TextEncoder().encode(consultas)) });
    term.mudarFoco(false);
    term.mudarFoco(true);
    const digitados = () => pedir.mock.calls.filter((c) => c[1] === "terminal.digitar").map((c) => c[2].dados);
    expect(digitados()).toEqual([]);
    // O que o usuário digita continua indo.
    term.digitar("a");
    expect(digitados()).toEqual([b64(0x61)]);
  });

  it("reabrir_limpa_pela_fila_do_xterm", async () => {
    let n = 0;
    pedir.mockImplementation(async (_c: string, metodo: string) =>
      metodo === "terminal.abrir" ? { fluxo: `f${++n}`, cols: 100, rows: 30 } : {},
    );
    mount(Terminal, { props: { computador: "pc1", terminal: "fedora/t3" } });
    await flushPromises();
    const term = TerminalFalso.instancias.at(-1)!;
    emitir("terminal.saida", { fluxo: "f1", dados: b64(0x41) });
    conectar.forEach((f) => f());
    await flushPromises();
    emitir("terminal.saida", { fluxo: "f2", dados: b64(0x42) });
    // O reset vai como RIS pela mesma fila do write: bytes antigos ainda na fila não pintam depois dele.
    expect(term.escritos.map((d) => (d === RIS ? "RIS" : String.fromCharCode(...(d as Uint8Array))))).toEqual(["RIS", "A", "RIS", "B"]);
  });
});
