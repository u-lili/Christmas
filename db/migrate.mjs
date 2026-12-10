import { readFile } from "node:fs/promises";
import pg from "pg";

async function migrate(connectionString) {
  const schema = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10_000 });

  try {
    await client.connect();
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout = '30s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))", ["white-christmas", "schema"]);
    await client.query(schema);
    await client.query("COMMIT");
  } finally {
    await client.end();
  }
}

if (process.env.VERCEL_ENV === "production") {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("White Christmas: configure DATABASE_URL for the Vercel Production environment.");
    process.exitCode = 1;
  } else {
    try {
      await migrate(connectionString);
      console.log("White Christmas: database schema ready.");
    } catch (error) {
      const code = /^[A-Z0-9_]{1,30}$/.test(error?.code) ? ` (${error.code})` : "";
      console.error(`White Christmas: database schema initialization failed${code}. Check the Production database connection and permissions.`);
      process.exitCode = 1;
    }
  }
}
