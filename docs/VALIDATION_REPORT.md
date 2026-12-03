# Prototype 4 Validation Report

**Production application:** [PriceTrackers](https://app.pricetrackers.xyz)

## Automated test evidence

[GitHub Actions run 47015959120](https://github.com/eman21701/Pricetrackers/actions/runs/47015959120) contains the five artifacts supporting the results below. The [post-merge run 47074106130 on `main`](https://github.com/eman21701/Pricetrackers/actions/runs/47074106130) also passed; the measurements below are from the earlier run.

- **Unit:** 32 of 32 tests passed; none were skipped.
- **Integration and coverage:** All 43 tests in the combined unit and integration run passed. That total includes the 32 unit tests. Coverage was 94.33% of lines, 88.35% of branches, and 97.78% of functions.
- **End-to-end:** All 10 Playwright tests passed across desktop and mobile Chromium, with no skipped or flaky results. The journeys covered search, the basket, account creation, and wishlist management.
- **Performance:** k6 issued 2,256 HTTP requests with up to 20 virtual users and recorded zero failures. The 95th-percentile response time was 2.44 ms for the health, readiness, and stored-search endpoints in CI. This did not measure live retailer searches on Render.
- **Security:** The dependency audit reported zero vulnerabilities. Gitleaks scanned 86 commits and reported no leaks.
- **Accessibility:** Six axe scans detected zero violations: the homepage, sign-in dialog, and search results, each tested on desktop and mobile Chromium. These results apply to those screens and automated checks only.

## Manual and production checks

- **Custom domain and wishlist persistence (December 3, 2026):** Eric opened [the production site](https://app.pricetrackers.xyz) in Chrome Incognito without a certificate warning, signed in, saved a listing, and set a target price. After refreshing and reopening Wishlist, he confirmed that both the listing and target price remained.
- **Runnable Docker package:** Eric ran `PriceTrackers-RC-bf3baf0-port3000.zip` on a separate Windows laptop, opened the app, created a local account, and confirmed he could save an item to the wishlist.
- **Production monitoring:** UptimeRobot checks [the Render readiness endpoint](https://pricetrackers.onrender.com/ready) every five minutes. The monitor displayed **Up**, and Eric received the test notification. This monitor checks backend readiness; the custom-domain browser test above separately checked sign-in and wishlist persistence.
