// Cliente JSON-RPC do socket do herdr-core (`hc schema` tem a API inteira).
//
// Depois do `hello {framed: true}` (respondido ainda em linha), cada mensagem é um
// quadro: canal u32 LE | tipo u8 | tamanho u32 LE | dados. O canal 0 leva o JSON-RPC;
// `terminal.attach` e `events.subscribe` devolvem o canal do seu fluxo. Descoberto
// observando o próprio `hc attach` (ver o relatório da Tarefa 3).
import { EventEmitter } from "node:events";
import net from "node:net";
import { userInfo } from "node:os";

export const QUADRO = { DADOS: 0, CREDITO: 1, FECHAR: 2, TAMANHO: 3 } as const;

export class ErroCore extends Error {
  tipo: string | undefined;
  constructor(mensagem: string, tipo?: string) {
    super(mensagem);
    this.tipo = tipo;
  }
}

// Mesma ordem do `hc`: HC_SOCKET, HC_TERMINAL_SOCKET (dentro de um terminal), padrão da plataforma.
export function caminhoSocket(env: Record<string, string | undefined> = process.env, plataforma = process.platform): string {
  if (env.HC_SOCKET) return env.HC_SOCKET;
  if (env.HC_TERMINAL_SOCKET) return env.HC_TERMINAL_SOCKET;
  if (plataforma === "win32") return `\\\\.\\pipe\\herdr-core-${userInfo().username}-default.sock`;
  const runtime = env.XDG_RUNTIME_DIR ?? `/run/user/${userInfo().uid}`;
  return `${runtime}/herdr-core/default.sock`;
}

type Ouvinte = (tipo: number, dados: Buffer) => void;

// Uma conexão framed com o core. Emite "fechada" quando o socket cai.
export class ConexaoCore extends EventEmitter {
  private socket: net.Socket;
  private buffer = Buffer.alloc(0);
  private proximoId = 1;
  private pendentes = new Map<number, { ok: (v: unknown) => void; falha: (e: Error) => void }>();
  private ouvintes = new Map<number, Ouvinte>();
  // Quadros de um canal que ainda não tem ouvinte (a primeira pintura do attach chega antes da resposta).
  private guardados = new Map<number, { tipo: number; dados: Buffer }[]>();
  fechada = false;
  private soltaQuandoOciosa = false;

  private constructor(socket: net.Socket) {
    super();
    this.socket = socket;
  }

  static abrir(caminho = caminhoSocket()): Promise<ConexaoCore> {
    return new Promise((ok, falha) => {
      const socket = net.connect(caminho);
      const con = new ConexaoCore(socket);
      let emLinha = true;
      socket.on("data", (d) => {
        con.buffer = Buffer.concat([con.buffer, d]);
        if (emLinha) {
          const fim = con.buffer.indexOf(10);
          if (fim < 0) return;
          let resposta: any;
          try {
            resposta = JSON.parse(con.buffer.subarray(0, fim).toString("utf8"));
          } catch {
            resposta = { error: { message: "resposta ilegível" } };
          }
          con.buffer = con.buffer.subarray(fim + 1);
          emLinha = false;
          if (resposta.error || !resposta.result?.framed) {
            socket.destroy();
            return falha(new ErroCore(`hello recusado: ${resposta.error?.message ?? "sem framed"}`, resposta.error?.data?.kind));
          }
          ok(con);
        }
        con.lerQuadros();
      });
      socket.on("error", (e) => {
        if (emLinha) falha(new ErroCore(`herdr-core inacessível em ${caminho}: ${e.message}`, "unavailable"));
      });
      socket.on("close", () => {
        if (emLinha) falha(new ErroCore(`herdr-core fechou a conexão em ${caminho}`, "unavailable"));
        con.encerrar();
      });
      socket.on("connect", () => {
        socket.write(JSON.stringify({ jsonrpc: "2.0", id: 0, method: "hello", params: { framed: true } }) + "\n");
      });
    });
  }

  private lerQuadros() {
    while (this.buffer.length >= 9) {
      const canal = this.buffer.readUInt32LE(0);
      const tipo = this.buffer[4];
      const tamanho = this.buffer.readUInt32LE(5);
      if (this.buffer.length < 9 + tamanho) return;
      const dados = Buffer.from(this.buffer.subarray(9, 9 + tamanho));
      this.buffer = this.buffer.subarray(9 + tamanho);
      if (canal === 0) this.receberRpc(dados);
      else this.entregar(canal, tipo, dados);
    }
  }

  private receberRpc(dados: Buffer) {
    let msg: any;
    try {
      msg = JSON.parse(dados.toString("utf8"));
    } catch {
      return;
    }
    const p = this.pendentes.get(msg.id);
    if (!p) return;
    this.pendentes.delete(msg.id);
    if (this.soltaQuandoOciosa && this.pendentes.size === 0) this.socket.unref();
    if (msg.error) p.falha(new ErroCore(msg.error.message ?? "erro do herdr-core", msg.error.data?.kind));
    else p.ok(msg.result);
  }

  private entregar(canal: number, tipo: number, dados: Buffer) {
    const ouvinte = this.ouvintes.get(canal);
    if (!ouvinte) {
      const lista = this.guardados.get(canal) ?? [];
      lista.push({ tipo, dados });
      this.guardados.set(canal, lista);
      return;
    }
    // Crédito devolvido ao entregar: o core para de mandar se não o recebe.
    if (tipo === QUADRO.DADOS && dados.length > 0) {
      const credito = Buffer.alloc(4);
      credito.writeUInt32LE(dados.length);
      this.quadro(canal, QUADRO.CREDITO, credito);
    }
    ouvinte(tipo, dados);
  }

  // JSON-RPC no canal 0. Rejeita com ErroCore (com `tipo` = data.kind do core).
  chamar(metodo: string, params: object = {}): Promise<any> {
    if (this.fechada) return Promise.reject(new ErroCore("conexão com o herdr-core fechada", "unavailable"));
    const id = this.proximoId++;
    this.socket.ref();
    return new Promise((ok, falha) => {
      this.pendentes.set(id, { ok, falha });
      this.quadro(0, QUADRO.DADOS, Buffer.from(JSON.stringify({ jsonrpc: "2.0", id, method: metodo, params }), "utf8"));
    });
  }

  quadro(canal: number, tipo: number, dados: Uint8Array = new Uint8Array()) {
    if (this.fechada) return;
    const cabecalho = Buffer.alloc(9);
    cabecalho.writeUInt32LE(canal, 0);
    cabecalho[4] = tipo;
    cabecalho.writeUInt32LE(dados.length, 5);
    this.socket.write(Buffer.concat([cabecalho, dados]));
  }

  // Passa a receber os quadros de um canal (os já chegados são entregues na hora).
  ouvir(canal: number, ouvinte: Ouvinte) {
    this.ouvintes.set(canal, ouvinte);
    const guardados = this.guardados.get(canal) ?? [];
    this.guardados.delete(canal);
    for (const q of guardados) this.entregar(canal, q.tipo, q.dados);
  }

  // Sem chamadas pendentes, a conexão não segura o processo aberto.
  soltarQuandoOciosa() {
    this.soltaQuandoOciosa = true;
    if (this.pendentes.size === 0) this.socket.unref();
  }

  fechar() {
    this.socket.destroy();
    this.encerrar();
  }

  private encerrar() {
    if (this.fechada) return;
    this.fechada = true;
    for (const p of this.pendentes.values()) p.falha(new ErroCore("conexão com o herdr-core fechada", "unavailable"));
    this.pendentes.clear();
    this.emit("fechada");
  }
}

// Conexão compartilhada para chamadas avulsas (terminal.get, machine.exec, file.read...).
let compartilhada: Promise<ConexaoCore> | null = null;

export async function chamar(metodo: string, params: object = {}): Promise<any> {
  if (!compartilhada) {
    const abrindo = ConexaoCore.abrir();
    compartilhada = abrindo;
    abrindo.then(
      (c) => {
        c.on("fechada", () => compartilhada === abrindo && (compartilhada = null));
        c.soltarQuandoOciosa();
      },
      () => compartilhada === abrindo && (compartilhada = null),
    );
  }
  return (await compartilhada).chamar(metodo, params);
}
