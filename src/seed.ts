import type { Pool } from './db.ts';
import { hashPassword } from './features/accounts/accounts.ts';

const ACCOUNTS = [
  {
    id: 'usr_seed_organizador_a',
    name: 'Organizador A',
    email: 'organizador.a@catraca.local',
    password: 'catraca-a',
    role: 'organizer',
  },
  {
    id: 'usr_seed_organizador_b',
    name: 'Organizador B',
    email: 'organizador.b@catraca.local',
    password: 'catraca-b',
    role: 'organizer',
  },
  {
    id: 'usr_seed_participante',
    name: 'Participante',
    email: 'participante@catraca.local',
    password: 'catraca-p',
    role: 'participant',
  },
];

async function seedAccounts(pool: Pool): Promise<void> {
  for (const account of ACCOUNTS) {
    await pool.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE
          SET name = excluded.name, password_hash = excluded.password_hash, role = excluded.role`,
      [account.id, account.name, account.email, await hashPassword(account.password), account.role],
    );
  }
}

/** Carga inicial, executada em toda subida. Cada passo precisa poder rodar de novo sem erro. */
export async function runSeed(pool: Pool): Promise<void> {
  await seedAccounts(pool);
}
