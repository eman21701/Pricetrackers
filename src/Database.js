import pg from "pg";
import { writeLog } from "./Logger.js";

const { Pool } = pg;

/**
 * Manages PostgreSQL connections and parameterized queries.
 */
export class Database {
  #pool;

  constructor() {
    this.#pool = new Pool({
      connectionString:
        process.env.NODE_ENV === "production"
          ? process.env.DATABASE_URL
          : undefined,
      connectionTimeoutMillis: 3000,
      query_timeout: 3000,
      max: 5
    });

    this.#pool.on("error", (error) => {
      writeLog("error", "Idle database connection error", {
        error_message: error.message
      });
    });
  }

  /**
   * Executes SQL with separately supplied parameter values.
   * @param {string} text SQL statement.
   * @param {Array<string | number | boolean | null>} values Parameter values.
   * @returns {Promise<import("pg").QueryResult>}
   */
  async query(text, values = []) {
    return this.#pool.query(text, values);
  }

  /**
   * Verifies that PostgreSQL can execute a query.
   * @returns {Promise<void>}
   */
  async checkConnection() {
    await this.query("SELECT 1");
  }

  /**
   * Closes database connections when tests or the application finish.
   * @returns {Promise<void>}
   */
  async close() {
    await this.#pool.end();
  }
}
