import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pgClient?: ReturnType<typeof postgres> };

function connectionString() {
  const url = process.env.DATABASE_URL;
  if (url) return url;
  // `next build` imports route modules without a database; postgres-js only connects on first query.
  if (process.env.NEXT_PHASE === "phase-production-build") return "postgres://build@localhost/build";
  throw new Error("DATABASE_URL is not set");
}

const poolMax = Number(process.env.PG_MAX ?? 10);
const client = globalForDb.pgClient ?? postgres(connectionString(), { max: Number.isFinite(poolMax) && poolMax > 0 ? poolMax : 10, onnotice: () => {} });
if (process.env.NODE_ENV !== "production") globalForDb.pgClient = client;

export const db = drizzle(client, { schema });
export type DB = typeof db;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export { schema };
