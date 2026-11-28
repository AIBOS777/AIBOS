// OPTIONAL: loads a few SAMPLE tasks and approval requests so the Command Centre screens can be
// looked at with something on them. Never run by default and never by the migrations.
//
//   AIBOS_SAMPLE_CONFIRM=yes DATABASE_URL=mysql://USER:PASS@127.0.0.1:3306/aibos_demo pnpm seed:sample
//
// It refuses to run unless AIBOS_SAMPLE_CONFIRM=yes, NODE_ENV is not production, and the
// database name contains "demo", "sample" or "test". Every row is labelled SAMPLE.
// To get rid of the sample data, drop the demo database.

import { loadConfig } from '@aibos/config';
import { createPool } from '@aibos/database';
import { SampleSeedRefusedError, assertDemoDatabase, seedSampleData } from '../sample.js';

async function main(): Promise<void> {
  const config = loadConfig();
  assertDemoDatabase(config.DATABASE_URL, process.env);
  const pool = createPool(config.DATABASE_URL, { connectionLimit: 2 });
  try {
    const r = await seedSampleData(pool);
    console.log(`Loaded SAMPLE data: ${r.tasks} tasks and ${r.approvals} approval requests (all labelled SAMPLE).`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof SampleSeedRefusedError ? err.message : 'Sample data was not loaded (unexpected error).');
  if (!(err instanceof SampleSeedRefusedError)) console.error(err);
  process.exit(1);
});
