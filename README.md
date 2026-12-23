# ROBOTI RACING — Christmas Challenge

The approved V17 Christmas game with a shared family leaderboard.

## Run

Node.js 22+ is required. Run `npm start` and visit `http://localhost:3000`.

## Railway

Deploy the repository as a Node service. Mount a persistent volume at `/data` and set `SCORE_DB_DIR=/data`. The server creates the SQLite database on the volume. Railway's health check is `/api/health`.

## Scoring

The best finished time (to hundredths) ranks first. Bonus score breaks ties, then fewer collisions. Only the player's best finish is retained; names are case-insensitive. Results are shared across devices and the server is the authority.

This is a friendly family competition, not a cheat-proof competitive service: players don't have accounts and submissions can be forged. Older V17 local-only records do not automatically import.

## Safety

V17 front page, approved characters, sprites, soundtrack, styles and physics are retained. The source game remains frozen separately. There is no ghost racer or share button.
