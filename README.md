# PriceTrackers

[![Prototype CI](https://github.com/eman21701/Pricetrackers/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/eman21701/Pricetrackers/actions/workflows/ci.yml)

**[Open PriceTrackers](https://app.pricetrackers.xyz)** · [Release downloads](https://github.com/eman21701/Pricetrackers/releases) · [Validation report](docs/VALIDATION_REPORT.md)

PriceTrackers is our Wichita State University Senior Design II project. It helps shoppers search Amazon and Walmart in one place, compare listings, and save items for later. When a shopper is ready to buy, PriceTrackers opens the retailer's listing. It does not take payments or place orders.

## Using the app

1. Open the live site and browse **Popular electronics**, or search for a product such as `headphones`. Browsing does not require an account.
2. Filter by retailer, adjust the price range, or sort the results. The price comparison shows the lowest visible listing from each store. Check the model, size, and bundle before deciding which offer is cheaper.
3. To track an item, sign in and select the heart on its listing. Open **Wishlist** in the header to review saved items, change a target price, or remove an item. Setting a target does not send an automatic alert.
4. To visit a retailer, add the listing to your **Basket**, open the basket, and follow the item's retailer link. The basket is a shopping list, not a checkout.

Live search uses SerpAPI and can reuse recent results. It is not a continuous price feed. Displayed prices exclude tax and shipping; verify the current offer on the retailer's website.

## Run the packaged app

Use this option to run PriceTrackers without cloning or building the source. It requires Docker Desktop in **Linux container mode**. The tested Prototype 4 release candidate is `PriceTrackers-RC-bf3baf0-port3000.zip`. Once `v1.0.0-RELEASE` is published, download the runnable ZIP from that release’s **Assets** section on the [Releases page](https://github.com/eman21701/Pricetrackers/releases), not GitHub's automatically generated **Source code (zip)**.

1. Extract the runnable ZIP. Open PowerShell in the folder containing `compose.yaml`, `settings.example`, and `pricetrackers-images.tar`.
2. On first setup, run `Copy-Item settings.example .env`. Open `.env`, choose a local database password, and enter your own `SERPAPI_API_KEY` for live search. Without a key, the app can start but live prices will not load.
3. Load the bundled images and start the app:

   ```powershell
   docker image load -i pricetrackers-images.tar
   docker compose -p pricetrackers-rc up -d --no-build --pull never
   ```

4. Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Use this exact address for the local demo. The package starts its own database, so create a local test account rather than using your public-site account.
5. When finished, run `docker compose -p pricetrackers-rc down`. This keeps local accounts and wishlists. Do not add `--volumes` if you want to keep them.

## Build from source

Use this option to develop or modify PriceTrackers. Stop the packaged copy first if it is already using port 3000. With Git installed and Docker Desktop running, open PowerShell. For a **fresh checkout**:

```powershell
git clone https://github.com/eman21701/Pricetrackers.git
cd Pricetrackers
git switch main
Copy-Item .env.example .env
```

If you already have a checkout, keep your existing `.env`. Configure these local settings:

| Setting             | Purpose                                                   |
| ------------------- | --------------------------------------------------------- |
| `POSTGRES_DB`       | Local database name, for example `pricetrackers`          |
| `POSTGRES_USER`     | Local database user, for example `pricetrackers`          |
| `POSTGRES_PASSWORD` | Your own local database password                          |
| `SERPAPI_API_KEY`   | Your own SerpAPI key for live Amazon and Walmart listings |

Keep `.env` out of Git and the API key out of frontend code. The database password is set when PostgreSQL initializes the local volume; editing `.env` later does not change the existing database password.

```powershell
docker compose up --build -d
docker compose ps
```

The backend applies database migrations at startup and serves both the frontend and API at [http://127.0.0.1:3000](http://127.0.0.1:3000). A separate frontend server on port 4173 is not required.

## API and sample data

| Endpoint                          | Purpose                                                        |
| --------------------------------- | -------------------------------------------------------------- |
| `/health`                         | Check that the API responds                                    |
| `/ready`                          | Check that the API can reach PostgreSQL                        |
| `/api/live-search`                | Retrieve retailer listings for the frontend                    |
| `/api/products`                   | List products in the stored catalog                            |
| `/api/products?search=headphones` | Search the stored catalog                                      |
| `/api/products/PRODUCT_ID/offers` | Compare stored offers for a product ID returned by the catalog |

To load the optional sample catalog into a local source build:

```powershell
docker compose exec backend npx knex --knexfile knexfile.cjs seed:run
```

| Sample product           | Walmart | Amazon | Expected comparison |
| ------------------------ | ------: | -----: | ------------------- |
| Demo Wireless Headphones |  $49.99 | $54.99 | Walmart is cheaper  |
| Demo Coffee Maker        |  $34.99 | $29.99 | Amazon is cheaper   |
| Demo USB-C Charger       |  $19.99 | $19.99 | Prices are equal    |

These six offers are synthetic fixtures for repeatable tests, not current prices. Running the seed again does not duplicate them. Stored offer prices are represented in integer cents: `4999` means `$49.99`.

## Architecture

The HTML, CSS, and JavaScript frontend calls a Node.js 24 and Express API. Live searches go through SerpAPI. PostgreSQL 17 stores catalog data, accounts, sessions, and wishlist items. Knex manages migrations and seed data.

| Location                                         | Responsibility                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------- |
| `frontend/`                                      | User interface, themes, basket, and service worker                |
| `src/server.js`                                  | Express configuration, routes, health checks, and error handling  |
| `src/LiveSearch.js`                              | Fetch and normalize retailer results                              |
| `src/Auth.js` and `src/Wishlist.js`              | Account sessions and authenticated wishlist operations            |
| `src/Database.js` and `src/ProductRepository.js` | Database access and stored catalog queries                        |
| `src/ComparisonService.js`                       | Compare stored offers and handle tied prices                      |
| `src/Logger.js`                                  | Structured request logs                                           |
| `migrations/` and `seeds/`                       | Database schema and repeatable sample data                        |
| `tests/`                                         | Unit, integration, browser, accessibility, and performance checks |
| `.github/workflows/ci.yml`                       | Automated verification and archived test output                   |

The [developer guide](docs/DEVELOPER_GUIDE.md) covers the database relationships, architecture, and maintenance procedures.

## Testing and production monitoring

The [Prototype 4 validation report](docs/VALIDATION_REPORT.md) links the evidence for all six test categories. In the [documented CI run](https://github.com/eman21701/Pricetrackers/actions/runs/47015959120):

- All **32 unit tests** passed. The combined unit and integration run passed **43 tests**, including those 32, with **94.33% line coverage**.
- All **10 Playwright tests** passed across desktop and mobile Chromium. Six axe scans found no automated violations on the tested home, sign-in, and search screens.
- The k6 benchmark recorded **2,256 requests with zero failures**. Its 95th-percentile response time was **2.44 ms** for the health, readiness, and stored-search endpoints in CI, not for live retailer searches on Render.
- The dependency audit reported **zero vulnerabilities**, and the repository secret scan reported **no leaks**.

The [post-merge CI run on `main`](https://github.com/eman21701/Pricetrackers/actions/runs/47074106130) also passed.

With Node.js 24 installed, run the local quality checks from the repository root:

```powershell
npm ci
npm run lint
npm run typecheck
npm run format:check
npm test
```

To run the integration and browser suites in their isolated Docker environments:

```powershell
docker compose -p pricetrackers-tests -f compose.test.yml run --rm test-runner
docker compose -p pricetrackers-e2e -f compose.e2e.yml run --rm e2e-runner
```

The public deployment exposes [liveness](https://app.pricetrackers.xyz/health) and [database readiness](https://app.pricetrackers.xyz/ready). UptimeRobot checks the [Render readiness URL](https://pricetrackers.onrender.com/ready) every five minutes. A test email notification was received.

## Troubleshooting

- **The homepage opens, but prices do not load:** Check the backend's `SERPAPI_API_KEY`. For a local source build, recreate the backend after changing `.env`: `docker compose up -d --force-recreate backend`.
- **The local app does not open:** Confirm Docker Desktop is running. From the source checkout, run `docker compose ps -a` and `docker compose logs --tail=80 backend`. For the packaged app, run the same commands from the extracted folder with `docker compose -p pricetrackers-rc`.
- **The local wishlist says “origin not allowed”:** Open `http://127.0.0.1:3000` exactly as shown in `START-HERE.txt`. A different host or port is a different browser origin.
- **The frontend looks out of date:** Hard-refresh the page. If necessary, unregister the PriceTrackers service worker in the browser's developer tools.
- **Stopping the source build:** Run `docker compose down`. This keeps the database volume. Do not remove volumes or roll back migrations on a database whose data you need.

## Documentation and contributions

- [Developer Guide](docs/DEVELOPER_GUIDE.md)
- [Prototype 4 Validation Report](docs/VALIDATION_REPORT.md)
- [Accessibility Audit](docs/ACCESSIBILITY_AUDIT.md)
- [Security Notes](docs/SECURITY.md)
- [QA Test and Bug Log](docs/QA_TEST_LOG.md)
- [Team Lead Audit](docs/TEAM_LEAD_AUDIT.md)
- [Changelog](CHANGELOG.md)
- [AI Usage and Verification Log](AI_USAGE_LOG.md)

We use GitHub Issues to track bugs and tasks. Changes are made on branches and submitted for teammate review. Pull requests should reference the issue they address and explain how the change was tested.

## Known limitations

Retailer listings are not automatically matched to an identical model. Price-history charts, automatic target-price alerts, and password recovery are not included. Checkout happens on the retailer's website by design.
