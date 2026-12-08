# 2. Consent and privacy

Part of the Wholesome Girlies build rules. `CLAUDE.md` at the repo root holds every hard rule in one line, the push rule and the checks, and names the file for each area. When a rule here changes, update it here, in `CLAUDE.md` if it is a hard rule, in the check script and in the vault note that owns it.

- `consent-defaults.js` loads in `<head>` after the identity script and before GTM. Every page loads `cookieconsent.css`, `wg-consent.css`, `cookieconsent.umd.js`, and `wg-consent.js`, and its footer carries the "Privacy choices" link (`data-cc="show-preferencesModal"`). *(hard)*
- **No cookie notice opens on its own in the app.** On `/app/` in a browser tab and on every page inside the installed app (`WGConsent.appContext` in `consent-defaults.js`), the notice never pops up; "Privacy choices" in the footer opens it. There, remembering her entries on this device is on by default, and analytics and advertising stay off until she turns them on. `legal/privacy.html` says the same.
- Browser storage keys start with `wg_`, so the consent guard covers them. Tools compute on her device and keep what she enters on that device only, never on a server, and the privacy line on a tool that saves is "Saved only on this phone. Nothing is sent to us." *(hard)* No saved date or entry ever goes to the dataLayer, a URL or a share line.
- A shared link never carries her answers, dates, or results.
