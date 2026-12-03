# Prototype 4 Validation Report

**Automated test evidence:** [View GitHub Actions run 47015959120 and its five test artifacts](https://github.com/eman21701/Pricetrackers/actions/runs/47015959120)

Unit - 32/32 passed, none skipped

Integration and coverage - 43/43 passed in the combined unit and integration run. 
Coverage: 94.33% lines, 88.35% branches, 97.78% functions. The 43 includes the unit tests; don't add the two counts together.

End-to-end - 10/10 Playwright tests passed across desktop and mobile Chromium, with no skips or flaky results.
The tests included search, basket, account creation, and wishlist management.

Performance - 2,256 HTTP requests, zero failures, with up to 20 virtual users. The 95th-percentile response time was
2.44ms for the health, readiness, and stored-search endpoints in CI, not for live retailer searches on Render.

Security - The dependency audit reported 0 vulnerabilities; Gitleaks scanned 86 commits and reported no leaks.

Accessibility - 6 axe scans, 0 detected violations: homepage, sign-in dialog, and search results, each on desktop and 
mobile Chromium. This is evidence for those screens, not a claim about every page.

## Manual and production checks

- **Runnable Docker package:** Tested on a separate Windows laptop. I opened the app, created an account, and confirmed I could save an item to the wishlist.
- **Production monitoring:** UptimeRobot checks https://pricetrackers.onrender.com/ready every five minutes. The monitor displayed “Up,” and I received the test notification.
