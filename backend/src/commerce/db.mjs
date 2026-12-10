import pg from "pg";

// Money is stored as BIGINT kobo and coordinates as NUMERIC. Totals stay far below 2^53, so plain numbers are
// exact. COUNT(*) also returns BIGINT and becomes a number.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number(value));

let savepoints = 0;

/**
 * Runs `work` in one transaction. With a Pool, a client is checked out for BEGIN/COMMIT. With a single
 * client (integration tests run inside an outer transaction), a savepoint gives the same all-or-nothing result.
 */
export async function withTransaction(db, work) {
  if (db instanceof pg.Pool) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  savepoints += 1;
  const name = `rt_sp_${savepoints}`;
  await db.query(`SAVEPOINT ${name}`);
  try {
    const result = await work(db);
    await db.query(`RELEASE SAVEPOINT ${name}`);
    return result;
  } catch (error) {
    await db.query(`ROLLBACK TO SAVEPOINT ${name}`).catch(() => {});
    throw error;
  }
}
