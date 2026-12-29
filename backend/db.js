const { Pool } = require("pg");
require("dotenv").config();

// All credentials must come from environment variables.
// Never hardcode passwords here. Add a .env file locally (git-ignored).
const pool = new Pool({
  host:     process.env.DB_HOST     || "localhost",
  port:     parseInt(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME     || "sap_o2c",
  user:     process.env.DB_USER     || "postgres",
  password: process.env.DB_PASSWORD,
  ssl:      process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : false,
});

pool.on("connect", () => {
  console.log("Connected to PostgreSQL");
});

pool.on("error", (err) => {
  console.error("PostgreSQL pool error:", err.message);
});

// For LLM-written SQL only: one SELECT/WITH statement, read-only, 5s limit.
async function queryReadOnly(text) {
  const sql = text.trim().replace(/;\s*$/, "");
  if (!/^(select|with)\b/i.test(sql) || sql.includes(";")) {
    throw new Error("Only a single SELECT or WITH statement is allowed (no semicolons inside it)");
  }

  const client = await pool.connect();
  // Without a listener, losing the connection mid-query would crash the process.
  const onError = (err) => console.error("Read-only client error:", err.message);
  client.on("error", onError);
  let releaseErr;
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5s'");
    // "extended" makes Postgres itself refuse more than one statement.
    return await client.query({ text: sql, queryMode: "extended" });
  } finally {
    // Always roll back; if that fails, drop the connection instead of reusing it.
    await client.query("ROLLBACK").catch((err) => { releaseErr = err; });
    client.removeListener("error", onError);
    client.release(releaseErr);
  }
}

module.exports = {
  query: (text, params) => pool.query(text, params),
  queryReadOnly,
  pool,
};