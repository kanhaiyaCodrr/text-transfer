/**
 * Apply Drizzle SQL migrations to MySQL.
 * Usage: npm run db:migrate
 */
import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import mysql from 'mysql2/promise';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// backend/src/db -> repo root is three levels up
config({ path: path.resolve(here, '../../../.env') });

async function main() {
  const url = process.env.MYSQL_DATABASE_URL;
  if (!url) {
    console.error('MYSQL_DATABASE_URL is not set. Copy .env.example to .env first.');
    process.exit(1);
  }
  const pool = mysql.createPool({ uri: url });
  const db = drizzle(pool);

  console.log('Running migrations…');
  await migrate(db, { migrationsFolder: path.resolve(here, '../../drizzle') });
  console.log('Migrations applied.');
  await pool.end();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
