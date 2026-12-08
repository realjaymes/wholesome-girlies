# 5. Share copy

Part of the Wholesome Girlies build rules. `CLAUDE.md` at the repo root holds every hard rule in one line, the push rule and the checks, and names the file for each area. When a rule here changes, update it here, in `CLAUDE.md` if it is a hard rule, in the check script and in the vault note that owns it.

- `assets/js/wg-share.js` renders the icon row (WhatsApp, X, Facebook, Threads, LinkedIn, Instagram, copy link) from a `<div class="wg-share">` with `data-share-path`, `data-share-text`, and optional `data-share-size="sm"` and `data-share-align="center"`. Thank-you hub links point at the public program page, never the hub. *(hard)*
- The share line is written in the sharer's voice and must make sense to a stranger who sees it cold on WhatsApp or X. It never reveals her own stage, condition, or purchase. It stays under 250 characters so it fits X with the link (X counts any link as 23). *(hard: present, under 250)*
- `<meta name="wg:share-label">` sets a softer prompt on loss pages and private trackers.
