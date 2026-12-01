import test from "node:test";
2
import assert from "node:assert/strict";
3
import {
4


  isNoResultsMessage,
5
  registerLiveSearch
6
} from "../../src/LiveSearch.js";
7

8
/**
9
 * Uses a fake key and restores the original environment after each test.
10
 * @param {import("node:test").TestContext} t Test context.
11
 * @param {string} key Fake API key (empty means not configured).
12
 */
13
function setTestKey(t, key = "unit-test-key") {
14
  const previous = process.env.SERPAPI_API_KEY;
15
  process.env.SERPAPI_API_KEY = key;
16
  t.after(() => {
17
    if (previous === undefined) {
18
      delete process.env.SERPAPI_API_KEY;
19
    } else {
20
      process.env.SERPAPI_API_KEY = previous;
21
    }
22
  });
23
}
24

25
/**
26
 * Captures and invokes the real registered route without starting a server.
27
 * @param {{ q?: string }} query Request query parameters.
28
 */
29
async function search(query) {
30
  const routes = new Map();
31
  const app = {
32
    get(
33
      /** @type {string} */ path,
34
      /** @type {import("express").RequestHandler} */ handler
35
    ) {
36
      routes.set(path, handler);
37
    }
38
  };
39
  registerLiveSearch(
40
    /** @type {import("express").Express} */ (/** @type {unknown} */ (app))
41
  );
42

43
  const handler = routes.get("/api/live-search");
44
  assert.ok(handler);
45
  let status = 200;
46
  let body;
47
  const response = {
48
    locals: { requestId: "unit-test" },
49
    status(/** @type {number} */ code) {
50
      status = code;
51
      return this;
52
    },
53
    json(/** @type {unknown} */ payload) {
54
      body = payload;
55
      return this;
56
    }
57
  };
58

59
  await handler({ query }, response);
60
  return { status, body };
61
}
62

63
/**
64
 * Replaces fetch with deterministic responses for both retailers.
65
 * @param {import("node:test").TestContext} t Test context.
66
 * @param {unknown} amazon Amazon response body.
67
 * @param {unknown} walmart Walmart response body.
68
 */
69
function mockRetailers(t, amazon, walmart) {
70
  return t.mock.method(
71
    globalThis,
72
    "fetch",
73
    (/** @type {Parameters<typeof fetch>[0]} */ input) => {
74
      const url = new URL(String(input));
75
      return Promise.resolve(
76
        Response.json(
77
          url.searchParams.get("engine") === "amazon" ? amazon : walmart
78
        )
79
      );
80
    }
81
  );
82
}
83

84
test("normalizes retailer results and excludes invalid prices", async (t) => {
85
  setTestKey(t);
86
  const fetchMock = mockRetailers(
87
    t,
88
    {
89
      organic_results: [
90
        {
91
          asin: "A1",
92
          title: "Amazon Headphones",
93
          extracted_price: 49.99,
94
          rating: 4.5,
95
          link_clean: "https://example.com/amazon-clean",
96
          link: "https://example.com/amazon",
97
          thumbnail: "https://example.com/amazon.png",
98
          sponsored: true
99
        },
100
        {
101
          asin: "A2",
102
          title: "Amazon Studio Headphones",
103
          price: "$1,249.50",
104
          link: "https://example.com/speaker"
105
        },
106
        { asin: "A3", title: "Missing price" },
107
        { asin: "A4", price: "Unavailable" }
108
      ]
109
    },
110
    {
111
      organic_results: [
112
        {
113
          us_item_id: 101,
114
          title: "Walmart Headphones",
115
          primary_offer: { offer_price: 39.95, currency: "USD" },
116
          rating: 4,
117
          product_page_url: "https://example.com/walmart",
118
          thumbnail: "https://example.com/walmart.png",
119
          sponsored: true
120
        },
121
        {
122
          us_item_id: 102,
123
          title: "Walmart Wireless Headphones",
124
          primary_offer: { offer_price: 25.5 },
125
          product_page_url: "https://example.com/walmart-speaker"
126
        },
127
        { us_item_id: 103 },
128
        { us_item_id: 104, primary_offer: { offer_price: "19.99" } }
129
      ]
130
    }
131
  );
132

133
  const result = await search({ q: "  headphones  " });
134
  assert.equal(result.status, 200);
135
  assert.deepEqual(result.body, {
136
    query: "headphones",
137
    notice:
138
      "Live search results. Prices exclude tax and shipping and are not matched to the same listing yet.",
139
    amazon: [
140
      {
141
        id: "A1",
142
        title: "Amazon Headphones",
143
        price_cents: 4999,
144
        currency: "USD",
145
        rating: 4.5,
146
        link: "https://example.com/amazon-clean",
147
        thumbnail: "https://example.com/amazon.png",
148
        sponsored: true
149
      },
150
      {
151
        id: "A2",
152
        title: "Amazon Studio Headphones",
153
        price_cents: 124950,
154
        currency: "USD",
155
        rating: null,
156
        link: "https://example.com/speaker",
157
        thumbnail: null,
158
        sponsored: false
159
      }
160
    ],
161
    walmart: [
162
      {
163
        id: "101",
164
        title: "Walmart Headphones",
165
        price_cents: 3995,
166
        currency: "USD",
167
        rating: 4,
168
        link: "https://example.com/walmart",
169
        thumbnail: "https://example.com/walmart.png",
170
        sponsored: true
171
      },
172
      {
173
        id: "102",
174
        title: "Walmart Wireless Headphones",
175
        price_cents: 2550,
176
        currency: "USD",
177
        rating: null,
178
        link: "https://example.com/walmart-speaker",
179
        thumbnail: null,
180
        sponsored: false
181
      }
182
    ]
183
  });
184

185
  assert.equal(fetchMock.mock.callCount(), 2);
186
  const urls = fetchMock.mock.calls.map(
187
    (call) => new URL(String(call.arguments[0]))
188
  );
189
  const amazon = urls.find(
190
    (url) => url.searchParams.get("engine") === "amazon"
191
  );
192
  const walmart = urls.find(
193
    (url) => url.searchParams.get("engine") === "walmart"
194
  );
195
  assert.ok(amazon);
196
  assert.ok(walmart);
197
  for (const url of urls) {
198
    assert.equal(url.origin, "https://serpapi.com");
199
    assert.equal(url.pathname, "/search.json");
200
    assert.equal(url.searchParams.get("api_key"), "unit-test-key");
201
  }
202
  assert.equal(amazon.searchParams.get("k"), "headphones");
203
  assert.equal(amazon.searchParams.get("amazon_domain"), "amazon.com");
204
  assert.equal(walmart.searchParams.get("query"), "headphones");
205
});
206

207
test("returns empty lists for missing or malformed retailer results", async (t) => {
208
  setTestKey(t);
209
  mockRetailers(t, {}, { organic_results: null });
210
  const result = await search({ q: "headphones" });
211
  assert.equal(result.status, 200);
212
  assert.deepEqual(result.body, {
213
    query: "headphones",
214
    notice:
215
      "Live search results. Prices exclude tax and shipping and are not matched to the same listing yet.",
216
    amazon: [],
217
    walmart: []
218
  });
219
});
220

221
test("rejects missing, blank and overlong queries without calling fetch", async (t) => {
222
  setTestKey(t);
223
  const fetchMock = mockRetailers(t, {}, {});
224
  for (const query of [{}, { q: "   " }, { q: "a".repeat(81) }]) {
225
    const result = await search(query);
226
    assert.equal(result.status, 400);
227
    assert.deepEqual(result.body, {
228
      error: "Query must be 1 to 80 characters.",
229
      code: "INVALID_SEARCH"
230
    });
231
  }
232
  assert.equal(fetchMock.mock.callCount(), 0);
233
});
234

235
test("returns 503 when SerpAPI is not configured", async (t) => {
236
  setTestKey(t, "");
237
  const fetchMock = mockRetailers(t, {}, {});
238
  const result = await search({ q: "headphones" });
239
  assert.equal(result.status, 503);
240
  assert.deepEqual(result.body, {
241
    error: "SERPAPI_API_KEY is not configured.",
242
    code: "SEARCH_NOT_CONFIGURED"
243
  });
244
  assert.equal(fetchMock.mock.callCount(), 0);
245
});
246

247
/** @param {{ status: number; body: unknown }} result Route result. */
248
function assertSearchFailed(result) {
249
  assert.equal(result.status, 502);
250
  assert.deepEqual(result.body, {
251
    error: "Retailer search failed.",
252
    code: "SEARCH_FAILED"
253
  });
254
}
255

256
test("handles HTTP errors without exposing upstream details", async (t) => {
257
  setTestKey(t);
258
  t.mock.method(globalThis, "fetch", () =>
259
    Promise.resolve(Response.json({}, { status: 429 }))
260
  );
261
  assertSearchFailed(await search({ q: "headphones" }));
262
});
263

264
test("keeps one retailer's results when the other fails", async (t) => {
265
  setTestKey(t);
266
  mockRetailers(
267
    t,
268
    { error: "Synthetic upstream error" },
269
    {
270
      organic_results: [
271
        {
272
          us_item_id: 7,
273
          title: "Wireless Headphones",
274
          primary_offer: { offer_price: 30 },
275
          product_page_url: "https://example.com/w7"
276
        }
277
      ]
278
    }
279
  );
280
  const result = await search({ q: "headphones" });
281
  assert.equal(result.status, 200);
282
  const body = /** @type {any} */ (result.body);
283
  assert.deepEqual(body.amazon, []);
284
  assert.equal(body.walmart.length, 1);
285
  assert.match(body.notice, /Amazon results are unavailable right now\./);
286
});
287

288
test("returns empty lists, not an error, when SerpAPI finds nothing", async (t) => {
289
  setTestKey(t);
290
  mockRetailers(
291
    t,
292
    { error: "Amazon hasn't returned any results for this query." },
293
    { error: "Walmart hasn't returned any results for this query." }
294
  );
295
  const result = await search({ q: "asdfskjajfyujbhjbdfhsbdjbfubhrdbsfhsa" });
296
  assert.equal(result.status, 200);
297
  const body = /** @type {any} */ (result.body);
298
  assert.deepEqual(body.amazon, []);
299
  assert.deepEqual(body.walmart, []);
300
});
301

302
test("returns no results for gibberish even if retailers suggest products", async (t) => {
303
  setTestKey(t);
304
  mockRetailers(
305
    t,
306
    {
307
      organic_results: [
308
        { asin: "X", title: "Best Seller USB Cable", extracted_price: 9.99 }
309
      ]
310
    },
311
    {}
312
  );
313
  const result = await search({ q: "asdfskjajfyujbhjbdfhsbdjbfubhrdbsfhsa" });
314
  assert.equal(result.status, 200);
315
  assert.deepEqual(/** @type {any} */ (result.body).amazon, []);
316
});
317

318
test("shows only the searched model, not accessories or bundles", async (t) => {
319
  setTestKey(t);
320
  const titles = [
321
    "Shure SM7B Vocal Dynamic Microphone for Broadcast and Podcast",
322
    "Pop Filter for Shure SM7B",
323
    "Boom Arm Stand for SM7B Microphone",
324
    "Shure SM7B Podcast Bundle with Cloudlifter and Cable",
325
    "Shure SM58 Cardioid Dynamic Vocal Microphone",
326
    "Replacement Foam Windscreen compatible with Shure SM7B",
327
    "Shure SM-7B Dynamic Studio Microphone"
328
  ];
329
  mockRetailers(
330
    t,
331
    {
332
      organic_results: titles.map((title, index) => ({
333
        asin: `A${index}`,
334
        title,
335
        extracted_price: 100 + index
336
      }))
337
    },
338
    {}
339
  );
340
  const result = await search({ q: "Shure SM7B microphone" });
341
  assert.deepEqual(
342
    /** @type {any} */ (result.body).amazon.map(
343
      (/** @type {any} */ offer) => offer.title
344
    ),
345
    [
346
      "Shure SM7B Vocal Dynamic Microphone for Broadcast and Podcast",
347
      "Shure SM-7B Dynamic Studio Microphone"
348
    ]
349
  );
350
});
351

352
test("recognizes SerpAPI's no-results messages", () => {
353
  assert.equal(
354
    isNoResultsMessage("Amazon hasn't returned any results for this query."),
355
    true
356
  );
357
  assert.equal(isNoResultsMessage("No results found."), true);
358
  assert.equal(isNoResultsMessage("Invalid API key."), false);
359
});
360

361
test("handles network failures", async (t) => {
362
  setTestKey(t);
363
  t.mock.method(globalThis, "fetch", () =>
364
    Promise.reject(new Error("Synthetic network failure"))
365
  );
366
  assertSearchFailed(await search({ q: "headphones" }));
367
});
368

369
test("handles non-Error rejections from the external dependency", async (t) => {
370
  setTestKey(t);
371
  t.mock.method(globalThis, "fetch", () => Promise.reject("Synthetic failure"));
372
  assertSearchFailed(await search({ q: "headphones" }));
373
});
374
