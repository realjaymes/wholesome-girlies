# Wholesome Girlies site: build rules

Static HTML on GitHub Pages, no framework. Preview with `python3 serve.py 8001` from the repo root (clean URLs work as on GitHub Pages). Before browser-testing, check which folder owns the port (`lsof -nP -iTCP:8001`). Stub `window.fetch` before clicking any checkout path, so a test never writes a row to the Checkout Intents sheet.

This file holds every hard rule in one line, the push rule and the checks. The full rules, with their reasons and details, live in `rules/`, one file per area. Before you change an area, read its file (table below).

## Which file to read

| When you touch | Read |
|---|---|
| GTM and tags, events, Selar and Bachs routing, the `MOTHER` coupon | `rules/01-analytics.md` |
| The consent banner, browser storage, privacy | `rules/02-consent-privacy.md` |
| Meta tags, schema, the sitemap, link preview cards, result cards, research pages, brand profiles, `llms.txt` | `rules/03-seo.md` |
| The homepage and menu, sales pages, `/go/` bridges, program homes and readers, images and the cast, games in programs, resource pages, one-screen games, print | `rules/04-page-structure.md` |
| Share lines and the share row | `rules/05-share-copy.md` |
| Health claims, disclaimers, banned phrases, testimonials | `rules/06-compliance.md` |
| Copy and words, colours, the sticker look, button spacing, the site arrow, the founder and bylines | `rules/07-brand-copy.md` |
| Prices, the coupon ratio, the guarantee | `rules/08-commerce.md` |
| Asset versions, tool shorts and carousels, tool reels, deploys, Pages Functions and the First 1,000 redirect, lab pages, secrets | `rules/09-operations.md` |
| The app: `sw.js`, saved tools and stage dates, finished games, streaks and today's card, capture points, reminders, My settings, entry sync, the reader, install offers, `/app/`, her name, the tab bar and footer, the lab | `rules/10-app.md` |
| Email sign-in, accounts, The First 1,000, the day 7 feedback page | `rules/11-accounts-first-1000.md` |
| The one main action on every surface (`wg-next.js`), offers, no prices in the app | `rules/12-one-next-action.md` |

The full plans live in the Obsidian vault under `Areas/Work/Wholesome Girlies/`: page templates in `01 - Website Architecture & Build Plan.md`, analytics in `Analytics Setup.md`, consent in `Consent Banner Build Scope.md`, checkout in `Checkout Intent Setup.md`, SEO in `SEO/02 - SEO Implementation Plan.md`, compliance in `_Resources/Compliance - Green and Red Tiering.md`, copy in `Content/_ChatGPT Project — WG Copy Engine/`, and sharing, print, games, and the app in `Games & Virality/01 - Virality Plan.md` (section 8). When a rule changes, update it in its `rules/` file, here if it is a hard rule, in the check script, and in the vault note that owns it.

## Checks before a push

These rules apply to every page. `scripts/check-pages.py` enforces the machine-checkable ones and runs before every deploy. Run it before you commit:

```
python3 scripts/check-pages.py
```

**Hard rules** hold on every page today, and any violation fails. **Ratchet rules** have a known backlog that is frozen per page in `scripts/check-baseline.json`. A page fails only if it gets worse, or a new page breaks the rule. When you fix backlog pages, run `python3 scripts/check-pages.py --update-baseline` to lock in the lower counts. Never raise a baseline count to make a check pass.

**Before a push, run `scripts/qa.sh`.** It runs `check-pages.py` and the one-screen test, then only the browser suites whose files changed against `origin/main`, one after another, on a copy of the site it starts on a free port. The commented map at the top of the script says which suite covers what, and `scripts/qa.sh --list` shows what it would run and why. Run `scripts/qa.sh --full` before a large release. The pre-push hook runs `scripts/qa.sh --fast` (the page check and the one-screen test). The nightly run (`com.jamespraise.wgnightlyqa`) runs every suite on `origin/main` and sends James the result, so it covers the rest. After the deploy, check one iPhone and one Android phone on the live site. The browser driver lives in `~/Library/Application Support/wg-qa/node_modules`; `qa.sh` sets `NODE_PATH` and installs it when missing.

## Pushing

- Deploy is a push to `main`: GitHub Actions runs the page check, then publishes to Pages. Cloudflare Pages, which serves the live site, builds the same push with `scripts/cf-build.sh`. Both deploys publish pages and assets only: `scripts/strip-working-files.sh` removes `CLAUDE.md`, `rules/`, `scripts/`, `README.md`, `LAUNCH-CHECKLIST.md` and `pricing.md` from what goes live (the GitHub workflow strips a copy, `scripts/cf-build.sh` strips its build folder), so none of them is public. `campaign.json` stays published, because the First 1,000 redirect reads it. Claude pushes `main` only with James's go for that push, because a push ships every commit on `main`, including other sessions' finished but unpushed work. Before asking, check the current branch and list every unpushed commit and whose it is.
- A change to logic driven by her data updates the vault's `Site & App Logic.md` in the same session. *(hard)*
- A change to what she sees or how she moves around reaches the vault's `07 - User Journeys, Navigation & Wireframes.md`, the `01 - Website Architecture & Build Plan.md` §4 templates and the Virality Plan through the weekly docs sweep (`com.jamespraise.wgdocsweep`, Sunday evening). *(hard)*
- After every push that adds a tool, game, quiz or result, wait for the deploy and run `python3 scripts/check-live-previews.py`. *(hard on James's machine)*

## Hard rules, one line each

The full wording of each is in the section's file.

**1. Analytics** (`rules/01-analytics.md`)

- GTM `GTM-KW443M88` loads in `<head>` on every page with its noscript iframe straight after `<body>`, GTM is the only tag loader, Lead fires only from `checkout-intent.js` and ViewContent only from GTM, and no event runs in two layers.
- Any page that loads `checkout-intent.js` starts `<head>` with the identity clean-up script (`window.__idq`).
- All six programs pay on the Bachs payment page in the same tab (never `bachs.js`), except a buyer whose last ad click was Meta within 7 days (a Meta `utm_source` with a paid `utm_medium`, kept in `wg_ad_click_v2`), who stays on Selar; `fbclid` never counts on its own.
- The `MOTHER` coupon is only for buyers of a motherhood program, never a Wife Material buyer, and a Complete Motherhood Journey owner is never offered the bundle again.

**2. Consent and privacy** (`rules/02-consent-privacy.md`)

- `consent-defaults.js` loads in `<head>` after the identity script and before GTM, every page loads the four consent files, and every footer carries "Privacy choices".
- Storage keys start with `wg_`, tools keep what she enters on her device only, a tool that saves says "Saved only on this phone. Nothing is sent to us.", and no saved date or entry goes to the dataLayer, a URL or a share line.

**3. SEO** (`rules/03-seo.md`)

- Every indexable page has a canonical equal to its clean URL, the full Open Graph and Twitter card set with `og:url` equal to the canonical and an `og:image` that exists, the three favicon links, exactly one `<h1>`, alt text on every image and `rel="noopener"` on new-tab links.
- `/go/` bridges, thank-you hubs, diaspora sales pages and `404` are `noindex, nofollow` and out of `sitemap.xml`, and `robots.txt` has no Disallow lines.
- Only `wg_release.py` edits `sitemap.xml`, on release day, and it lists every indexable page by clean URL with a `<lastmod>`.
- JSON-LD parses on every page and carries the types each page kind needs (guides, tools, Nigerian sales pages, the home page).
- Every guide and tool is carded on its stage index and every tool on `/tools/`, and every internal link and asset resolves.
- Every study page under `/insights/` keeps the first study's anatomy, its chart block, its CSV, PNG and PDF downloads, and its card on `/insights/`.
- A tool links back to every guide that links it, and every tool links a guide in its stage and its stage hub unless it is on `NO_GUIDE`.
- Every tool and guide has its own link preview card from `scripts/make-og.js`.
- Every quiz or checker result type has its link preview, its Status card and its result page, and the tool calls `wgShowResult` and carries `wg-result-share`.
- The five brand profiles are the same in every footer, in `twitter:site` (`@wgirlieshq`) and in the home page `sameAs`.
- Every `llms.txt` URL resolves, and no page carries hreflang.

**4. Page structure** (`rules/04-page-structure.md`)

- Sales pages and `/go/` bridges carry no site navigation, and program homes carry no program code and only the slim header.
- No cast member or stage guide appears on loss pages, the mental-health check-ins, the warning signs guide, written guides or shared result pages.
- Every cast image on the site is in both cast archives and their index (`scripts/check-cast-archive.py`, on James's machine).
- `/go/` bridges show no price, never link to Selar, link only to their own market's sales page and carry the legal links row.
- Nigerian sales pages show naira only and load `geo-redirect.js`, diaspora pages show dollars, and every sales page has `id="join"` and loads `checkout-intent.js`.
- Thank-you hubs write their `wg_<stage>_home` flag and carry the share block.
- Program homes carry no tool videos, reading always opens the web reader, and every tool and program home is in `assets/data/program-homes.json` (never edit between the `program-home` markers).
- Every resource page carries its `wg:share` line, `wg-rail.css`, `wg-article.js` after `wg-next.js`, and the stage program card.
- Every game and quiz shows one step at a time, and its playing area fits one phone screen (at most 770px tall at 390x844).
- Every printable tool loads `wg-print.css` for print and `wg-print.js`, has the "Print or save as PDF" button and has its QR code.

**5. Share copy** (`rules/05-share-copy.md`)

- `wg-share.js` renders the share row, and thank-you hub links point at the public program page, never the hub.
- A share line is in the sharer's voice, makes sense to a stranger, never reveals her stage, condition or purchase, and stays under 250 characters.

**6. Compliance** (`rules/06-compliance.md`)

- No review claim until a named clinician has signed.
- The banned trigger phrases appear nowhere except where a guide quotes a searched question in order to answer it.
- Honest urgency only: no countdowns, fake scarcity or guaranteed results.

**7. Brand and copy** (`rules/07-brand-copy.md`)

- Write "Wholesome Girlies" in full in all copy, never "WG".
- Say "assistant", never "bot", the price label is "early-bird", never "founding", and the six program names are locked.
- Every page's stage look is current (run `scripts/build-stage-look.py` after adding pages).
- Button spacing comes only from `--cta-above`, `--cta-below` and `--cta-stack`, and nothing puts a vertical margin on a button, a wrapper around buttons or the line under one.
- Every page loads `wg-arrows.js` and `wg-arrows.css`, and no link or card dropdown draws its own arrow or chevron.

**9. Operations** (`rules/09-operations.md`)

- Every inline script parses.
- A changed asset loads under a new `?v=` in every file that references it: mixed versions fail, and so does a changed asset still loaded under its version at git HEAD or at `origin/main`.
- Every new tool, game or quiz gets its tool short brief in the vault in the same session (James's machine).
- Games come first wherever games and tools share a list.
- Tool reels match their manifest and generator, and a tool changed since its short was filmed fails until the short or its fingerprint is refreshed.

**10. The app** (`rules/10-app.md`)

- A changed asset reaches the app only through its `?v=` bump.
- Every page carries the app tags and "Get the app" in the footer Explore list.
- Visible text never says "site", "website" or "browser" outside a `data-app-word` span.
- A tool that saves entries has its key in `APP_TOOLS`, and a storage key is never renamed without moving her entries across.
- The app's two games are Are You a Girl's Girl? then Is He Husband Material?, and `/app/` carries no tool videos.
- The manifest changes only with James's go, and every program home points at its own current `manifests/<slug>.webmanifest`.
- The install recording shows no personal data.
- `APP_DATA` is never stale, and there are no program codes anywhere.
- Every page ends on the tab bar and the footer rule.

**12. One next action** (`rules/12-one-next-action.md`)

- Every surface shows one main action chosen by her state in `assets/js/wg-next.js`, and no app surface shows a price.

Sections 8 (commerce) and 11 (accounts and The First 1,000) hold no hard rules; their rules are in their files.
