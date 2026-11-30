// O xterm da página não responde às consultas do programa: quem responde é o emulador do
// herdr-app no PC. Sem isto, cada resposta sairia pelo onData como se o usuário a digitasse
// (resposta duplicada no PC, repetida a cada reabertura do fluxo).
import type { IDisposable, IParser } from "@xterm/xterm";

type Parser = Pick<IParser, "registerCsiHandler" | "registerDcsHandler" | "registerOscHandler">;

const engolir = () => true;
// OSC 4/10/11/12 com "?" é consulta; com uma cor é definição, que o xterm daqui continua aplicando.
const soConsulta = (dados: string) => dados.split(";").includes("?");

/** Registra manipuladores que engolem as consultas; devolve os disposables. */
export function calarConsultas(parser: Parser): IDisposable[] {
  return [
    parser.registerCsiHandler({ final: "c" }, engolir), // DA1
    parser.registerCsiHandler({ prefix: ">", final: "c" }, engolir), // DA2
    parser.registerCsiHandler({ final: "n" }, engolir), // DSR, CPR
    parser.registerCsiHandler({ prefix: "?", final: "n" }, engolir), // DECXCPR e afins
    parser.registerCsiHandler({ intermediates: "$", final: "p" }, engolir), // DECRQM (ANSI)
    parser.registerCsiHandler({ prefix: "?", intermediates: "$", final: "p" }, engolir), // DECRQM (DEC)
    parser.registerDcsHandler({ intermediates: "$", final: "q" }, engolir), // DECRQSS
    ...[4, 10, 11, 12].map((osc) => parser.registerOscHandler(osc, soConsulta)),
  ];
}

/** Relatório de foco (`?1004h`): o foco da aba do navegador não é o foco do terminal no PC. */
export const ehRelatorioDeFoco = (dados: string) => dados === "\x1b[I" || dados === "\x1b[O";
