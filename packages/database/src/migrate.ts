// Tiny migration runner.
// - Migration files are the plain .sql files in the repo's database/ folder
//   (001_initial_schema.sql, 002_seed_portfolio.sql, 003_..., run in name order).
// - Each applied file is recorded in the schema_migrations table with its SHA-256,
//   so it is never applied twice, and an edited (already applied) file is reported.
// - MySQL/MariaDB commit table changes (DDL) immediately, so a file that fails halfway
//   can leave partial changes. On a fresh local database: drop it, fix the file, re-run.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';

/** <repo>/database (this file lives in <repo>/packages/database/{src|dist}/). */
export function defaultMigrationsDir(): string {
  return fileURLToPath(new URL('../../../database/', import.meta.url));
}

export function listMigrationFiles(dir: string = defaultMigrationsDir()): string[] {
  return readdirSync(dir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
}

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export async function runMigrations(
  databaseUrl: string,
  options: { dir?: string; log?: (msg: string) => void } = {},
): Promise<MigrationResult> {
  const dir = options.dir ?? defaultMigrationsDir();
  const log = options.log ?? (() => undefined);
  const conn = await mysql.createConnection({ uri: databaseUrl, multipleStatements: true, timezone: 'Z' });
  try {
    await conn.query("SET time_zone = '+00:00'");
    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename    VARCHAR(255) NOT NULL,
      sha256      CHAR(64)     NOT NULL,
      applied_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (filename)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    const [rows] = await conn.query<RowDataPacket[]>('SELECT filename, sha256 FROM schema_migrations');
    const done = new Map(rows.map((r) => [r.filename as string, r.sha256 as string]));
    const result: MigrationResult = { applied: [], skipped: [] };

    for (const file of listMigrationFiles(dir)) {
      const sql = readFileSync(join(dir, file), 'utf8');
      const hash = createHash('sha256').update(sql).digest('hex');
      const previous = done.get(file);
      if (previous) {
        if (previous !== hash) {
          throw new Error(
            `Migration ${file} was already applied but the file has changed since. ` +
              'Never edit an applied migration: add a new numbered file instead.',
          );
        }
        result.skipped.push(file);
        continue;
      }
      log(`Applying ${file} ...`);
      await conn.query(sql);
      await conn.query('INSERT INTO schema_migrations (filename, sha256) VALUES (?, ?)', [file, hash]);
      result.applied.push(file);
      log(`Applied ${file}`);
    }
    return result;
  } finally {
    await conn.end();
  }
}
