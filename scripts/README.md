# scripts/

Helper commands are run through `pnpm` from the repo root (see the root `package.json`):

| Command | What it does |
|---|---|
| `pnpm db:migrate` | Applies `database/*.sql` files that have not been applied yet (tracked in `schema_migrations`). Code: `packages/database/src/cli/migrate.ts`. |
| `pnpm create-founder` | Creates the single founder account and prints the authenticator setup key. Refuses to run twice. Code: `apps/api/src/cli/create-founder.ts`. |
