import test from "node:test";
import assert from "node:assert/strict";
import {
  isNoResultsMessage,
  registerLiveSearch
} from "../../src/LiveSearch.js";

/**
 * Uses a fake key and restores the original environment after each test.
 * @param {import("node:test").TestContext} t Test context.
 * @param {string} key Fake API key (empty means not configured).
 */
function setTestKey(t, key = "unit-test-key") {
  const previous = process.env.SERPAPI_API_KEY;
  process.env.SERPAPI_API_KEY = key;
  t.after(() => {
    if (previous === undefined) {
      delete process.env.SERPAPI_API_KEY;
    } else {
      process.env.SERPAPI_API_KEY = previous;
    }
  });
}

/**
 * Captures and invokes the real registered route without starting a server.
 * @param {{ q?: string, view?: string }} query Request query parameters.
 */
async function search(query) {
  const routes = new Map();
  const app = {
    get(
      /** @type {string} */ path,
      /** @type {import("express").RequestHandler} */ handler
    ) {
      routes.set(path, handler);
    }
  };
  registerLiveSearch(
    /** @type {import("express").Express} */ (/** @type {unknown} */ (app))
  );

  const handler = routes.get("/api/live-search");
  assert.ok(handler);
  let status = 200;
  let body;
  const response = {
    locals: { requestId: "unit-test" },
    status(/** @type {number} */ code) {
      status = code;
      return this;
    },
    json(/** @type {unknown} */ payload) {
      body = payload;
      return this;
    }
  };

  await handler({ query }, response);
  return { status, body };
}

/**
 * Replaces fetch with deterministic responses for both retailers.
 * @param {import("node:test").TestContext} t Test context.
 * @param {unknown} amazon Amazon response body.
 * @param {unknown} walmart Walmart response body.
 */
function mockRetailers(t, amazon, walmart) {
  return t.mock.method(
    globalThis,
    "fetch",
    (/** @type {Parameters<typeof fetch>[0]} */ input) => {
      const url = new URL(String(input));
      return Promise.resolve(
        Response.json(
          url.searchParams.get("engine") === "amazon" ? amazon : walmart
        )
      );
    }
  );
}

test("production reuses results and limits new searches", async (t) => {
  setTestKey(t);
  for (const name of ["NODE_ENV", "SEARCHES_PER_DAY"]) {
    const previous = process.env[name];
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  t.mock.method(Date, "now", () => 1000000);
  process.env.NODE_ENV = "production";
  process.env.SEARCHES_PER_DAY = "1";
  const calls = mockRetailers(t, {}, {});
  assert.equal((await search({ q: "phone" })).status, 200);
  assert.equal((await search({ q: "PHONE" })).status, 200);
  assert.equal((await search({ q: "charger" })).status, 429);
  assert.equal(calls.mock.callCount(), 2);
});

test("normalizes retailer results and excludes invalid prices", async (t) => {
  setTestKey(t);
  const fetchMock = mockRetailers(
    t,
    {
      organic_results: [
        {
          asin: "A1",
          title: "Amazon Headphones",
          extracted_price: 49.99,
          rating: 4.5,
          link_clean: "https://example.com/amazon-clean",
          link: "https://example.com/amazon",
          thumbnail: "https://example.com/amazon.png",
          sponsored: true
        },
        {
          asin: "A2",
          title: "Amazon Studio Headphones",
          price: "$1,249.50",
          link: "https://example.com/speaker"
        },
        { asin: "A3", title: "Missing price" },
        { asin: "A4", price: "Unavailable" }
      ]
    },
    {
      organic_results: [
        {
          us_item_id: 101,
          title: "Walmart Headphones",
          primary_offer: { offer_price: 39.95, currency: "USD" },
          rating: 4,
          product_page_url: "https://example.com/walmart",
          thumbnail: "https://example.com/walmart.png",
          sponsored: true
        },
        {
          us_item_id: 102,
          title: "Walmart Wireless Headphones",
          primary_offer: { offer_price: 25.5 },
          product_page_url: "https://example.com/walmart-speaker"
        },
        { us_item_id: 103 },
        { us_item_id: 104, primary_offer: { offer_price: "19.99" } }
      ]
    }
  );

  const result = await search({ q: "  headphones  " });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    query: "headphones",
    notice:
      "Live search results. Prices exclude tax and shipping and are not matched to the same listing yet.",
    amazon: [
      {
        id: "A1",
        title: "Amazon Headphones",
        price_cents: 4999,
        currency: "USD",
        rating: 4.5,
        link: "https://example.com/amazon-clean",
        thumbnail: "https://example.com/amazon.png",
        sponsored: true
      },
      {
        id: "A2",
        title: "Amazon Studio Headphones",
        price_cents: 124950,
        currency: "USD",
        rating: null,
        link: "https://example.com/speaker",
        thumbnail: null,
        sponsored: false
      }
    ],
    walmart: [
      {
        id: "101",
        title: "Walmart Headphones",
        price_cents: 3995,
        currency: "USD",
        rating: 4,
        link: "https://example.com/walmart",
        thumbnail: "https://example.com/walmart.png",
        sponsored: true
      },
      {
        id: "102",
        title: "Walmart Wireless Headphones",
        price_cents: 2550,
        currency: "USD",
        rating: null,
        link: "https://example.com/walmart-speaker",
        thumbnail: null,
        sponsored: false
      }
    ]
  });

  assert.equal(fetchMock.mock.callCount(), 2);
  const urls = fetchMock.mock.calls.map(
    (call) => new URL(String(call.arguments[0]))
  );
  const amazon = urls.find(
    (url) => url.searchParams.get("engine") === "amazon"
  );
  const walmart = urls.find(
    (url) => url.searchParams.get("engine") === "walmart"
  );
  assert.ok(amazon);
  assert.ok(walmart);
  for (const url of urls) {
    assert.equal(url.origin, "https://serpapi.com");
    assert.equal(url.pathname, "/search.json");
    assert.equal(url.searchParams.get("api_key"), "unit-test-key");
  }
  assert.equal(amazon.searchParams.get("k"), "headphones");
  assert.equal(amazon.searchParams.get("amazon_domain"), "amazon.com");
  assert.equal(walmart.searchParams.get("query"), "headphones");
});

test("returns empty lists for missing or malformed retailer results", async (t) => {
  setTestKey(t);
  mockRetailers(t, {}, { organic_results: null });
  const result = await search({ q: "headphones" });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    query: "headphones",
    notice:
      "Live search results. Prices exclude tax and shipping and are not matched to the same listing yet.",
    amazon: [],
    walmart: []
  });
});

test("rejects missing, blank and overlong queries without calling fetch", async (t) => {
  setTestKey(t);
  const fetchMock = mockRetailers(t, {}, {});
  for (const query of [{}, { q: "   " }, { q: "a".repeat(81) }]) {
    const result = await search(query);
    assert.equal(result.status, 400);
    assert.deepEqual(result.body, {
      error: "Query must be 1 to 80 characters.",
      code: "INVALID_SEARCH"
    });
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("returns 503 when SerpAPI is not configured", async (t) => {
  setTestKey(t, "");
  const fetchMock = mockRetailers(t, {}, {});
  const result = await search({ q: "headphones" });
  assert.equal(result.status, 503);
  assert.deepEqual(result.body, {
    error: "SERPAPI_API_KEY is not configured.",
    code: "SEARCH_NOT_CONFIGURED"
  });
  assert.equal(fetchMock.mock.callCount(), 0);
});

/** @param {{ status: number; body: unknown }} result Route result. */
function assertSearchFailed(result) {
  assert.equal(result.status, 502);
  assert.deepEqual(result.body, {
    error: "Retailer search failed.",
    code: "SEARCH_FAILED"
  });
}

test("handles HTTP errors without exposing upstream details", async (t) => {
  setTestKey(t);
  t.mock.method(globalThis, "fetch", () =>
    Promise.resolve(Response.json({}, { status: 429 }))
  );
  assertSearchFailed(await search({ q: "headphones" }));
});

test("keeps one retailer's results when the other fails", async (t) => {
  setTestKey(t);
  mockRetailers(
    t,
    { error: "Synthetic upstream error" },
    {
      organic_results: [
        {
          us_item_id: 7,
          title: "Wireless Headphones",
          primary_offer: { offer_price: 30 },
          product_page_url: "https://example.com/w7"
        }
      ]
    }
  );
  const result = await search({ q: "headphones" });
  assert.equal(result.status, 200);
  const body = /** @type {any} */ (result.body);
  assert.deepEqual(body.amazon, []);
  assert.equal(body.walmart.length, 1);
  assert.match(body.notice, /Amazon results are unavailable right now\./);
});

test("returns empty lists, not an error, when SerpAPI finds nothing", async (t) => {
  setTestKey(t);
  mockRetailers(
    t,
    { error: "Amazon hasn't returned any results for this query." },
    { error: "Walmart hasn't returned any results for this query." }
  );
  const result = await search({ q: "asdfskjajfyujbhjbdfhsbdjbfubhrdbsfhsa" });
  assert.equal(result.status, 200);
  const body = /** @type {any} */ (result.body);
  assert.deepEqual(body.amazon, []);
  assert.deepEqual(body.walmart, []);
});

test("returns no results for gibberish even if retailers suggest products", async (t) => {
  setTestKey(t);
  mockRetailers(
    t,
    {
      organic_results: [
        { asin: "X", title: "Best Seller USB Cable", extracted_price: 9.99 }
      ]
    },
    {}
  );
  const result = await search({ q: "asdfskjajfyujbhjbdfhsbdjbfubhrdbsfhsa" });
  assert.equal(result.status, 200);
  assert.deepEqual(/** @type {any} */ (result.body).amazon, []);
});

test("shows only the searched model, not accessories or bundles", async (t) => {
  setTestKey(t);
  const titles = [
    "Shure SM7B Vocal Dynamic Microphone for Broadcast and Podcast",
    "Pop Filter for Shure SM7B",
    "Boom Arm Stand for SM7B Microphone",
    "Shure SM7B Podcast Bundle with Cloudlifter and Cable",
    "Shure SM58 Cardioid Dynamic Vocal Microphone",
    "Replacement Foam Windscreen compatible with Shure SM7B",
    "Shure SM-7B Dynamic Studio Microphone"
  ];
  mockRetailers(
    t,
    {
      organic_results: titles.map((title, index) => ({
        asin: `A${index}`,
        title,
        extracted_price: 100 + index
      }))
    },
    {}
  );
  const result = await search({ q: "Shure SM7B microphone" });
  assert.deepEqual(
    /** @type {any} */ (result.body).amazon.map(
      (/** @type {any} */ offer) => offer.title
    ),
    [
      "Shure SM7B Vocal Dynamic Microphone for Broadcast and Podcast",
      "Shure SM-7B Dynamic Studio Microphone"
    ]
  );
});

test("only Home skips category words and still excludes noise", async (t) => {
  setTestKey(t);
  mockRetailers(
    t,
    {
      organic_results: [
        { asin: "A", title: "Wireless Headphones", extracted_price: 20 },
        { asin: "B", title: "Phone Case", extracted_price: 5 },
        { asin: "C", title: "Camera" }
      ]
    },
    {
      organic_results: [
        { us_item_id: "D", title: "Speaker", primary_offer: { offer_price: 9 } }
      ]
    }
  );
  const q = "popular electronics";
  const home = await search({ q, view: "home" });
  const body = /** @type {any} */ (home.body);
  assert.equal(body.amazon.length, 1);
  assert.equal(body.amazon[0].title, "Wireless Headphones");
  assert.equal(body.walmart[0].title, "Speaker");
  const typed = await search({ q });
  assert.deepEqual(/** @type {any} */ (typed.body).amazon, []);
  const other = await search({ q: "laptop", view: "home" });
  assert.deepEqual(/** @type {any} */ (other.body).walmart, []);
});

test("recognizes SerpAPI's no-results messages", () => {
  assert.equal(
    isNoResultsMessage("Amazon hasn't returned any results for this query."),
    true
  );
  assert.equal(isNoResultsMessage("No results found."), true);
  assert.equal(isNoResultsMessage("Invalid API key."), false);
});

test("handles network failures", async (t) => {
  setTestKey(t);
  t.mock.method(globalThis, "fetch", () =>
    Promise.reject(new Error("Synthetic network failure"))
  );
  assertSearchFailed(await search({ q: "headphones" }));
});

test("handles non-Error rejections from the external dependency", async (t) => {
  setTestKey(t);
  t.mock.method(globalThis, "fetch", () => Promise.reject("Synthetic failure"));
  assertSearchFailed(await search({ q: "headphones" }));
});
