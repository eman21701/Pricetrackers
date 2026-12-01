import { writeLog } from "./Logger.js";
2
import { isRelevant } from "./SearchRelevance.js";
3



4
/**
5
 * @typedef {import("express").Express} ExpressApp
6
 * @typedef {import("express").Request} ExpressRequest
7
 * @typedef {import("express").Response} ExpressResponse
8
 */
9

10
/**
11
 * @typedef {Object} LiveOffer
12
 * @property {string} id
13
 * @property {string} title
14
 * @property {number} price_cents
15
 * @property {string} currency
16
 * @property {number | null} rating
17
 * @property {string} link
18
 * @property {string | null} thumbnail
19
 * @property {boolean} sponsored
20
 */
21

22
/**
23
 * Registers the SerpAPI product search route.
24
 * @param {ExpressApp} app Express application.
25
 */
26
export function registerLiveSearch(app) {
27
  app.get("/api/live-search", async (request, response) => {
28
    await handleLiveSearch(request, response);
29
  });
30
}
31

32
/**
33
 * @param {ExpressRequest} request Incoming request.
34
 * @param {ExpressResponse} response Outgoing response.
35
 */
36
async function handleLiveSearch(request, response) {
37
  const query = String(request.query.q ?? "").trim();
38

39
  if (!query || query.length > 80) {
40
    return response.status(400).json({
41
      error: "Query must be 1 to 80 characters.",
42
      code: "INVALID_SEARCH"
43
    });
44
  }
45

46
  const apiKey = process.env.SERPAPI_API_KEY;
47

48
  if (!apiKey) {
49
    return response.status(503).json({
50
      error: "SERPAPI_API_KEY is not configured.",
51
      code: "SEARCH_NOT_CONFIGURED"
52
    });
53
  }
54

55
  const [amazon, walmart] = await Promise.allSettled([
56
    serp(apiKey, {
57
      engine: "amazon",
58
      k: query,
59
      amazon_domain: "amazon.com"
60
    }),
61
    serp(apiKey, { engine: "walmart", query })
62
  ]);
63

64
  const failed = [];
65
  for (const [retailer, result] of /** @type {const} */ ([
66
    ["Amazon", amazon],
67
    ["Walmart", walmart]
68
  ])) {
69
    if (result.status === "rejected") {
70
      failed.push(retailer);
71
      logSearchFailure(response, retailer, result.reason);
72
    }
73
  }
74

75
  if (failed.length === 2) {
76
    return response.status(502).json({
77
      error: "Retailer search failed.",
78
      code: "SEARCH_FAILED"
79
    });
80
  }
81

82
  response.json({
83
    query,
84
    notice: searchNotice(failed),
85
    amazon: amazonOffers(query, settledBody(amazon)),
86
    walmart: walmartOffers(query, settledBody(walmart))
87
  });
88
}
89

90
/**
91
 * @param {PromiseSettledResult<any>} result One retailer's outcome.
92
 * @returns {any} The response body, or an empty one if the retailer failed.
93
 */
94
function settledBody(result) {
95
  return result.status === "fulfilled" ? result.value : {};
96
}
97

98
/**
99
 * @param {string[]} unavailable Retailers whose search failed.
100
 */
101
function searchNotice(unavailable) {
102
  const base =
103
    "Live search results. Prices exclude tax and shipping and are not matched to the same listing yet.";
104
  return unavailable.length
105
    ? `${base} ${unavailable[0]} results are unavailable right now.`
106
    : base;
107
}
108

109
/**
110
 * @param {ExpressResponse} response Outgoing response.
111
 * @param {string} retailer Retailer name.
112
 * @param {unknown} error Failure reason.
113
 */
114
function logSearchFailure(response, retailer, error) {
115
  writeLog("error", "Live search failed", {
116
    request_id: response.locals.requestId,
117
    user_id: response.locals.userId ?? null,
118
    retailer,
119
    error_message: error instanceof Error ? error.message : String(error)
120
  });
121
}
122

123
/**
124
 * SerpAPI reports an empty search as an "error" message. Those are normal
125
 * "no results" answers, not failures.
126
 * @param {string} message SerpAPI error text.
127
 */
128
export function isNoResultsMessage(message) {
129
  return /hasn't returned any results|no results/i.test(message);
130
}
131

132
/**
133
 * @param {string} apiKey SerpAPI key.
134
 * @param {Record<string, string>} params Search parameters.
135
 */
136
async function serp(apiKey, params) {
137
  const url = new URL("https://serpapi.com/search.json");
138
  url.searchParams.set("api_key", apiKey);
139

140
  for (const [key, value] of Object.entries(params)) {
141
    url.searchParams.set(key, value);
142
  }
143

144
  const result = await fetch(url);
145
  const body = await result.json();
146

147
  if (result.ok && body.error && isNoResultsMessage(String(body.error))) {
148
    return { organic_results: [] };
149
  }
150

151
  if (!result.ok || body.error) {
152
    throw new Error(body.error || "SerpAPI request failed");
153
  }
154

155
  return body;
156
}
157

158
/**
159
 * @param {any} item Amazon organic result.
160
 * @returns {number | null}
161
 */
162
function amazonCents(item) {
163
  if (Number.isFinite(item.extracted_price)) {
164
    return Math.round(item.extracted_price * 100);
165
  }
166

167
  const match = String(item.price ?? "")
168
    .replace(/,/g, "")
169
    .match(/(\d+\.\d{2})/);
170
  return match ? Math.round(Number(match[1]) * 100) : null;
171
}
172

173
/**
174
 * @param {string} query Shopper's search text.
175
 * @param {any} body SerpAPI Amazon response.
176
 * @returns {LiveOffer[]}
177
 */
178
function amazonOffers(query, body) {
179
  const results = Array.isArray(body.organic_results)
180
    ? body.organic_results
181
    : [];
182

183
  return results
184
    .map((/** @type {any} */ item) => ({ item, cents: amazonCents(item) }))
185
    .filter(
186
      (/** @type {{ item: any; cents: number | null }} */ row) =>
187
        row.cents !== null
188
    )
189
    .map((/** @type {{ item: any; cents: number }} */ row) => ({
190
      id: String(row.item.asin),
191
      title: String(row.item.title),
192
      price_cents: row.cents,
193
      currency: "USD",
194
      rating: typeof row.item.rating === "number" ? row.item.rating : null,
195
      link: String(row.item.link_clean || row.item.link),
196
      thumbnail: row.item.thumbnail ? String(row.item.thumbnail) : null,
197
      sponsored: Boolean(row.item.sponsored)
198
    }))
199
    .filter((/** @type {LiveOffer} */ offer) => isRelevant(query, offer.title))
200
    .slice(0, 8);
201
}
202

203
/**
204
 * @param {string} query Shopper's search text.
205
 * @param {any} body SerpAPI Walmart response.
206
 * @returns {LiveOffer[]}
207
 */
208
function walmartOffers(query, body) {
209
  const results = Array.isArray(body.organic_results)
210
    ? body.organic_results
211
    : [];
212

213
  return results
214
    .filter((/** @type {any} */ item) =>
215
      Number.isFinite(item.primary_offer?.offer_price)
216
    )
217
    .map((/** @type {any} */ item) => ({
218
      id: String(item.us_item_id),
219
      title: String(item.title),
220
      price_cents: Math.round(item.primary_offer.offer_price * 100),
221
      currency: String(item.primary_offer.currency || "USD"),
222
      rating: typeof item.rating === "number" ? item.rating : null,
223
      link: String(item.product_page_url),
224
      thumbnail: item.thumbnail ? String(item.thumbnail) : null,
225
      sponsored: Boolean(item.sponsored)
226
    }))
227
    .filter((/** @type {LiveOffer} */ offer) => isRelevant(query, offer.title))
228
    .slice(0, 8);
229
}
230
