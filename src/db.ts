import pg from 'pg';

/** Pool para operações avulsas ou cliente dentro de uma transação. */
export type Db = pg.Pool | pg.PoolClient;
export type Pool = pg.Pool;
export type Tx = pg.PoolClient;

export function createPool(databaseUrl: string, max = 20): Pool {
  const pool = new pg.Pool({ connectionString: databaseUrl, max });
  // Sem este ouvinte, a queda de uma conexão ociosa derruba o processo inteiro.
  pool.on('error', (error) => console.error('Conexão ociosa com o banco caiu:', error.message));
  return pool;
}

export async function withTransaction<T>(pool: Pool, work: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const result = await work(tx);
    await tx.query('COMMIT');
    return result;
  } catch (error) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    tx.release();
  }
}
