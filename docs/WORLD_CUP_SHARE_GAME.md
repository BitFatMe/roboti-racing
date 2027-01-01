# ROBOTI RACING World Cup — Share Game button

Date: 2027-01-02. The owner now explicitly requests **Share Game** as a main
World Cup menu action, superseding an earlier decision to omit a share button.
Individual race-result sharing is deferred; **no telemetry, user nickname,
race-result or private stats** are included in the shared message.

## User experience

- World Cup Challenge main menu: **Share Game** / **Dalīties**, next to the
  existing **Install World Cup** button, **in the same row**. This keeps menu
  height constant after the recent Android safe-area repair.
- Phones and eligible browsers: `navigator.share({title,text,url})` opens
  the operating system's native share sheet, e.g. WhatsApp/Messenger/SMS.
  The user chooses where to send it; the game never sends it automatically.
- If Web Share API is unsupported or fails (except normal cancellation),
  copy the public link using the Clipboard API; fall back to document copy,
  then a selectable link prompt for very old browsers.
- Canceling native share does nothing—no copied link or false success message.
- The link is always a clean, fixed public **World Cup** share route
  `/world-cup/` on the current origin; never a player-specific URL.
  Existing public short redirect routes to the current World Cup game.
- Native EN/LV labels and feedback. Compact responsive layout preserves
  visible Start Race, global Top 50, Hall of Fame, Install, Graphics, end
  instructions and touch scroll on Samsung Android/iPhone.
- Share button can still work inside an installed app when native support is
  provided; if Install is hidden, Share fills its row rather than leaving a
  half-width empty space.
- Christmas game, Christmas app, original music/art, racing physics, APIs,
  scores, and analytics are untouched.

## Technical and safety

- Only World Cup `public/world-cup-family-beta/index.html` changes:
  additive CSS + HTML row + isolated `worldCupShareGameController` script.
  The existing inline gameplay, telemetry and install scripts are preserved
  byte-for-byte, as are embedded images and audio. No backend changes.
- World Cup's *scoped* service-worker cache increments from v04 to
  `roboti-worldcup-app-v05-20270102` for current installed PWA menu,
  with no caching of private API/chat content and no changes to Christmas PWA.
- Named pre-change backup:
  `backup/pre-worldcup-share-game-2027-01-02`
  at `ae4d715d288345b44111b527ebe7521aab788c83`.
- Test native and unsupported browser branches, English/Latvian wording,
  error fallback and cancellation. Verify 320px and 360px Android + 390px
  iPhone geometry and scroll, desktop and standalone install/offline tests,
  plus Christmas scores, World Cup leaderboard and Hall of Fame.
- The true Android/iOS OS share sheet requires a physical phone for
  final hardware testing; headless Chrome validates invocation and payload.
  Do not claim real OS-to-WhatsApp sharing was tested remotely.
- Do not use any fake results, users or share analytics POSTs in live app QA.

## Rollback

Return UI code to verified Git backup without restoring or replacing
persistent Railway /data volume, public results, private stats or Paddock Chat.
