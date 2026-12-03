import { writeLog } from "./Logger.js";
import { isRelevant } from "./SearchRelevance.js";

// Shared by one server process. A restart resets the cache and allowance.
const cache = new Map();
let budgetDay = -1;
let attempts = 0;

/**
 * Reserves a pair of retailer requests before either request starts.
 * Failed attempts count too. Invalid limits disable new requests.
 */
function reserveSearch() {
  const day = Math.floor(Date.now() / 86400000);
  if (day !== budgetDay) {
    budgetDay = day;
    attempts = 0;
  }
  const limit = Number(process.env.SEARCHES_PER_DAY ?? 20);
  if (!Number.isSafeInteger(limit) || attempts >= limit) return false;
  attempts += 1;
  return true;
}

/**
 * @typedef {import("express").Express} ExpressApp
 * @typedef {import("express").Request} ExpressRequest
 * @typedef {import("express").Response} ExpressResponse
 */

/**
 * @typedef {Object} LiveOffer
 * @property {string} id
 * @property {string} title
 * @property {number} price_cents
 * @property {string} currency
 * @property {number | null} rating
 * @property {string} link
 * @property {string | null} thumbnail
 * @property {boolean} sponsored
 */

/**
 * Registers the SerpAPI product search route.
 * @param {ExpressApp} app Express application.
 */
export function registerLiveSearch(app) {
  app.get("/api/live-search", async (request, response) => {
    await handleLiveSearch(request, response);
  });
}

/**
 * @param {ExpressRequest} request Incoming request.
 * @param {ExpressResponse} response Outgoing response.
 */
async function handleLiveSearch(request, response) {
  const query = String(request.query.q ?? "").trim();

  if (!query || query.length > 80) {
    return response.status(400).json({
      error: "Query must be 1 to 80 characters.",
      code: "INVALID_SEARCH"
    });
  }

  const apiKey = process.env.SERPAPI_API_KEY;

  if (!apiKey) {
    return response.status(503).json({
      error: "SERPAPI_API_KEY is not configured.",
      code: "SEARCH_NOT_CONFIGURED"
    });
  }

  const production = process.env.NODE_ENV === "production";
  const filters = listingFilters(query, request.query.view);
  if (production) {
    const hit = cache.get(filters.key);
    if (hit && hit.expires > Date.now()) {
      return response.json({ ...hit.body, query, cached: true });
    }
    if (!reserveSearch()) {
      return response.status(429).json({
        error: "Today's live search allowance has been reached.",
        code: "SEARCH_LIMIT"
      });
    }
  }

  return fetchRetailerOffers(apiKey, query, response, production, filters);
}

/**
 * Home browses a category, so titles need not repeat the category words.
 * An empty title query retains accessory and bundle exclusions.
 * @param {string} query Retailer search text.
 * @param {unknown} view Requested view.
 */
function listingFilters(query, view) {
  if (view === "home" && query === "popular electronics") {
    return { key: "home", titleQuery: "" };
  }
  return { key: `search:${query.toLowerCase()}`, titleQuery: query };
}

/**
 * Fetch both retailers and cache only complete production results.
 * @param {string} apiKey SerpAPI key.
 * @param {string} query Validated shopper query.
 * @param {ExpressResponse} response Outgoing response.
 * @param {boolean} production Whether production caching is enabled.
 * @param {ReturnType<typeof listingFilters>} filters Cache and title rules.
 */
async function fetchRetailerOffers(
  apiKey,
  query,
  response,
  production,
  filters
) {
  const { key, titleQuery } = filters;
  const [amazon, walmart] = await Promise.allSettled([
    serp(apiKey, {
      engine: "amazon",
      k: query,
      amazon_domain: "amazon.com"
    }),
    serp(apiKey, { engine: "walmart", query })
  ]);

  const failed = [];
  for (const [retailer, result] of /** @type {const} */ ([
    ["Amazon", amazon],
    ["Walmart", walmart]
  ])) {
    if (result.status === "rejected") {
      failed.push(retailer);
      logSearchFailure(response, retailer, result.reason);
    }
  }

  if (failed.length === 2) {
    return response.status(502).json({
      error: "Retailer search failed.",
      code: "SEARCH_FAILED"
    });
  }

  const body = {
    query,
    notice: searchNotice(failed),
    amazon: amazonOffers(titleQuery, settledBody(amazon)),
    walmart: walmartOffers(titleQuery, settledBody(walmart))
  };
  if (production && failed.length === 0) {
    if (cache.size >= 100) cache.clear();
    cache.set(key, { body, expires: Date.now() + 3600000 });
  }
  response.json(body);
}

/**
 * @param {PromiseSettledResult<any>} result One retailer's outcome.
 * @returns {any} The response body, or an empty one if the retailer failed.
 */
function settledBody(result) {
  return result.status === "fulfilled" ? result.value : {};
}

/**
 * @param {string[]} unavailable Retailers whose search failed.
 */
function searchNotice(unavailable) {
  const base =
    "Live search results. Prices exclude tax and shipping and are not matched to the same listing yet.";
  return unavailable.length
    ? `${base} ${unavailable[0]} results are unavailable right now.`
    : base;
}

/**
 * @param {ExpressResponse} response Outgoing response.
 * @param {string} retailer Retailer name.
 * @param {unknown} error Failure reason.
 */
function logSearchFailure(response, retailer, error) {
  writeLog("error", "Live search failed", {
    request_id: response.locals.requestId,
    user_id: response.locals.userId ?? null,
    retailer,
    error_type: error instanceof Error ? error.name : "ProviderError"
  });
}

/**
 * SerpAPI reports an empty search as an "error" message. Those are normal
 * "no results" answers, not failures.
 * @param {string} message SerpAPI error text.
 */
export function isNoResultsMessage(message) {
  return /hasn't returned any results|no results/i.test(message);
}

/**
 * @param {string} apiKey SerpAPI key.
 * @param {Record<string, string>} params Search parameters.
 */
async function serp(apiKey, params) {
  const url = new URL("https://serpapi.com/search.json");
  url.searchParams.set("api_key", apiKey);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const result = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const body = await result.json();

  if (result.ok && body.error && isNoResultsMessage(String(body.error))) {
    return { organic_results: [] };
  }

  if (!result.ok || body.error) {
    throw new Error(body.error || "SerpAPI request failed");
  }

  return body;
}

/**
 * @param {any} item Amazon organic result.
 * @returns {number | null}
 */
function amazonCents(item) {
  if (Number.isFinite(item.extracted_price)) {
    return Math.round(item.extracted_price * 100);
  }

  const match = String(item.price ?? "")
    .replace(/,/g, "")
    .match(/(\d+\.\d{2})/);
  return match ? Math.round(Number(match[1]) * 100) : null;
}

/**
 * @param {string} query Shopper's search text.
 * @param {any} body SerpAPI Amazon response.
 * @returns {LiveOffer[]}
 */
function amazonOffers(query, body) {
  const results = Array.isArray(body.organic_results)
    ? body.organic_results
    : [];

  return results
    .map((/** @type {any} */ item) => ({ item, cents: amazonCents(item) }))
    .filter(
      (/** @type {{ item: any; cents: number | null }} */ row) =>
        row.cents !== null
    )
    .map((/** @type {{ item: any; cents: number }} */ row) => ({
      id: String(row.item.asin),
      title: String(row.item.title),
      price_cents: row.cents,
      currency: "USD",
      rating: typeof row.item.rating === "number" ? row.item.rating : null,
      link: String(row.item.link_clean || row.item.link),
      thumbnail: row.item.thumbnail ? String(row.item.thumbnail) : null,
      sponsored: Boolean(row.item.sponsored)
    }))
    .filter((/** @type {LiveOffer} */ offer) => isRelevant(query, offer.title))
    .slice(0, 8);
}

/**
 * @param {string} query Shopper's search text.
 * @param {any} body SerpAPI Walmart response.
 * @returns {LiveOffer[]}
 */
function walmartOffers(query, body) {
  const results = Array.isArray(body.organic_results)
    ? body.organic_results
    : [];

  return results
    .filter((/** @type {any} */ item) =>
      Number.isFinite(item.primary_offer?.offer_price)
    )
    .map((/** @type {any} */ item) => ({
      id: String(item.us_item_id),
      title: String(item.title),
      price_cents: Math.round(item.primary_offer.offer_price * 100),
      currency: String(item.primary_offer.currency || "USD"),
      rating: typeof item.rating === "number" ? item.rating : null,
      link: String(item.product_page_url),
      thumbnail: item.thumbnail ? String(item.thumbnail) : null,
      sponsored: Boolean(item.sponsored)
    }))
    .filter((/** @type {LiveOffer} */ offer) => isRelevant(query, offer.title))
    .slice(0, 8);
}
