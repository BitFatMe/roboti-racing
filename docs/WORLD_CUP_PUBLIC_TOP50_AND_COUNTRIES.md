# ROBOTI RACING World Cup — Global Top 50 and Country Statistics

Status: 2026-12-30 **candidate**, not verified release until deployment succeeds.

## Approved product decision

The user explicitly approved an online World Cup leaderboard like Christmas and
asked for the same country-by-country reporting available in Christmas statistics.

World Cup Sigulda (Men's Doubles) is one organizer-selected event track.
The global board exposes one personal best per nickname (case-insensitive),
with up to Top 50. 0.001 s time first; points break ties; fewer bumps break
further ties. Refresh on page open and after a reported finish.
Every future World Cup track must receive a new immutable event ID.
Christmas and World Cup never share score tables, history, player identities or
world-specific ranking data.

## Public score eligibility

New World Cup POST `/api/world-cup-beta/record` creates a random opaque
server-issued one-use start ticket at a real `start` event (includes event ID,
random tab session, server time). A later finish can join the public scoreboard
only if it presents the correct ticket and event/session; the ticket is unspent,
the start is 10 seconds or older, not beyond an hour, and client racing time
does not exceed server wall elapsed by an implausible amount.
Uploads are size/field validated, request-rate limited and idempotently stored.
This is **basic abuse resistance, not cheat-proof server-authoritative physics**;
guest nicknames can be impersonated and browser result data can be manipulated.

The board is read-only `GET /api/world-cup/leaderboard?event=...`.
It contains only results from the dedicated `wc_public_finishes` table,
not old family beta private finished-race records. Existing private practice
runs remain intact and visible only in the password-protected owner dashboard.
Offline races remain local practice runs with telemetry. Successful online
races may retry failed uploads briefly with their issued ticket.
Do not retroactively mark private test runs public or fabricate past results.

## Country-only owner analytics

New additive `country` columns in the independent
`/data/world_cup_beta_stats.sqlite` DB's event/activity/finish records
reuse the existing Christmas country-only local GeoIP lookup. No raw IPs
are stored, and no third-party geo service is called. Historic entries get
`ZZ` (Unknown), not guesses; new country-specific visits, sessions,
starts and finishes are summarized per event and Latvia-date, displayed in
the owner `/stats?edition=worldcup` Country table with period filter.
VPN and provider routing can make country approximate.

The owner also sees **public Top 50** distinctly from its
**all-runs private history**, and can continue inspecting every finish,
device and browser/app breakdown. The public World Cup scoreboard
does not expose player IPs, sessions, race tokens, or detailed telemetry.
Personal racing-line and speed-trace telemetry remain on each device.

## Christmas and hosting boundaries

- Original Christmas `scores.sqlite`, Top 50, records and app are untouched.
- World Cup tables live only in its preexisting independent SQLite file on
  the *same persistent Railway /data volume*; no volume deletion/restoration.
- Paddock Chat's independent service/database is untouched.
- World Cup PWA service worker cache version changed to
  `roboti-worldcup-app-v02-20261230` to replace cached local-only
  World Cup HTML. Service-worker scope remains only `/world-cup-family-beta/`.
- Event is not an official FIL racing competition or verified athlete identity.
- Before launch, rollback code is at
  `backup/pre-world-cup-global-board-country-2026-12-30`
  from main `0b38d9af2b443821ef42e87a88a9eb2644c4f10d`.
  Code rollback must preserve every SQLite volume and newly added table.

## QA gate

Use `tests/world-cup-global-online.test.js`,
`tests/world-cup-online-browser.js`, original Christmas history and
Top 50 regression tests, local browser/mobile PWA and private dashboard
layout checks. Never post synthetic results to production.
After actual Railway deployment: check HTTPS global GET (empty or real only);
public browser results; Christmas scores and persistent volume; private owner
authenticated World Cup country/Top 50 widgets; mobile install and offline play.
