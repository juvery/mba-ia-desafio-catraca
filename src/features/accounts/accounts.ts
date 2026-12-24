import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Db } from '../../db.ts';
import { newId } from '../../shared/ids.ts';

export type Role = 'participant' | 'organizer';
export type SessionUser = { id: string; name: string; email: string; role: Role };
export type Signup = { name: string; email: string; password: string };

export const INVALID_CREDENTIALS = 'E-mail ou senha inválidos.';
export const EMAIL_TAKEN = 'Este e-mail já está cadastrado.';

const EMAIL_FORMAT = /^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u;
const KEY_LENGTH = 32;
const derive = promisify<string, Buffer, number, Buffer>(scrypt);

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Recebe o e-mail já normalizado. */
export function isValidEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_FORMAT.test(email);
}

/** Devolve os dados já limpos e as mensagens do que está errado. */
export function validateSignup(input: Signup): { values: Signup; errors: string[] } {
  const values = {
    name: input.name.trim(),
    email: normalizeEmail(input.email),
    password: input.password,
  };
  const errors: string[] = [];
  if (!values.name || values.name.length > 120) {
    errors.push('Informe um nome com até 120 caracteres.');
  }
  if (!isValidEmail(values.email)) {
    errors.push('Informe um e-mail válido.');
  }
  if (values.password.length < 6 || values.password.length > 200) {
    errors.push('A senha precisa ter de 6 a 200 caracteres.');
  }
  return { values, errors };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, KEY_LENGTH);
  return `${salt.toString('base64')}:${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt = '', key = ''] = stored.split(':');
  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), KEY_LENGTH);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Cria a conta sempre como participante. Devolve `null` se o e-mail já existe. */
export async function createParticipant(db: Db, signup: Signup): Promise<SessionUser | null> {
  const { rows } = await db.query<SessionUser>(
    `INSERT INTO users (id, name, email, password_hash, role)
     VALUES ($1, $2, $3, $4, 'participant')
     ON CONFLICT (email) DO NOTHING
     RETURNING id, name, email, role`,
    [newId('usr_'), signup.name, signup.email, await hashPassword(signup.password)],
  );
  return rows[0] ?? null;
}

// Conferida quando a conta não existe, para a resposta custar o mesmo nos dois casos.
const dummyHash = hashPassword(randomBytes(16).toString('hex'));

export async function authenticate(
  db: Db,
  email: string,
  password: string,
): Promise<SessionUser | null> {
  const { rows } = await db.query<SessionUser & { passwordHash: string }>(
    `SELECT id, name, email, role, password_hash AS "passwordHash" FROM users WHERE email = $1`,
    [normalizeEmail(email)],
  );
  const found = rows[0];
  const matches = await verifyPassword(password, found?.passwordHash ?? (await dummyHash));
  if (!found || !matches) return null;
  const { passwordHash: _, ...user } = found;
  return user;
}
