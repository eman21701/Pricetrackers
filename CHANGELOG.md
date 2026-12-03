# Changelog

## v1.0.0-RELEASE (2026-12-03)

### Added

- Launched [PriceTrackers](https://app.pricetrackers.xyz) on a custom HTTPS domain. UptimeRobot monitors the production readiness endpoint every five minutes.
- Added a Wishlist shortcut in the header and a retailer link for each basket item. Shoppers can open the exact listing they saved and complete their purchase on the retailer's site.
- Packaged the app and PostgreSQL as a runnable Docker ZIP and tested it on a separate Windows laptop.

### Fixed

- Updated **Popular electronics** to show multiple retailer listings before a shopper enters a search.
- Resolved an origin error that prevented wishlist saves. On the custom domain, sign-in, saving a listing, and retaining its target price after refresh were verified.

### Documentation and verification

- Updated the [README](README.md) with production and local setup instructions and the [developer guide](docs/DEVELOPER_GUIDE.md) with the production architecture and release process.
- Published the [Prototype 4 validation report](docs/VALIDATION_REPORT.md) with unit, integration, end-to-end, performance, security, and accessibility results. The report distinguishes CI measurements from checks performed on the live site.

### Known limitations

- Amazon and Walmart results are individual listings, not guaranteed matches for the same model or bundle. Prices exclude tax and shipping.
- Wishlist targets do not send automatic alerts. Price history and password recovery are not included.

## 0.9.0-beta (2026-11-05)

### Added

- Responsive PriceTrackers frontend with live Amazon and Walmart search,
  filtering, sorting, comparison basket, and light/dark themes.
- Email/password accounts with bcrypt password hashing and database-backed
  seven-day sessions.
- Database-backed wishlist CRUD, ownership checks, soft deletion, and target
  prices.
- Structured JSON operational logging with request and user correlation.
- Desktop and mobile Playwright journeys, Axe WCAG 2.1 A/AA audits, integration
  coverage thresholds, and k6 load/stress testing.
- CI artifacts for quality, integration, secret scanning, E2E, accessibility,
  and performance evidence.

### Changed

- Updated the service worker to use network-first asset refresh and to exclude
  API and health endpoints from its cache.
- Expanded CI to five independent release-verification jobs.
- Updated project documentation for the feature-complete beta.

### Security

- Replaced legacy password handling with bcrypt at cost 12 and enforced
  bcrypt's 72-byte password limit.
- Added parameterized database access, authenticated wishlist ownership
  checks, origin checks for state-changing wishlist requests, dependency
  auditing, and repository secret scanning.
- Verified the release dependency tree with zero reported npm vulnerabilities.

### Known limitations

- Google OAuth, password recovery, automatic target-price alerts, checkout,
  production HTTPS/cookie hardening, and rate limiting are outside this beta.
- Live results are retailer listings, not guaranteed product matches, and
  exclude tax and shipping.

## 0.1.0-alpha (2026-09-10)

### Added

- Containerized Express health endpoint.
- PostgreSQL readiness endpoint and environment configuration.
- Product search and stored-offer comparison endpoints.
- Repeatable synthetic product and offer seeds.
- Reversible product comparison schema.
