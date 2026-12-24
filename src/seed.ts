import type { Pool } from './db.ts';

/** Carga inicial, executada em toda subida. Cada passo precisa poder rodar de novo sem erro. */
export async function runSeed(_pool: Pool): Promise<void> {}
