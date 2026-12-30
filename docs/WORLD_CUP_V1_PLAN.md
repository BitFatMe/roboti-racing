# ROBOTI RACING — World Cup Challenge

**Stage 0.1: Sigulda playable prototype (2026-12-30)**

This is an isolated development experiment, NOT a public World Cup competition or an
official FIL product. The frozen Christmas game continues at `/` and `/app/`.

## Settled decisions from the player/organizer

- Keep the original Christmas edition, scores, run history, app and Paddock Chat working.
- The player does not choose a track. The organizers configure ONE active event/track for everybody.
- Show the active event's venue/name as informational display, not a selector.
- Keep events, tracks, seasons and records separate; do not merge World Cup times into Christmas history.
- Fastest real elapsed time in milliseconds is the primary ranking criterion.
- Make the future edition bilingual in English and Latvian.
- Retain the proven responsive controls, audio safeguards, mobile optimization and fun-to-drive physics.
- Future visual goal: genuine doubles luge sled and professional sports clothing with cute painterly characters, NOT Christmas elves.

## What this branch actually contains

- Independent `public/world-cup/index.html`, with reused Christmas game core from the
  earlier isolated Track Lab. Temporary character/Christmas scenery assets remain **placeholders**.
- A fixed Sigulda-inspired prototype course selected by `ACTIVE_WORLD_CUP_EVENT`.
  Altenberg- and Oberhof-inspired course definitions are present but NOT selectable by players.
  The courses are fictitious gameplay layouts, not measured geographic reconstructions.
- English/Latvian **menu/event card only** at this stage (not a false promise of full UI translation).
- **Local practice only:** event-specific `localStorage` keys for personal leaderboard.
  All online score, telemetry and presence submission functions are disabled in this
  prototype. No installed PWA integration. No production records writes.
- Private development-branch route `/world-cup/`. Do not merge this route into
  production without approval, security and event-scoring review.
- The player controls, underlying collisions and timing core are still the older
  Christmas gameplay. This is a safe foundation, not a polished World Cup release.

## Next stages (need visual/design approval before drawing new official-looking art)

1. **Visual concept** — approve the cartoon athletes' winter racing suits,
   professional doubles sled shape, ice channel, start house, banks, crowds and banners.
   Do not use any FIL or sponsor marks without permission.
2. **Track feel** — review Sigulda-inspired curve shapes, braking, wall contacts,
   racing line skill and the plausibility/fun of the doubles sled physics.
3. **Event engine** — server-authoritative active event with immutable ID,
   track version, opening/closing times, per-event leaderboards, rule snapshot,
   event/season archive, protected operator controls and rate-limited scores.
4. **Gameplay mode** — decide whether to retain fastest single run or adopt
   a 2-run combined result inspired by World Cup competitions.
5. **Full EN/LV** — strings for menus, pickups, race notifications, results,
   standings, error messages and accessibility.
6. **Independent PWA and chat integration** — scope/cache and identities isolated,
   modern iPhone/Android installation tests, public fan-scale privacy/moderation.
7. **Release** — separate Railway service + fresh persistent volume, safe backout,
   no change to the live Christmas game.

## Safety, version and fairness

- Branch base: 57f5359919da66a0fab84f40bdc17f7e9476c130
- Pre-change backup ref: `backup/pre-world-cup-v1-2026-12-30`.
- Never allow a track selector on a public competition client.
- Never submit practice runs to existing `/api/scores`.
- Do not silently use two decimal places to represent legacy milliseconds.
- No production code, SQL tables, records, app or chat content changed by
  creating this branch.
