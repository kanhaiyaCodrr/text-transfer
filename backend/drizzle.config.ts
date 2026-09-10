import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'mysql',
  dbCredentials: {
    url:
      process.env.MYSQL_DATABASE_URL ??
      'mysql://ttuser:ttpass_dev_2026@127.0.0.1:3306/text_transfer',
  },
});
