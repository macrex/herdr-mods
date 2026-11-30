// Tipos mínimos do protocolo (a ponte não importa remoto/protocolo.ts).
export type Pedido = { tipo: "pedido"; id: string; metodo: string; params?: any; liberacao?: string };
export type Resposta = { tipo: "resposta"; id: string; ok: boolean; resultado?: unknown; erro?: string };

// O segundo argumento traz o hash da liberação que fez o pedido (para prender a ela o que o pedido abrir).
type Metodo = (params: any, contexto: { liberacao: string }) => Promise<unknown>;

// Sem guarda, nada passa: a contrasenha é obrigatória para qualquer acesso remoto.
type GuardaDoDespacho = {
  desbloquear(senha: unknown): Promise<unknown>;
  conferir(liberacao: unknown): string;
  bloquear(liberacao: unknown): void;
};
let guarda: GuardaDoDespacho | null = null;
export function definirGuarda(g: GuardaDoDespacho | null): void {
  guarda = g;
}

const metodos = new Map<string, Metodo>();
let enviador: ((msg: unknown) => void) | null = null;

export function registrar(metodo: string, fn: Metodo): void {
  metodos.set(metodo, fn);
}

export function avisar(evento: string, dados: unknown): void {
  enviador?.({ tipo: "aviso", evento, dados });
}

const aoCair: (() => void)[] = [];

// Chamado quando a conexão com o servidor cai (o que estava aberto para a página não serve mais).
export function aoDesconectar(fn: () => void): void {
  aoCair.push(fn);
}

const aoLigar: (() => void)[] = [];

// Chamado quando a conexão com o servidor (re)abre: o que foi avisado no vazio precisa ser reenviado.
export function aoConectar(fn: () => void): void {
  aoLigar.push(fn);
}

// Usado pela conexão: define para onde vão os avisos (null = sem servidor).
export function definirEnviador(fn: ((msg: unknown) => void) | null): void {
  const caiu = enviador !== null && fn === null;
  enviador = fn;
  if (caiu) for (const f of aoCair) f();
  if (fn) for (const f of aoLigar) f();
}

export async function responder(pedido: Pedido): Promise<Resposta> {
  try {
    if (!guarda) throw new Error("bloqueado");
    const params = pedido.params ?? {};
    // Só o desbloquear passa sem liberação; todo o resto a exige e renova.
    if (pedido.metodo === "desbloquear") return { tipo: "resposta", id: pedido.id, ok: true, resultado: await guarda.desbloquear(params.senha) };
    // terminal.fechar passa sem liberação: o servidor o manda sozinho quando o navegador sai, e fechar
    // um fluxo só tira acesso.
    let liberacao = "";
    if (pedido.metodo !== "terminal.fechar") liberacao = guarda.conferir(pedido.liberacao);
    if (pedido.metodo === "bloquear") {
      guarda.bloquear(pedido.liberacao);
      return { tipo: "resposta", id: pedido.id, ok: true, resultado: null };
    }
    const fn = metodos.get(pedido.metodo);
    if (!fn) return { tipo: "resposta", id: pedido.id, ok: false, erro: `Método desconhecido: ${pedido.metodo}` };
    return { tipo: "resposta", id: pedido.id, ok: true, resultado: await fn(params, { liberacao }) };
  } catch (e) {
    return { tipo: "resposta", id: pedido.id, ok: false, erro: e instanceof Error ? e.message : String(e) };
  }
}
