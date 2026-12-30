# ROBOTI RACING private statistics — edition and event separation

Status: family-beta candidate, 2026-12-30. Not an official competition scoreboard.

## Owner view

Open existing password-protected `/stats` and choose Christmas Challenge or World Cup Challenge.
World Cup's event selector lists organizers' known events. Sigulda Family Beta V0.6
is the first event (`sigulda-preseason-prototype-01`). Selecting a future event does
not mix data from other tracks or editions. The same owner Basic Auth policy protects
every World Cup stats endpoint.

World Cup sections: page opens, approximate tab sessions, race starts, finished
test races, number of nicknames, fastest test finish; latest finishes with per-nickname
best and run count; devices and browser/app methods; daily activity; per-event
personal-best ranking; 200-per-page history with name search and sort.

## How data is stored

Christmas stays in its original `scores.sqlite`. A separate file,
`world_cup_beta_stats.sqlite`, is added inside the existing persistent /data
mount. New World Cup activity and finishes are recorded only in this new file.
No existing Christmas table is altered or copied. No artificial race is submitted
to the public scoreboard. There is no World Cup public online leaderboard.

The World Cup browser reports `visit`, `start`, and `finish` to the dedicated
`POST /api/world-cup-beta/record` endpoint. Finishes include the test nickname,
millisecond time, points, stars, gifts, bumps and core race summaries. Duplicate
run IDs and event IDs are ignored. Input and rates are bounded. Device is inferred
at the server from the general browser family; no raw user agent or IP is stored
in the database. Session is a random per-tab token. No detailed sample-by-sample
racing line or speed chart is uploaded.

Browser-reported runs are unverified, so the owner dashboard labels them
practice/test results, **not official records**. Full telemetry and the player's
practice leaderboard remain on that device. A disabled network connection may
result in missed private statistics even though local racing still works.
No historic V0.6 results prior to this recorder can be reconstructed.

## Future tracks and events

Each future official/test track must have its own immutable event identifier and
track-version reference. Add it to the allowlisted event catalog and use the exact
ID in the matching game build. Never reuse Sigulda's ID for a differently
configured competition. A future backend may need its own volume/service with
accounts and validation before official online results are considered.

## Deployment and rollback

Production URL: `https://roboti-game-live-production.up.railway.app/stats`.
Beta game URL: `https://roboti-game-live-production.up.railway.app/world-cup-family-beta/`.
The new stats feature does not alter Christmas gameplay or records. This beta
currently shares the existing Railway web service because the account hit the
resource-provisioning limit for a new service, but not the scores database file.
Before the code change, the tested production head was
`98cebe6e56ba0377a053d7f1963bed50d14218bd`.
Backup branch: `backup/pre-world-cup-stats-tabs-2026-12-30`.
A code rollback must leave both SQLite files and the /data volume untouched;
never delete the newly added file just to revert dashboard behavior.
