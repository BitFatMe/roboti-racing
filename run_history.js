'use strict';
// Completed race attempts are independent of each player's public personal best.
// A stable client-side ID makes offline retries idempotent and keeps every distinct run.
module.exports = function createRunHistory(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS race_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL UNIQUE,
      name_key TEXT NOT NULL,
      name TEXT NOT NULL,
      -- NULL for historical rows that predate source reporting. Never guess.
      surface TEXT CHECK(surface IN ('app','web')),
      -- Store a coarse category only; never save the full User-Agent or hardware ID.
      platform TEXT CHECK(platform IN ('android','iphone','ipad','windows','mac','linux','other','unknown')),
      time_cs INTEGER NOT NULL,
      score INTEGER NOT NULL,
      stars INTEGER NOT NULL DEFAULT 0,
      gifts INTEGER NOT NULL DEFAULT 0,
      bumps INTEGER NOT NULL DEFAULT 0,
      perfect_turns INTEGER NOT NULL DEFAULT 0,
      near_misses INTEGER NOT NULL DEFAULT 0,
      peak_kmh INTEGER NOT NULL DEFAULT 0,
      clean_seconds REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_race_attempt_fastest ON race_attempts(time_cs ASC,score DESC,bumps ASC,id ASC);
    CREATE INDEX IF NOT EXISTS idx_race_attempt_player_recent ON race_attempts(name_key,id DESC);
  `);
  if(!db.prepare('PRAGMA table_info(race_attempts)').all().some(col=>col.name==='time_ms'))
    db.exec('ALTER TABLE race_attempts ADD COLUMN time_ms INTEGER');
  if(!db.prepare('PRAGMA table_info(race_attempts)').all().some(col=>col.name==='surface'))
    db.exec("ALTER TABLE race_attempts ADD COLUMN surface TEXT CHECK(surface IN ('app','web'))");
  // Historical records remain NULL rather than inventing the player's platform.
  if(!db.prepare('PRAGMA table_info(race_attempts)').all().some(col=>col.name==='platform'))
    db.exec("ALTER TABLE race_attempts ADD COLUMN platform TEXT CHECK(platform IN ('android','iphone','ipad','windows','mac','linux','other','unknown'))");
  const insert = db.prepare(`
    INSERT OR IGNORE INTO race_attempts
      (run_id,name_key,name,surface,platform,time_cs,time_ms,score,stars,gifts,bumps,perfect_turns,near_misses,peak_kmh,clean_seconds)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  function record(run, updatePersonalBest) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const fresh = insert.run(run.runId,run.key,run.name,run.surface,run.platform,run.timeCs,run.timeMs,run.score,run.stars,run.gifts,
        run.bumps,run.perfectTurns,run.nearMisses,run.peakKmh,run.cleanSeconds).changes === 1;
      if (fresh) updatePersonalBest();
      db.exec('COMMIT');
      return fresh;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return {record};
};
