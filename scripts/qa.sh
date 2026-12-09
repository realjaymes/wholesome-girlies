#!/usr/bin/env bash
# One command for the Wholesome Girlies checks. Rules: CLAUDE.md, "Checks before a push".
#
#   scripts/qa.sh          check-pages.py and test-one-screen.js, then only the suites whose files changed
#                          against origin/main (commits on this branch, staged, unstaged and new files)
#   scripts/qa.sh --fast   check-pages.py and test-one-screen.js only (the pre-push hook runs this)
#   scripts/qa.sh --full   every suite (the nightly run, and before a large release)
#   scripts/qa.sh --list   what it would run and why, without running anything
#
# Suites run one after another, never in parallel. Each prints its name, its time and PASS, FAIL or SKIP, then a
# summary; the exit code is 1 when any suite failed. A suite that cannot run here (no wrangler, no wg-pay) is a SKIP,
# never a silent pass.
#
# Environment:
#   WG_PORT       use the site already serving on this port (started on it with serve.py when nothing answers);
#                 without it, qa.sh starts serve.py on a free port and stops it at the end
#   WG_BASE_REF   compare against this ref instead of origin/main
#   WG_QA_DRIVER  the folder holding node_modules/puppeteer-core (default ~/Library/Application Support/wg-qa)
#   QA_LOG_DIR    keep each suite's full output there as <suite>.log (the nightly run sets it)
#   QA_SUITE_LIMIT  stop a suite that runs longer than this many seconds and count it as failed (default 2400)

set -u
ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "qa: run this inside the wholesome-girlies repo."; exit 2; }
cd "$ROOT" || exit 2

# ── The map ──────────────────────────────────────────────────────────────────────────────────────────────────────
# One line per suite: the suite, a regular expression matched against each changed path, and why it runs.
# check-pages.py and test-one-screen.js always run, so they are not listed. check-cast-archive.py is not listed
# either, because check-pages.py runs it on this Mac. @APP@ stands for every file that makes up the app (below).
# Every suite also runs when its own file changes, and the ones built on lib-wgtest.js list it.
# check-cta-spacing.js has two lines: a style or card change measures every page and every state, and a page
# change measures only the changed pages. Adding a suite is one line here (plus a case in run_one if it needs a
# server of its own).
APP='^(app/|sw\.js$|offline\.html$|manifest\.webmanifest$|manifests/|assets/js/(wg-app|wg-app-home|wg-ideas|wg-weeks|wg-next|wg-program-home|wg-stage-date|wg-random-game|wg-stage-picker|wg-account|wg-access|wg-consent|consent-defaults)\.js$|assets/data/(app-tools|games|program-homes|program-flags)\.json$|scripts/(add-app-tags|build-program-homes)\.py$)'
SAVED='(fertility/tools/(ovulation-calculator|period-tracker)|parenting/tools/(baby-name-explorer|baby-routine-planner|milestone-tracker|vaccination-tracker)|postpartum/tools/recovery-timeline-calculator|pregnancy/tools/(birth-plan-builder|due-date-calculator|week-by-week-tracker))\.html$'
CAPTURE='(fertility/tools/(ovulation-calculator|period-tracker)|parenting/tools/(milestone-tracker|vaccination-tracker)|postpartum/tools/recovery-timeline-calculator|pregnancy/tools/due-date-calculator)\.html$'
IFS= read -r -d '' MAP <<'EOF'
test-ideas.js                 @APP@                                                                                                    the app: stage check, storage notice, Continue in your stage, program home states, Spin
test-app.js                   @APP@                                                                                                    the app: service worker, app home, backup code, install offers, tab bar and footer
test-app-offline.js           @APP@|^tools/index\.html$                                                                                the app with a real dropped connection (the worker saves every tool /tools/ links)
test-saved-tools.js           ^assets/js/(wg-stage-date|wg-app)\.js$|^app/index\.html$|^assets/data/program-homes\.json$|@SAVED@        saved tools and stage dates
test-recommendations.js       ^lab/|^assets/js/(wg-next|wg-app|wg-app-home|wg-program-home|wg-reader|checkout-intent)\.js$|^assets/data/(program-homes|program-flags|program-games|games)\.json$|^programs/[^/]+/(thank-you|read)|^scripts/build-program-(homes|reader)\.py$|^app/   recommendations, next-step cards, MOTHER, finished games, the lab
test-name.js                  ^assets/js/(wg-app|wg-account|wg-app-home|wg-program-home|wg-result|wg-first1000-form)\.js$|^scripts/make-result-pages\.py$|/result/|^app/   her name, the greeting, the result share card
test-streak.js                ^assets/js/(wg-streak|wg-ideas|wg-weeks|wg-next|wg-app|wg-app-home|wg-reader)\.js$|^assets/data/(daily-cards|games)\.json$|^app/|^scripts/lib-wgtest\.js$   streaks, today's card, the milestone sheet
test-capture.js               ^assets/js/(wg-capture|wg-streak|wg-app|wg-app-home)\.js$|^assets/data/(games|push)\.json$|^sw\.js$|^app/|@CAPTURE@|^scripts/lib-wgtest\.js$   capture points, Add to my calendar, Web Push offer
test-remind-core.js           ^assets/js/wg-remind-core\.js$|^sw\.js$                                                                   the reminders rule book: which reminder falls on which day
test-remind.js                ^assets/js/(wg-remind|wg-remind-core|wg-settings|wg-capture|wg-stage-date|wg-app)\.js$|^assets/data/(news|push)\.json$|^sw\.js$|^app/|@CAPTURE@|^scripts/lib-wgtest\.js$   reminders, the popup, My settings, Privacy choices
test-sync.js                  ^assets/js/(wg-sync|wg-account|wg-access|wg-app|wg-settings)\.js$|^app/|^legal/|^scripts/lib-wgtest\.js$         entries kept in her account, the backup row in My settings
test-next.js                  ^assets/js/(wg-next|wg-app|wg-app-home|wg-streak|wg-program-home|wg-reader|wg-capture|wg-member-step|wg-signin|wg-first1000|checkout-intent)\.js$|^assets/data/program-flags\.json$|^programs/[^/]+/(thank-you|read)|^signin/|^app/|^scripts/build-program-homes\.py$|^scripts/lib-wgtest\.js$   one next action for every woman, no prices in the app
test-cap.js                   ^first/|^assets/(js|css)/wg-first1000|^assets/js/(wg-capture|wg-streak|wg-app-home|wg-next)\.js$|^campaign\.json$|^scripts/lib-wgtest\.js$   The First 1,000 cap, the full and no-count states
test-feedback.js              ^first/feedback|^assets/(js|css)/wg-first1000-feedback\.|^assets/js/(wg-access|wg-app-home)\.js$         the day 7 feedback page, end to end with a local wg-pay
test-gate.js                  ^functions/|^_routes\.json$|^assets/js/(wg-access|wg-order|wg-signin)\.js$|^signin/                       the sign-in gate on program pages (local wrangler pages dev)
test-campaign-redirect.mjs    ^functions/(_lib/campaign-redirect\.js|go/)|^campaign\.json$|^_routes\.json$|^_redirects$                the First 1,000 redirect switches
test-checkout-route.js        ^assets/js/(checkout-intent|geo-redirect)\.js$|^programs/[^/]+\.html$|^go/                                which checkout a buy button picks
check-cta-spacing.js          ^assets/css/|\.css$|^assets/js/(wg-app|wg-app-home|wg-streak|wg-capture|wg-next|wg-program-home|wg-reader|wg-first1000|wg-first1000-form|wg-first1000-feedback|wg-account|wg-signin|wg-random-game|wg-ideas|wg-order|wg-remind|wg-settings|wg-sync|checkout-intent)\.js$|^scripts/lib-wgtest\.js$   a button, card or sheet changed: every page and every state
check-cta-spacing.js:pages    \.html$                                                                                                  a page changed: button gaps on the changed pages
EOF
MAP=${MAP//@APP@/"$APP"}; MAP=${MAP//@SAVED@/"$SAVED"}; MAP=${MAP//@CAPTURE@/"$CAPTURE"}

MODE=changed
case "${1:-}" in
  --full) MODE=full ;; --fast) MODE=fast ;; --list) MODE=list ;; "") ;;
  -h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "qa: unknown option $1 (use --fast, --full or --list)"; exit 2 ;;
esac

# ── What changed ─────────────────────────────────────────────────────────────────────────────────────────────────
BASE_REF=${WG_BASE_REF:-origin/main}
changed_files() {
  local mb
  mb=$(git merge-base HEAD "$BASE_REF" 2>/dev/null) || { echo "qa: $BASE_REF not found; run git fetch." >&2; return 1; }
  { git diff --name-only "$mb" HEAD; git diff --name-only --cached; git diff --name-only; git ls-files --others --exclude-standard; } | sort -u | grep -v '^$'
}

# The address each changed .html page is served at (check-cta-spacing.js measures exactly these with WG_PAGES).
page_urls() {
  grep -E '\.html$' | grep -vE '^(lab/|_|scripts/|assets/|functions/|manifests/|branding-options|logo-options|offline\.html|404\.html)' \
    | sed -E 's#index\.html$##; s#\.html$##; s#^#/#' | sort -u
}

SELECTED=()     # suite names, in map order
WHY=()          # matching why line
add() { local s
  for s in "${SELECTED[@]:-}"; do [ "$s" = "$1" ] && return; done
  SELECTED+=("$1"); WHY+=("$2")
}

FILES=""
if [ "$MODE" = full ]; then
  while read -r suite rx why; do [ -n "$suite" ] && [ "$suite" != "check-cta-spacing.js:pages" ] && add "$suite" "$why"; done <<< "$MAP"
elif [ "$MODE" = changed ] || [ "$MODE" = list ]; then
  FILES=$(changed_files) || exit 2
  while read -r suite rx why; do
    [ -n "$suite" ] || continue
    rx="$rx|^scripts/${suite%%:*}\$"   # a change to the suite itself runs it
    hits=$(printf '%s\n' "$FILES" | grep -E "$rx" | head -3 | tr '\n' ' ')
    [ -n "$hits" ] && add "$suite" "$why (${hits% })"
  done <<< "$MAP"
  # The full CTA run covers the changed pages too.
  for s in "${SELECTED[@]:-}"; do
    if [ "$s" = "check-cta-spacing.js" ]; then
      NEW=(); NEWWHY=(); i=0
      for t in "${SELECTED[@]}"; do [ "$t" != "check-cta-spacing.js:pages" ] && { NEW+=("$t"); NEWWHY+=("${WHY[$i]}"); }; i=$((i+1)); done
      SELECTED=("${NEW[@]}"); WHY=("${NEWWHY[@]}")
    fi
  done
fi

if [ "$MODE" = list ]; then
  n=$(printf '%s\n' "$FILES" | grep -c .)
  echo "qa --list: $n file(s) changed against $BASE_REF."
  echo "  always  check-pages.py               the page rules"
  echo "  always  test-one-screen.js           every game and quiz fits one phone screen"
  i=0
  for s in "${SELECTED[@]:-}"; do [ -n "$s" ] && printf '  run     %-28s %s\n' "$s" "${WHY[$i]}"; i=$((i+1)); done
  [ ${#SELECTED[@]} -eq 0 ] || [ -z "${SELECTED[0]:-}" ] && echo "  (no other suite matches these files)"
  exit 0
fi

# ── The site, the driver and helpers ─────────────────────────────────────────────────────────────────────────────
TMPD=$(mktemp -d "${TMPDIR:-/tmp}/wg-qa.XXXXXX")
LOGDIR=${QA_LOG_DIR:-$TMPD}; mkdir -p "$LOGDIR"
PIDS=()
cleanup() { local p; for p in "${PIDS[@]:-}"; do [ -n "$p" ] && { pkill -TERM -P "$p" 2>/dev/null; kill "$p" 2>/dev/null; }; done; rm -rf "$TMPD"; }
trap cleanup EXIT
trap 'exit 130' INT TERM

free_port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()'; }
answers() { curl -s -o /dev/null --max-time 3 "$1"; }
wait_for() { local i; for i in $(seq 1 "${2:-40}"); do answers "$1" && return 0; sleep 0.5; done; return 1; }

# serve.py is gitignored, so a fresh worktree has none: copy the main checkout's.
ensure_serve() {
  [ -f serve.py ] && return 0
  local main; main=$(cd "$(git rev-parse --git-common-dir)/.." && pwd)
  [ -f "$main/serve.py" ] && cp "$main/serve.py" serve.py && return 0
  echo "qa: serve.py not found here or in $main."; return 1
}

start_site() {
  if [ -n "${WG_PORT:-}" ] && answers "http://localhost:$WG_PORT/"; then
    # Warn when the server on that port serves another folder (another worktree or the main checkout).
    if [ "$(curl -s "http://localhost:$WG_PORT/sw.js" | shasum | cut -c1-12)" != "$(shasum < sw.js | cut -c1-12)" ]; then
      echo "qa: WARNING, the site on :$WG_PORT serves a different sw.js from this folder, so it may be another checkout."
    fi
    echo "qa: using the site already on :$WG_PORT"; return 0
  fi
  ensure_serve || return 1
  WG_PORT=${WG_PORT:-$(free_port)}
  python3 serve.py "$WG_PORT" > "$TMPD/serve.log" 2>&1 & PIDS+=($!)
  wait_for "http://localhost:$WG_PORT/" || { echo "qa: serve.py did not start on :$WG_PORT"; cat "$TMPD/serve.log"; return 1; }
  echo "qa: started serve.py on :$WG_PORT for this run"
}

DRIVER=${WG_QA_DRIVER:-"$HOME/Library/Application Support/wg-qa"}
PUPPETEER_VERSION=24.10.0   # the version every suite is tested with; change it here and in the vault note together
ensure_driver() {
  if [ ! -f "$DRIVER/node_modules/puppeteer-core/package.json" ]; then
    echo "qa: installing puppeteer-core@$PUPPETEER_VERSION into $DRIVER"
    mkdir -p "$DRIVER" && npm i --prefix "$DRIVER" --save-exact --no-audit --no-fund "puppeteer-core@$PUPPETEER_VERSION" > "$TMPD/npm.log" 2>&1 \
      || { echo "qa: driver install failed:"; tail -5 "$TMPD/npm.log"; return 1; }
  fi
  export NODE_PATH="$DRIVER/node_modules${NODE_PATH:+:$NODE_PATH}"
}

# ── Running suites ───────────────────────────────────────────────────────────────────────────────────────────────
RESULTS=()   # "STATUS|suite|seconds|note"
FAILED=0; T0=$(date +%s)
record() { RESULTS+=("$1|$2|$3|$4"); printf '%-5s %-30s %5ss  %s\n' "$1" "$2" "$3" "$4"; }

# run NAME CMD...: runs a command with its output in LOGDIR/NAME.log, prints the result line and, on a failure,
# the last 25 lines of the output.
run() {
  local name=$1; shift
  local log="$LOGDIR/${name//[^A-Za-z0-9._-]/_}.log" t=$(date +%s) rc
  echo "..    $name"
  # A suite that hangs is stopped after QA_SUITE_LIMIT seconds (default 40 minutes) and counts as a failure, so one stuck
  # browser never holds up the suites after it or the nightly run.
  "$@" > "$log" 2>&1 & local pid=$!
  ( exec 2>/dev/null; sleep "${QA_SUITE_LIMIT:-2400}"; kill -TERM "$pid" 2>/dev/null; sleep 5; kill -KILL "$pid" 2>/dev/null ) & local dog=$!
  wait "$pid" 2>/dev/null; rc=$?
  { pkill -P "$dog"; kill "$dog"; wait "$dog"; } 2>/dev/null
  local secs=$(( $(date +%s) - t ))
  if [ $rc -ne 0 ] && [ "$secs" -ge "${QA_SUITE_LIMIT:-2400}" ]; then echo "qa: $name stopped after ${QA_SUITE_LIMIT:-2400}s without finishing" >> "$log"; fi
  # A suite that skips itself because nothing is serving exits 0; that is a SKIP, never a pass.
  if [ $rc -eq 0 ] && grep -qE '^(test-one-screen: skipped|check-cta-spacing: the site is not running)' "$log"; then
    record SKIP "$name" "$secs" "$(head -1 "$log" | cut -c1-110)"; return 0
  fi
  if [ $rc -eq 0 ]; then record PASS "$name" "$secs" ""; else
    FAILED=$((FAILED+1)); record FAIL "$name" "$secs" "exit $rc, output: $log"
    tail -25 "$log" | sed 's/^/      /'
  fi
}
skip() { record SKIP "$1" 0 "$2"; }

run_one() {
  local s=$1
  case "$s" in
    test-campaign-redirect.mjs) run "$s" node scripts/test-campaign-redirect.mjs ;;
    test-app-offline.js) run "$s" node scripts/test-app-offline.js ;;   # starts and stops its own copy of the site
    check-cta-spacing.js) run "$s" node scripts/check-cta-spacing.js ;;
    check-cta-spacing.js:pages)
      local urls; urls=$(printf '%s\n' "$FILES" | page_urls | paste -sd, -)
      if [ -z "$urls" ]; then skip "$s" "no served page changed"; else run "$s" env WG_PAGES="$urls" node scripts/check-cta-spacing.js; fi ;;
    test-gate.js) run_gate ;;
    test-feedback.js) run_feedback ;;
    *) run "$s" node "scripts/$s" ;;
  esac
}

# test-gate.js needs the Pages Functions running: wrangler pages dev with the test secret, on its own port.
run_gate() {
  command -v wrangler >/dev/null || { skip test-gate.js "wrangler is not installed"; return; }
  local p; p=$(free_port)
  wrangler pages dev . --binding GATE_SECRET=localtest --port "$p" > "$TMPD/gate.log" 2>&1 & local pid=$!; PIDS+=($pid)
  if wait_for "http://localhost:$p/" 120; then run test-gate.js env GATE_BASE="http://localhost:$p" node scripts/test-gate.js
  else FAILED=$((FAILED+1)); record FAIL test-gate.js 0 "wrangler pages dev did not start: $(tail -2 "$TMPD/gate.log" | tr '\n' ' ' | cut -c1-120)"; fi
  pkill -TERM -P "$pid" 2>/dev/null; kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null
}

# test-feedback.js needs a local wg-pay (~/Documents/wg-pay). It runs on its own throwaway database, with this run's
# site as its allowed origin, and with the Google Sheet address blanked, so a test claim never leaves the Mac.
run_feedback() {
  local pay="${WG_PAY_DIR:-$HOME/Documents/wg-pay}"
  [ -f "$pay/wrangler.toml" ] || { skip test-feedback.js "no wg-pay checkout at $pay"; return; }
  command -v wrangler >/dev/null || { skip test-feedback.js "wrangler is not installed"; return; }
  command -v sqlite3 >/dev/null || { skip test-feedback.js "sqlite3 is not installed"; return; }
  local p state="$TMPD/wg-pay-state"; p=$(free_port)
  ( cd "$pay" && wrangler d1 migrations apply wg-pay --local --persist-to "$state" ) > "$TMPD/pay-migrate.log" 2>&1 \
    || { FAILED=$((FAILED+1)); record FAIL test-feedback.js 0 "wg-pay migrations failed: $(tail -2 "$TMPD/pay-migrate.log" | tr '\n' ' ' | cut -c1-120)"; return; }
  ( cd "$pay" && exec wrangler dev --port "$p" --persist-to "$state" --var "ALLOWED_ORIGINS:http://localhost:$WG_PORT" \
      --var APPS_SCRIPT_URL: --var RESEND_API_KEY: --var BREVO_API_KEY: ) > "$TMPD/pay.log" 2>&1 & local pid=$!; PIDS+=($pid)
  if wait_for "http://localhost:$p/" 120; then
    run test-feedback.js env WG_API="http://localhost:$p" WG_PAY_STATE="$state" node scripts/test-feedback.js
  else FAILED=$((FAILED+1)); record FAIL test-feedback.js 0 "wg-pay dev did not start: $(tail -2 "$TMPD/pay.log" | tr '\n' ' ' | cut -c1-120)"; fi
  pkill -TERM -P "$pid" 2>/dev/null; kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null
}

echo "qa: $MODE level in $ROOT ($(git rev-parse --abbrev-ref HEAD) at $(git rev-parse --short HEAD))"
[ "$MODE" = changed ] && echo "qa: $(printf '%s\n' "$FILES" | grep -c .) file(s) changed against $BASE_REF"

run check-pages.py python3 scripts/check-pages.py
ensure_serve
start_site || { FAILED=$((FAILED+1)); record FAIL serve.py 0 "the local site did not start"; }
export WG_PORT
if ensure_driver; then
  run test-one-screen.js node scripts/test-one-screen.js
  if [ "$MODE" != fast ]; then for s in "${SELECTED[@]:-}"; do [ -n "$s" ] && run_one "$s"; done; fi
else
  FAILED=$((FAILED+1)); record FAIL puppeteer-core 0 "no browser driver, so no browser suite ran"
fi

# ── Summary ──────────────────────────────────────────────────────────────────────────────────────────────────────
P=0; F=0; S=0
echo; echo "== qa summary ($MODE level)"
for r in "${RESULTS[@]}"; do
  IFS='|' read -r st nm sec note <<< "$r"
  printf '%-5s %-30s %5ss  %s\n' "$st" "$nm" "$sec" "$note"
  case $st in PASS) P=$((P+1));; FAIL) F=$((F+1));; SKIP) S=$((S+1));; esac
done
echo "qa: $P passed, $F failed, $S skipped in $(( $(date +%s) - T0 ))s"
[ "$FAILED" -eq 0 ]
