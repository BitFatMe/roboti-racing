# ROBOTI RACING — Hall of Fame and 2026/27 Championship

Product approval: 2026-12-31. The user wants permanent historic podiums and Top 50
for the Christmas 2026 edition and each World Cup track, and a cross-event World
Cup championship using FIL luge scoring, explicitly **not Formula 1 points**.

## Current release design

- World Cup menu → **Hall of Fame · Championship**.
- History page `/world-cup-family-beta/history.html`; short redirect `/history/`.
  Bilingual EN/LV, desktop and iPhone-sized layout.
- Christmas Challenge 2026: **read-only snapshot** of the existing Christmas
  global Top 50 at the first successful Hall installation. Stored once and
  never replaced by subsequent deployments. Existing Christmas game, Top 50,
  player histories and SQLite records remain unchanged and continue working.
  Legacy hundredth-second entries stay displayed with **two** decimals;
  genuine newer millisecond entries show **three**, with no invented precision.
- World Cup Sigulda: its **live** global Top 50 and projected FIL points show in
  the Hall. Its immutable underlying event ID remains
  `sigulda-preseason-prototype-01` to preserve current records.
- Future tracks are scheduled first; their own event IDs, podiums and results
  stay separate. Only one event can be active when the organizer transitions
  through the guarded finalize operation.
- On **finalizing** an event (not each attempt!), every unique nickname's
  fastest eligible public result is snapshotted. FIL points are assigned
  once by its final event placement, and those points sum across completed
  World Cup events in the 2026/27 championship.
- The owner-only `POST /api/stats/world-cup/finalize` requires existing Basic
  Auth, explicit confirmation text `FINALIZE <event-id>`, and a next published
  event in the allowlisted event catalog. While Sigulda is the only
  configured race, **it cannot be finalized accidentally**. No owner button
  is exposed until the next event is prepared. This is intentionally a gated
  transition workflow rather than automatic day/time closure.
- Once the next track is ready, implement its public gameplay route, add its
  event metadata and start ticket ID before finalizing Sigulda. The old
  Sigulda game must then be removed from active public racing or placed in
  explicitly non-submitting practice mode. Never change event identity
  merely by renaming the track shown to players.

## FIL 2026 official artificial-track point scale

FIL *International Luge Regulations — Artificial Track*, 2026 edition, §3.10.1:
https://www.fil-luge.org/cdn/uploads/iro-2026-at-eng-website-15102026.pdf

Places 1–15: 100, 85, 70, 60, 55, 50, 46, 42, 39, 36, 34, 32, 30, 28, 26.
Places 16–40: 25 down to 1. Places 41+: 1.
The overall World Cup ranking sums each completed event's points (§3.10.7).
Christmas 2026 is preserved in history but **never** awards World Cup points.

Player-facing racing time remains the first ranking factor; score then bumps
break equal times within this ROBOTI game. Arcade gift/star points are *not*
FIL championship points. Player nicknames currently are unverified and
case-folded, so championship identity is recreational and vulnerable to
nickname impersonation. Introduce stable racer/team identities before
official prizes, serious competition or verified athlete standings.

## Persistence and preservation

Only additive archive and championship tables are created in the EXISTING
independent World Cup database file `/data/world_cup_beta_stats.sqlite`:
`rr_hof_events`, `rr_hof_results`, plus indices. No drops, destructive
migrations or score rewrites. The original `/data/scores.sqlite` Christmas
database is read-only for snapshot creation. Paddock Chat's separate storage
and hosting are untouched.

The World Cup service-worker cache is upgraded to the v03 family and
precaches the Hall page shell while **never** caching admin stats or API
responses. Offline racing remains; Hall data requires an online connection.
The original Christmas `/app/` PWA scope/cache is untouched.

## Tests and safe rollout

- FIL points, including positions 1, 15, 16, 40 and 41+.
- Immutable Christmas snapshots after server/module restart.
- Exact preservation of original 2-decimal and true 3-decimal display.
- Event/order isolation and scheduled→active→archived transition.
- Championship sums once per distinct nickname per event, idempotent finalization.
- 55-player simulated event awards FIL points beyond the public Top 50.
- Real temp-SQLite HTTP server: owner authentication, no premature closing,
  public Hall API, untouched Christmas leaderboard.
- Desktop/iPhone-sized browser view, historic podium, EN/LV, FIL score panel,
  PWA/navigation and existing World Cup install/offline behavior.

Production backup branch:
`backup/pre-hall-of-fame-fil-points-2026-12-31`, base main
`450103c705afc346b8034e1b59bb2a9f318e4a4e`.

Rollback: revert code through normal reviewed Git commit, **never** reset,
remove, overwrite or restore live SQLite data/volumes as part of routine
rollback. Preserve the Hall snapshot/season tables even if the UI is disabled.
