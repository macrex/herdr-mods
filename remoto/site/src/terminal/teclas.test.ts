import { describe, expect, it } from "vitest";
import { bytesDaTecla, FILEIRA } from "./teclas";

const bytes = (...b: number[]) => new Uint8Array(b);

describe("teclas", () => {
  it("shift_tab_gera_ESC[Z", () => {
    expect(bytesDaTecla("shiftTab")).toEqual(bytes(0x1b, 0x5b, 0x5a));
  });

  it("ctrl_c_gera_0x03", () => {
    expect(bytesDaTecla("ctrlC")).toEqual(bytes(0x03));
  });

  it("seta_cima_gera_ESC[A", () => {
    expect(bytesDaTecla("cima")).toEqual(bytes(0x1b, 0x5b, 0x41));
    // Com o modo de cursor de aplicação ligado no terminal, a seta vira ESC O A, como o xterm faz.
    expect(bytesDaTecla("cima", true)).toEqual(bytes(0x1b, 0x4f, 0x41));
  });

  it("fileira_tem_as_teclas_pedidas", () => {
    expect(FILEIRA.map((t) => t.tecla)).toEqual(["esc", "tab", "shiftTab", "cima", "baixo", "esquerda", "direita", "ctrlC", "enter"]);
    expect(bytesDaTecla("esc")).toEqual(bytes(0x1b));
    expect(bytesDaTecla("tab")).toEqual(bytes(0x09));
    expect(bytesDaTecla("enter")).toEqual(bytes(0x0d));
    expect(bytesDaTecla("baixo")).toEqual(bytes(0x1b, 0x5b, 0x42));
    expect(bytesDaTecla("direita")).toEqual(bytes(0x1b, 0x5b, 0x43));
    expect(bytesDaTecla("esquerda")).toEqual(bytes(0x1b, 0x5b, 0x44));
  });
});
