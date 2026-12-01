import type { Pool } from 'pg';

/** PostgreSQL extensions are database-wide, even when test tables use unique schemas. */
export async function lockIntegrationDatabase(pool: Pool): Promise<() => Promise<void>> {
  const client = await pool.connect();
  try {
    // Hold through schema cleanup: dropping a test-owned extension must not affect another suite.
    await client.query('SELECT pg_advisory_lock(630924, 1)');
  } catch (error) {
    client.release();
    throw error;
  }
  return async () => {
    try {
      await client.query('SELECT pg_advisory_unlock(630924, 1)');
    } finally {
      client.release();
    }
  };
}
