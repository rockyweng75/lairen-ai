import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import * as path from 'path';
import { databaseUrl } from './db.module';

export async function runMigrations(url = databaseUrl()) {
  const pool = new Pool({ connectionString: url });
  try {
    await migrate(drizzle(pool), { migrationsFolder: path.join(__dirname, '..', '..', 'drizzle') });
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  runMigrations().then(
    () => console.log('migrations applied'),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
