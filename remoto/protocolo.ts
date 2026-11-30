// Tipos do protocolo entre página, servidor e ponte. Só tipos: a página (Vue) também importa este arquivo.

export type Pedido = {
  tipo: "pedido";
  id: string;
  computador: string;
  metodo: string;
  params?: unknown;
  liberacao?: string; // dada pela ponte no desbloquear; a ponte recusa com "bloqueado" sem ela
};

/** Primeira mensagem do navegador no /api/herdr/navegador; o servidor responde Autenticado ou fecha (4401). */
export type Autenticar = { tipo: "autenticar"; token: string };
export type Autenticado = { tipo: "autenticado" };

export type Resposta = {
  tipo: "resposta";
  id: string;
  ok: boolean;
  resultado?: unknown;
  erro?: string;
};

export type EventoAviso =
  | "estado.mudou"
  | "terminal.saida"
  | "terminal.tamanho"
  | "terminal.fim"
  | "ponte.online"
  | "ponte.offline";

export type Aviso = {
  tipo: "aviso";
  computador: string;
  evento: EventoAviso;
  dados?: unknown;
};

export type Mensagem = Pedido | Resposta | Aviso | Autenticado;

export type Computador = {
  id: string;
  nome: string;
  online: boolean;
  appAberto: boolean;
  vistoEm: number | null;
};

export type CodigoPareamento = { codigo: string; expiraEm: number };
export type ResultadoPareamento = { computadorId: string; token: string };
