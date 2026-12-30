# ROBOTI RACING World Cup — installable public preview

Checkpoint: December 30, 2026.

The user reported that the participating Men’s Doubles athletes liked the World Cup
game and gave the green light to share it online. This is a **public playable
preview**, not an official FIL competition or a server-verified online championship.

## Player links and installation

- Short shareable URL: `https://roboti-game-live-production.up.railway.app/world-cup/`
  redirects to the established `/world-cup-family-beta/` game.
- In the World Cup home menu, tap **Install World Cup**.
- Android Chrome and Chrome/Edge desktop: native browser installation prompt
  when available. Otherwise, use the browser's Install app menu.
- iPhone Safari: Share > Add to Home Screen > Add. Opening the link inside
  a messaging app may require switching to Safari first.
- It installs with its own manifest ID/name: `ROBOTI RACING — World Cup Challenge`,
  start URL and strict `/world-cup-family-beta/` PWA scope. Christmas remains
  separately installed at `/app/`.
- The official ROBOTI logo PNG icons are reused **read-only** under a
  World Cup-specific URL. World Cup has its own vector browser favicon.
- Only a self-contained game page and public install assets are cached for
  offline play; network-only beta stats `POST /api/world-cup-beta/record` never
  enter the service-worker cache. Offline racing is possible after one online
  successful visit where supported; online statistics require connectivity.
- World Cup cache prefix is `roboti-worldcup-app-`. Updating or clearing it
  MUST NOT delete or alter Christmas `roboti-live-app-` caches.

## Competition identity and honest limits

- Organizer chooses one active Sigulda course. Players cannot change it.
- Men's Doubles is the official discipline wording; no official FIL
  authorization or official endorsement is implied by this app.
- Current public preview has a **local practice board only**; players'
  detailed race-line telemetry and personal best are on their devices.
- The owner private `/stats` World Cup tab records browser-reported visits,
  starts and finish summaries in independent `/data/world_cup_beta_stats.sqlite`.
  These are **not verified online championship results**.
- Holiday Christmas score SQLite, run history, public Top 50, installed app
  and independent Paddock Chat are unchanged.
- The preview is shareable but intentionally noindex while branding and an
  eventual official public championship format remain under development.

## Release verification / rollback

Check the new manifest, icon HTTP types, worker scope, Android/iPhone help,
mobile layout and offline racing. Verify the old Christmas HTML/app/manifest/
scores/private auth and unchanged persistent `/data` volume.
Backup branch `backup/pre-world-cup-install-2026-12-30`, based on
`5139552bbd2c1927c894fd5df5faa4c9eeb35d52`. Reverting the HTML and
server PWA routes must not touch the live SQLite volume or Christmas scores.

Tests live in `tests/world-cup-install.test.js`,
`tests/world-cup-install-browser.js` and preserved regression suite.
Real iPhone Safari installation still requires a user device check; Chrome
mobile emulation is not a substitute for testing Apple's actual install flow.
