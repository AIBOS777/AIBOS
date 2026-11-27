// @aibos/database
// One place that opens the database connection pool. Every query in AI-BOS uses
// parameterised SQL ("?" placeholders), never string-glued user input.

import mysql from 'mysql2/promise';
import type { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';

export type { Pool, PoolConnection, RowDataPacket, ResultSetHeader };
export { runMigrations, listMigrationFiles, defaultMigrationsDir } from './migrate.js';
export type { MigrationResult } from './migrate.js';

/** Anything we can run a query on: the pool or a single connection inside a transaction. */
export type Queryable = Pool | PoolConnection;

/** Create the connection pool. All timestamps are stored and read as UTC. */
export function createPool(databaseUrl: string, options: { connectionLimit?: number } = {}): Pool {
  const pool = mysql.createPool({
    uri: databaseUrl,
    connectionLimit: options.connectionLimit ?? 10,
    timezone: 'Z',
    dateStrings: false,
    supportBigNumbers: true,
    bigNumberStrings: false,
    multipleStatements: false,
    charset: 'utf8mb4',
  });
  // Spec rule (001_initial_schema.sql header): every connection runs in UTC.
  pool.on('connection', (conn) => {
    conn.query("SET time_zone = '+00:00'");
  });
  return pool;
}

/** Run a SELECT and get typed rows back. */
export async function queryRows<T>(db: Queryable, sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await db.query<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

/** Run an INSERT/UPDATE/DELETE and get the result header (insertId, affectedRows). */
export async function execute(db: Queryable, sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [result] = await db.query<ResultSetHeader>(sql, params);
  return result;
}

/** Run work inside a transaction on one connection. Rolls back if anything throws. */
export async function withTransaction<T>(pool: Pool, work: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => undefined);
    throw err;
  } finally {
    conn.release();
  }
}
