// America/Sao_Paulo, sem horário de verão: o offset é fixo.
const OFFSET = '-03:00';
const OFFSET_MS = 3 * 60 * 60 * 1000;
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** Lê o valor de um `datetime-local`. Devolve `null` se a data não existe no calendário. */
export function parseLocalDateTime(text: string): Date | null {
  const match = LOCAL.exec(text);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '00'] = match;
  const wall = `${year}-${month}-${day}T${hour}:${minute}:${second}`;
  const date = new Date(`${wall}${OFFSET}`);
  // O `Date` empurra 30 de fevereiro para março: só vale o que volta igual.
  if (Number.isNaN(date.getTime()) || wallClock(date) !== wall) return null;
  return date;
}

/** Relógio de parede em São Paulo: `AAAA-MM-DDTHH:MM:SS`. */
function wallClock(date: Date): string {
  return new Date(date.getTime() - OFFSET_MS).toISOString().slice(0, 19);
}

/** Data para a tela: `05/12/2026 21:00`. */
export function formatDateTime(date: Date): string {
  const [day = '', time = ''] = wallClock(date).split('T');
  return `${day.split('-').reverse().join('/')} ${time.slice(0, 5)}`;
}

/** Valor de um `<input type="datetime-local">`. */
export function toInputDateTime(date: Date): string {
  return wallClock(date).slice(0, 16);
}

/** `2026-12-05T21:00:00-03:00`. */
export function toIsoLocal(date: Date): string {
  return `${wallClock(date)}${OFFSET}`;
}
