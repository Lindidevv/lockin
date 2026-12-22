import type { DrizzleD1Database } from 'drizzle-orm/d1';
import type * as schema from '../db/schema';
import type { SafeUser } from '../shared/types';

export interface Env {
  DB: D1Database;
  MEDIA_BUCKET?: R2Bucket;
  ASSETS?: Fetcher;
  APP_NAME?: string;
  APP_URL?: string;
  GOOGLE_API_KEY?: string;
  AUTH_SECRET?: string;
  BYOK_MASTER_KEY?: string;
  ADMIN_EMAILS?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** For the daily reminder. `node scripts/setup-reminders.mjs` makes all three. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  CRON_SECRET?: string;
}

export type AppDatabase = DrizzleD1Database<typeof schema>;

export interface AppVariables {
  db: AppDatabase;
  user: SafeUser | null;
  rawUser: typeof schema.users.$inferSelect | null;
}
