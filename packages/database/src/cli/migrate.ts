// Usage (from the repo root):  pnpm db:migrate
// Applies any database/*.sql files that have not been applied yet to DATABASE_URL.

import { loadEnvFiles } from '@aibos/config';
import { runMigrations } from '../migrate.js';

async function main(): Promise<void> {
  loadEnvFiles();
  const url = process.env.DATABASE_URL;
  if (!url || !url.startsWith('mysql://')) {
    console.error('DATABASE_URL is missing. Copy .env.example to .env.local and fill it in.');
    process.exit(1);
  }
  const safeTarget = url.replace(/\/\/([^:@/]+):[^@]*@/, '//$1:****@');
  console.log(`Migrating ${safeTarget}`);
  const result = await runMigrations(url, { log: (m) => console.log(`  ${m}`) });
  console.log(`Done. Applied ${result.applied.length}, already up to date ${result.skipped.length}.`);
}

main().catch((err) => {
  console.error(`Migration failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
