import path from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { count } from "drizzle-orm";
import { db, schema } from "./index";
import { seedDefaults, seedDemo } from "./seed";

let ran: Promise<void> | null = null;

/** Runs pending migrations and seeds an empty database. Safe to call repeatedly. */
export function bootstrap() {
  ran ??= (async () => {
    const migrationsFolder = path.join(process.cwd(), "drizzle");
    await migrate(db, { migrationsFolder });

    const [{ value: userCount }] = await db.select({ value: count() }).from(schema.users);
    if (userCount > 0) return;

    console.log("[engdeck] empty database — seeding defaults");
    await db.transaction(async (tx) => {
      const ctx = await seedDefaults(tx);
      if (process.env.SEED_DEMO !== "false") {
        console.log("[engdeck] seeding demo data (set SEED_DEMO=false to skip)");
        await seedDemo(tx, ctx);
      }
    });
  })().catch((err) => {
    ran = null;
    throw err;
  });
  return ran;
}
