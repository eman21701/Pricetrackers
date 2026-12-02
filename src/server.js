import express from "express";
import { fileURLToPath } from "node:url";
import { ProductRepository } from "./ProductRepository.js";
import { ComparisonService } from "./ComparisonService.js";
import { registerLiveSearch } from "./LiveSearch.js";
import { registerAuth } from "./Auth.js";
import { registerWishlist } from "./Wishlist.js";
import { logRequest, writeLog } from "./Logger.js";

/**
 * Configures the PriceTrackers HTTP API.
 */
export class PriceTrackersApplication {
  #app;
  #database;
  #products;
  #comparison;

  /**
   * @param {import("./Database.js").Database} database Application database access.
   */
  constructor(database) {
    this.#database = database;
    this.#products = new ProductRepository(database);
    this.#comparison = new ComparisonService();

    this.#app = express();
    this.#app.disable("x-powered-by");
    this.#app.use(logRequest);
    this.#app.use(express.json());

    this.#app.use((request, response, next) => {
      const origin = request.headers.origin;
      response.setHeader("Cache-Control", "no-store");
      if (process.env.NODE_ENV === "production") {
        if (origin && origin !== `https://${request.headers.host}`) {
          return response.status(403).json({ error: "Origin not allowed." });
        }
        return next();
      }
      const allowed = new Set([
        "http://127.0.0.1:4173",
        "http://localhost:4173"
      ]);

      if (origin && allowed.has(origin)) {
        response.setHeader("Access-Control-Allow-Origin", origin);
        response.setHeader("Access-Control-Allow-Credentials", "true");
        response.setHeader("Access-Control-Allow-Headers", "Content-Type");
        response.setHeader(
          "Access-Control-Allow-Methods",
          "GET, POST, PATCH, DELETE, OPTIONS"
        );
        response.setHeader("Vary", "Origin");
      }

      if (request.method === "OPTIONS") {
        return response.sendStatus(204);
      }

      next();
    });

    this.#app.get("/health", (_request, response) => {
      response.status(200).json({
        status: "ok",
        service: "pricetrackers-api"
      });
    });

    this.#app.get("/ready", async (_request, response) => {
      try {
        await this.#database.checkConnection();

        response.status(200).json({
          status: "ready",
          database: "connected"
        });
      } catch (error) {
        writeLog("error", "Database readiness check failed", {
          request_id: response.locals.requestId,
          user_id: response.locals.userId ?? null,
          error_message: error instanceof Error ? error.message : String(error)
        });

        response.status(503).json({
          status: "not_ready",
          database: "unavailable"
        });
      }
    });

    registerLiveSearch(this.#app);
    registerAuth(this.#app, this.#database);
    registerWishlist(this.#app, this.#database);

    this.#app.get("/api/products", async (request, response) => {
      const search = request.query.search ?? "";

      if (typeof search !== "string" || search.length > 100) {
        return response.status(400).json({
          error: "Search must be a string of at most 100 characters.",
          code: "INVALID_SEARCH"
        });
      }

      const products = await this.#products.search(search.trim());

      response.json({
        products,
        count: products.length,
        limit: 50
      });
    });

    this.#app.get("/api/products/:id/offers", async (request, response) => {
      const rawId = request.params.id;
      const id = Number(rawId);

      if (
        !/^[1-9]\d*$/.test(rawId) ||
        !Number.isSafeInteger(id) ||
        id > 2147483647
      ) {
        return response.status(400).json({
          error: "Product ID must be a valid positive integer.",
          code: "INVALID_PRODUCT_ID"
        });
      }

      const product = await this.#products.findById(id);

      if (!product) {
        return response.status(404).json({
          error: "Product not found.",
          code: "PRODUCT_NOT_FOUND"
        });
      }

      const offers = await this.#products.findOffers(id);

      response.json({
        product,
        offers,
        comparison: this.#comparison.compare(offers),
        notice:
          "Prototype demo data. Synthetic offers are not live retailer prices. Item prices exclude shipping and tax."
      });
    });

    this.#app.use(
      express.static(fileURLToPath(new URL("../frontend/", import.meta.url)))
    );

    this.#app.use((_request, response) => {
      response.status(404).json({
        error: "Endpoint not found.",
        code: "NOT_FOUND"
      });
    });

    /** @type {import("express").ErrorRequestHandler} */
    const handleError = (
      /** @type {unknown} */ error,
      _request,
      response,
      _next
    ) => {
      writeLog("error", "API request failed", {
        request_id: response.locals.requestId,
        user_id: response.locals.userId ?? null,
        error_message: error instanceof Error ? error.message : String(error)
      });

      const invalidJson =
        typeof error === "object" &&
        error !== null &&
        "type" in error &&
        error.type === "entity.parse.failed";

      return response.status(invalidJson ? 400 : 500).json({
        error: invalidJson
          ? "Invalid JSON body."
          : "Unable to process request.",
        code: invalidJson ? "INVALID_JSON" : "INTERNAL_ERROR"
      });
    };

    this.#app.use(handleError);
  }

  /**
   * Starts the API on the supplied port.
   * @param {number} port HTTP listening port.
   */
  start(port) {
    return this.#app.listen(port, "0.0.0.0", () => {
      writeLog("info", "PriceTrackers API listening", { port });
    });
  }
}
