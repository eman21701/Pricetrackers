# PriceTrackers Developer and Maintenance Guide

This manual covers the Prototype 4 application: how its components interact,
how to run and monitor it, and how to verify changes before release. For
installation and end-user instructions, see the [README](../README.md).
For measured test results, see the [validation report](VALIDATION_REPORT.md).

## System context

Express serves both the frontend and the JSON API. In the Docker package,
open `http://127.0.0.1:3000`; a separate frontend server is not required.
The public deployment is available at
[pricetrackers.onrender.com](https://pricetrackers.onrender.com).

The browser uses the API on the same origin as the page. The separate local
frontend on port `4173` is supported for development and browser tests; in
that case the client calls port `3000` on the same local hostname.

```mermaid
flowchart TD
  Browser["Browser: search, basket, wishlist"] --> App["Express: frontend and API"]
  App --> DB["PostgreSQL: accounts, sessions, wishlist, stored catalog"]
  App --> Search["Live search and relevance filtering"]
  Search --> Provider["SerpAPI: Amazon and Walmart results"]
  Browser -->|"User follows a basket link"| Retailer["Retailer product page"]
```

The basket is local to the browser. The signed-in wishlist is stored in
PostgreSQL. Following a retailer link does not create an order or send
payment information through PriceTrackers. Database credentials and the
SerpAPI key stay on the server.

## Repository map

| Path                       | Responsibility                                                             |
| -------------------------- | -------------------------------------------------------------------------- |
| `frontend/`                | Static accessible UI, PWA manifest, and service worker                     |
| `src/server.js`            | Express composition root, CORS, probes, catalog routes, and error boundary |
| `src/Auth.js`              | Signup, login, logout, session creation, and session lookup                |
| `src/Wishlist.js`          | Authenticated wishlist CRUD and ownership enforcement                      |
| `src/LiveSearch.js`        | SerpAPI requests and retailer-response normalization                       |
| `src/ProductRepository.js` | Stored catalog and offer SQL                                               |
| `src/ComparisonService.js` | Pure stored-offer comparison logic                                         |
| `src/Database.js`          | PostgreSQL pool and parameterized query boundary                           |
| `src/Logger.js`            | Structured JSON logging and request correlation                            |
| `migrations/`              | Ordered, reversible schema changes                                         |
| `seeds/`                   | Repeatable synthetic catalog fixtures                                      |
| `tests/unit/`              | Isolated comparison and logging behavior                                   |
| `tests/integration/`       | API, authentication, wishlist, schema, and seed behavior                   |
| `tests/e2e/`               | Desktop/mobile user journeys and accessibility checks                      |
| `tests/performance/`       | k6 load and stress scenario                                                |
| `compose.*.yml`            | Isolated integration, E2E, and performance environments                    |
| `.github/workflows/ci.yml` | Five-job release verification pipeline                                     |

## Object and module design

The backend uses small modules with explicit responsibilities:

- `PriceTrackersApplication` composes middleware, routes, repositories, and
  services. A `Database` object is injected into its constructor, so tests can
  control the database lifecycle.
- `Database` encapsulates the PostgreSQL pool. Callers supply SQL text and a
  separate value array; user values are never interpolated into SQL strings.
- `ProductRepository` owns catalog queries and returns domain-shaped rows.
- `ComparisonService` is a pure class with no I/O. It validates offers and
  computes the lowest price, tied retailers, and price difference.
- `Auth`, `Wishlist`, and `LiveSearch` register cohesive route groups without
  exposing internal helpers.
- `Logger` centralizes operational log shape and request IDs.

Public classes and functions include JSDoc parameter and return descriptions.
Keep route validation near the HTTP boundary, SQL in the repository or owning
module, and deterministic calculations in pure services.

## Request lifecycle

1. `logRequest` assigns a UUID and returns it in `X-Request-ID`.
2. Express parses JSON and applies the origin policy for the current environment.
3. The route validates path, query, body, content type, authentication, and
   ownership as applicable.
4. Database values are sent through parameterized PostgreSQL queries.
5. The route returns a JSON response with a stable status and error code where
   defined.
6. The response `finish` event writes one JSON log containing timestamp, level,
   request ID, user ID, method, path, status code, and duration.
7. Unexpected failures reach the final error middleware, are logged without
   secrets, and return a generic `INTERNAL_ERROR` response.

## Database design

```mermaid
erDiagram
  PRODUCTS ||--o{ OFFERS : has
  RETAILERS ||--o{ OFFERS : publishes
  USERS ||--o{ SESSIONS : owns
  USERS ||--o{ WISHLIST_ITEMS : saves

  PRODUCTS {
    int id PK
    string name
    string brand
    string model
    timestamp created_at
  }
  RETAILERS {
    int id PK
    string name UK
  }
  OFFERS {
    int id PK
    int product_id FK
    int retailer_id FK
    string retailer_product_id
    int price_cents
    string currency
    boolean is_synthetic
    timestamp observed_at
  }
  USERS {
    int id PK
    string email UK
    string name
    string password_hash
    string google_sub UK
  }
  SESSIONS {
    string token PK
    int user_id FK
    timestamp expires_at
    timestamp created_at
  }
  WISHLIST_ITEMS {
    int id PK
    int user_id FK
    string retailer
    string external_id
    string title
    int price_cents
    int target_price_cents
    string currency
    timestamp deleted_at
  }
```

### Important constraints

- Prices are nonnegative integer cents and currently use `USD`.
- A stored offer is unique by retailer and retailer product ID.
- A wishlist item is unique by user, retailer, and external ID.
- Wishlist deletion is soft: `deleted_at` hides the row, and saving the same
  listing restores it.
- Sessions cascade when a user is deleted.
- `google_sub` is a reserved nullable column from an earlier design; the beta
  does not expose Google authentication.

Do not edit a migration that teammates may already have applied. Add the next
numbered migration with both `up` and `down` functions. Test rollback only
against a disposable database.

The seed is repeatable. A fresh seeded database contains three synthetic
products, two retailers, and six offers, including lower-Amazon,
lower-Walmart, and tied-price cases.

## Configuration

Create `.env` from `.env.example`.

| Variable                 | Consumer                      | Required               |
| ------------------------ | ----------------------------- | ---------------------- |
| `POSTGRES_DB`            | Docker Compose and PostgreSQL | Yes                    |
| `POSTGRES_USER`          | Docker Compose and PostgreSQL | Yes                    |
| `POSTGRES_PASSWORD`      | Docker Compose and PostgreSQL | Yes                    |
| `SERPAPI_API_KEY`        | `LiveSearch.js`               | Only for live search   |
| `PORT`                   | API process                   | No; defaults to `3000` |
| Standard `PG*` variables | `pg` pool                     | Supplied by Compose    |

For a source checkout, use `.env.example`; for the packaged Docker release,
use `settings.example`. Keep the resulting `.env` private. The hosted service
uses environment settings on Render rather than a developer's local file.

In production, `NODE_ENV=production` enables production behavior and
`DATABASE_URL` supplies the PostgreSQL connection. `SERPAPI_API_KEY` enables
live search. `SEARCHES_PER_DAY` controls the per-process daily allowance
for fresh searches (default: 20). One fresh search can request both retailers;
failed attempts also consume the allowance. Successful two-retailer results
can be cached for one hour. Restarting the process resets its in-memory cache
and allowance. This is a provider-usage control, not a per-user rate limit.

The client normally uses the page's own origin. In production, when a request
includes an `Origin` header, the server expects the HTTPS origin matching
the request host. After changing the public hostname, test sign-in and a
wishlist write from that exact HTTPS address. A successful homepage load
or readiness probe alone does not verify either operation.

## HTTP interface

### Operational probes

- `GET /health` is a liveness probe. It does not query dependencies.
- `GET /ready` executes `SELECT 1`. It returns `200` when PostgreSQL is ready
  and `503` when the dependency is unavailable.

### Stored catalog

- `GET /api/products?search=<text>` searches names, brands, and models and
  returns at most 50 rows.
- `GET /api/products/:id/offers` validates a positive 32-bit integer, returns
  the stored offers, and calculates their comparison.

### Live search

- `GET /api/live-search?q=<text>` accepts 1–80 characters.
- The server queries Amazon and Walmart concurrently through SerpAPI and
  normalizes at most eight priced results per retailer.
- Without a key, it returns `503 SEARCH_NOT_CONFIGURED` without making a paid
  request.
- A successful response contains `query`, `notice`, `amazon`, and `walmart`.
  If one retailer fails, the API can still return the other's results. If
  both fail, it returns `502 SEARCH_FAILED`. When the production allowance
  for fresh searches is exhausted, an uncached search returns `429`.

### Authentication

- `POST /api/auth/signup` accepts `name`, `email`, and `password`.
- `POST /api/auth/login` accepts `email` and `password`.
- `GET /api/auth/me` returns the current user or `null`.
- `POST /api/auth/logout` deletes the session and expires the cookie.

Passwords must contain at least eight characters and at most 72 UTF-8 bytes.
They are hashed with bcrypt cost 12. Sessions use 32 cryptographically random
bytes, are stored server-side, expire after seven days, and are referenced by
an `HttpOnly`, `SameSite=Lax` cookie.

### Wishlist

All routes below require a signed-in session. POST and PATCH require
`Content-Type: application/json`. Prices are nonnegative integer cents.

| Method and path            | Request                                                                                                                         | Successful response                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `GET /api/wishlist`        | No body                                                                                                                         | `200` with `{ "items": [...], "count": n }`                                 |
| `POST /api/wishlist`       | `retailer` (`Amazon` or `Walmart`), `external_id`, `title`, `price_cents`, `currency` (`USD`), `link`, and optional `thumbnail` | `200` with `{ "id": n }`; saving an existing listing updates or restores it |
| `PATCH /api/wishlist/:id`  | `{ "target_price_cents": 2500 }` sets a $25 target; `null` clears it                                                            | `200` with `{ "ok": true }`                                                 |
| `DELETE /api/wishlist/:id` | No body                                                                                                                         | `200` with `{ "ok": true }`; the item is soft-deleted                       |

Common failures: `400` for invalid input, `401` for a missing or expired
session, `403` for a disallowed origin, and `415` for a non-JSON POST or
PATCH. Updating or deleting an item that is missing, deleted, or owned by
another account returns `404`. The server derives the user ID from the
session, not from a user ID submitted by the browser.

## Error handling and data safety

- Expected validation failures use 4xx responses and stable error codes where
  the client needs to distinguish a condition.
- Invalid JSON returns `400 INVALID_JSON`.
- Unknown endpoints return `404 NOT_FOUND`.
- Unexpected errors return a generic message; internal error details are kept
  in structured logs.
- External links accept only HTTP or HTTPS and reject embedded credentials.
- Frontend-generated markup escapes untrusted text and validates external URLs.

See [SECURITY.md](SECURITY.md) for controls, limitations, and release checks.

## Testing strategy

| Layer         | Tool                          | Release coverage                                                                           |
| ------------- | ----------------------------- | ------------------------------------------------------------------------------------------ |
| Unit          | Node test runner              | Comparison edge cases and JSON logger fields                                               |
| Integration   | Node test runner + PostgreSQL | Probes, catalog, auth, sessions, wishlist CRUD/ownership, migrations, and repeatable seeds |
| E2E           | Playwright                    | Search, basket, account, database wishlist, desktop, and mobile journeys                   |
| Accessibility | Axe + Playwright              | WCAG 2.1 A/AA scans, keyboard operation, names, dialogs, and landmarks                     |
| Performance   | k6                            | Health, readiness, and stored search under ramping 5–20 VUs                                |
| Supply chain  | npm audit + Gitleaks          | Dependency advisories and committed secrets                                                |

E2E tests route live-search requests to deterministic fixtures. They must not
consume SerpAPI credits. Integration tests explicitly blank the key for the
same reason.

### Coverage and performance gates

- Integration CI requires at least 60% line, branch, and function coverage.
- k6 requires check rate above 99%, failed-request rate below 1%, and p95 HTTP
  duration below 500 ms.
- Playwright runs the same five scenarios in desktop and mobile Chromium.
- Axe scans use `wcag2a`, `wcag2aa`, `wcag21a`, and `wcag21aa` tags.

The README contains copy-ready local commands. CI uploads quality,
integration, secret-scan, Playwright, accessibility, and performance evidence
for 30 days.

## Operational logging

Every completed HTTP request writes one JSON object. Required fields are:

- `timestamp`
- `level`
- `message`
- `request_id`
- `user_id`
- `method`
- `path`
- `status_code`
- `duration_ms`

Application errors add `error_message`. Never add passwords, session tokens,
API keys, full cookie headers, or request bodies to logs. A request ID is also
returned in `X-Request-ID` for support correlation.

## Third-party dependencies

| Dependency        | Role                                   | Maintenance note                                                              |
| ----------------- | -------------------------------------- | ----------------------------------------------------------------------------- |
| Express           | HTTP routing and middleware            | Retest error middleware and JSON parsing after upgrades                       |
| PostgreSQL / `pg` | Persistent data and pooled connections | Apply supported database updates and test migrations                          |
| Knex              | Migration and seed runner              | Schema queries otherwise use parameterized `pg` SQL                           |
| bcrypt            | Password hashing                       | Native install scripts must be reviewed and allowed in the chosen environment |
| SerpAPI           | Amazon/Walmart search provider         | Keep the key server-side; monitor quotas and response-shape changes           |
| Playwright        | Desktop/mobile browser automation      | Keep container and npm package versions aligned                               |
| Axe               | Automated accessibility audit          | Supplement with manual assistive-technology review                            |
| k6                | Load and stress testing                | Rebaseline thresholds only with documented evidence                           |

Run `npm audit --audit-level=low` and the complete CI pipeline after dependency
changes. Do not use `npm audit fix --force` without reviewing breaking changes.

## Maintenance workflow

1. Create or update a GitHub Issue with expected behavior, severity, and
   acceptance criteria.
2. Branch from the current release branch.
3. Make the smallest cohesive change and update tests, JSDoc, and documentation.
4. Run the relevant local suite, then the complete CI pipeline.
5. Link logs, screenshots, or artifacts in the issue.
6. Obtain peer review and close the issue only after verification.

For a database change, additionally test `migrate:latest`, repeatable seeds,
and rollback on an isolated database. For a frontend asset change, increment
the cache name in `frontend/sw.js` so installed clients receive the new files.

## Release process

1. Confirm the working tree is clean and the branch is synchronized.
2. Confirm all tracked findings have a documented resolution or accepted beta
   limitation.
3. Run all five CI jobs and preserve their artifacts.
4. Complete the [Team Lead Audit](TEAM_LEAD_AUDIT.md).
5. Verify `package.json`, `package-lock.json`, `CHANGELOG.md`, and the service
   worker cache identify the intended release.
6. Create the annotated tag only after the final documentation commit.
7. Push the tag and create the GitHub Release with test evidence and known
   limitations.

Do not include `.env`, `node_modules`, local database data, Playwright working
directories, or nested ZIP files in a release archive.

## Future work after feature freeze

- Password recovery with expiring single-use tokens
- OAuth only after provider credentials, callback validation, and account-link
  behavior are designed and tested
- Secure production cookies, HTTPS, rate limiting, and CSRF defense review
- Automated target-price notifications and price history
- Product identity matching across retailer listings
- Deployment configuration instead of hard-coded local origins
- Manual screen-reader testing and broader browser coverage
