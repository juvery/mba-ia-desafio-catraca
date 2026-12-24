import { randomBytes } from 'node:crypto';

/** Identificador aleatório, seguro para URL. O prefixo vem com o separador: `newId('usr_')`. */
export function newId(prefix: string): string {
  return `${prefix}${randomBytes(12).toString('base64url')}`;
}
