// Bytes de terminal viajam em base64. A saída vira Uint8Array e vai crua para o xterm, que
// decodifica o UTF-8 sozinho: um caractere partido entre duas mensagens chega inteiro.

export function base64ParaBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function bytesParaBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** O texto do `onData` do xterm em UTF-8; o `onBinary` (relatórios de mouse antigos) já é um byte por caractere. */
export const textoParaBytes = (texto: string) => new TextEncoder().encode(texto);
export const binarioParaBytes = (binario: string) => Uint8Array.from(binario, (c) => c.charCodeAt(0) & 0xff);
