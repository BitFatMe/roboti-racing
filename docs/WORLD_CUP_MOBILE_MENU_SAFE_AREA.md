# ROBOTI RACING World Cup — Android navigation bar / short phone menu fix

Date: 2026-12-31.
User supplied a Samsung Android screenshot showing the World Cup home-menu
Graphics control cut off at the bottom by the system navigation bar.

## Root cause and approved adjustment
The World Cup menu fills a fixed 100dvh gameplay shell. The menu's old
space-between layout and auto top margin on .menuBottom created a large
unused gap between the logo/subtitle and Sigulda's event panel, pushing
secondary controls below the visible phone area. Android's system navigation
bar can make the final part harder to reach (insets may be reported as zero).

Fix is restricted to *World Cup phone menu CSS*:
- Mobile width up to 600px: menu uses justify-content:flex-start, a reduced
  yet readable logo/banner and a 31–74px art gap adjusted by dynamic height.
  All menu sections are flex-shrink:0 to avoid inaccessible compressed actions.
- #menu itself scrolls vertically (momentum on iOS) with overscroll containment.
  Bottom padding uses 43px plus env(safe-area-inset-bottom) even if an Android
  browser reports zero safe-area inset. Scroll padding provides further clearance.
- Start Race remains green and prominent with an accessible target; name input,
  Sigulda event details, global Top 50, bilingual options, Hall of Fame, Install,
  local best preview, Graphics and game instructions remain present and usable.
- Shorter 700px or less screens compact only the mobile header/spacing/buttons;
  desktop presentation is unchanged.
- The HTML gameplay JavaScript, racing physics, sound/chorus, original art,
  approved sled and all database/API behavior remain byte-for-byte unchanged.
- World Cup PWA worker cache is bumped from v03 to v04 *only in the
  /world-cup-family-beta/ scope*, to replace stale installed menu HTML.
  Christmas /app/ service worker/caches, chat and persistent storage untouched.

## Verification
Source SHA compared from production main at 64f3a90fae8e7d317d5a3ad8c52707c8c00f5fc5.
Backup ref: backup/pre-worldcup-mobile-menu-2026-12-31 (same SHA).
GitHub Actions run 52876401770 fully green:
- Node inline script/PWA/server/Christmas history/regression checks.
- Real Chrome browser mobile 360×760, short Android 360×640, iPhone 390×780,
  tiny 320×568, and desktop 1120×850.
- Confirmed Start Race initially visible, scrollability when required,
  43px safe-area bottom clearance, Graphics fully reachable by touch,
  Hall of Fame navigation, no horizontal overflow or JavaScript errors.
- Existing World Cup PWA install/offline and Hall desktop/iPhone tests pass.
- Screenshot artifacts reviewed at all phone sizes, including 320×568.
- No synthetic race result was submitted to production.

Live Android system UI still merits a real-device QA check; browser emulation
does not emulate every vendor's system navigation overlay.
Rollback: revert source changes, preserve existing /data score volume,
World Cup/Christmas history and independent Paddock Chat service.
