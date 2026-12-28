import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

/** Always this computer's own Postgres, never DATABASE_URL, so a test can't reach the real database. */
const LOCAL = "postgres://localhost:5432";

/** True when Postgres is running on this computer. Database tests skip themselves when it isn't. */
export async function hasLocalPostgres() {
  const sql = postgres(`${LOCAL}/postgres`, { max: 1, connect_timeout: 3 });
  try {
    await sql`select 1`;
    return true;
  } catch {
    return false;
  } finally {
    await sql.end();
  }
}

/** A new, empty database with every migration applied. `drop` removes it again. */
export async function createTestDatabase() {
  const name = `saarthi_test_${randomUUID().slice(0, 8)}`;
  const server = postgres(`${LOCAL}/postgres`, { max: 1 });
  await server.unsafe(`create database ${name}`);
  const setup = postgres(`${LOCAL}/${name}`, { max: 1, onnotice: () => {} });
  await setup.unsafe(readFileSync("db/local-setup.sql", "utf8"));
  await migrate(drizzle(setup), { migrationsFolder: "db/migrations" });
  await setup.end();
  // A separate connection: drizzle changes how the one it's given handles dates and JSON.
  const sql = postgres(`${LOCAL}/${name}`, { max: 1, onnotice: () => {} });
  return {
    url: `${LOCAL}/${name}`,
    sql,
    async drop() {
      await sql.end();
      await server.unsafe(`drop database ${name} with (force)`);
      await server.end();
    },
  };
}
