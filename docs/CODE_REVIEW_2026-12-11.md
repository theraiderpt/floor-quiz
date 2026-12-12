# CX Quiz Code Review and Assessment

Date: 2026-12-11
Scope: Full repository review of `server/`, `public/`, `test/`, and dependency posture against `master` (`929c8d7`).

## Executive Summary

CX Quiz is a remarkably clean, disciplined, and well-tested codebase. Its single-process architecture, server-side scoring boundary, strict CSP, SQLite WAL persistence, self-hosted assets, and 286-check smoke suite cover most operational hazards well.

This review found no P0 data-loss or remote code execution vulnerabilities, but it identified **one high-severity dependency alert**, **one high-priority synchronous CPU DoS vector**, and several concrete correctness, resilience, and UX bugs that are straightforward to fix on this branch.

## Findings Summary

| ID | Severity | Area | Summary | Status on this branch |
|----|----------|------|---------|-----------------------|
| R1 | High | Dependencies | `npm audit --omit=dev` reports 3 high-severity DoS advisories in `engine.io` (<=6.6.12) and `ws` (8.0.0-8.22.2) | Documented for deploy (`npm audit fix`) |
| R2 | High | Security / DoS | Global `8mb` JSON body limit plus unbounded password length allows synchronous `scryptSync` event-loop stalls on login and invite routes | Fixed |
| R3 | Medium | Correctness | `Game.submitAnswer()` lacks a server-side deadline check (`questionEndsAt + 250ms`), so late answers during timer/early-close windows still score | Fixed |
| R4 | Medium | Security | Room PINs (`Rooms.newPin`) and self-paced session PINs (`Attempt.finish`) use `Math.random()` instead of `crypto.randomInt()` | Fixed |
| R5 | Medium | Correctness | Host question editor saves a blank numeric target as `0` because `Number("") === 0` is finite | Fixed |
| R6 | Medium | Correctness | JSON quiz import silently drops `slides` and `yt` media fields exported from the same app | Fixed |
| R7 | Medium | Reliability | `POST /api/quizzes` and `PUT /api/quizzes/:id` do not validate `categoryId`, causing uncaught SQLite foreign-key 500 errors on invalid ids | Fixed |
| R8 | Medium | Reliability | Kicking a player mid-question does not re-check `closeIfAllAnswered()` or update the host's answered count | Fixed |
| R9 | Low | Memory | `Rooms.close()` and `Rooms.sweep()` delete games without cleaning `this.playerIndex`; demo timeout holds finished game references for 30 min; `uploadUsage` never sweeps expired entries | Fixed |
| R10 | Low | Auth hygiene | `clearAuthCookie()` omits `; Secure` on HTTPS requests; `DELETE /api/admin/hosts/:id` does not disconnect live host sockets (unlike `disable`) | Fixed |
| R11 | Low | Client UX | `$("s-edit").hidden === true` shortcut guard is always false; `Sound.music` called unguarded; missing error handling on `saveQuiz`/`openLobby` and admin actions; Enter key ignored in email and confirm-password fields; self-paced play icon in library triggers an error alert | Fixed |
| R12 | Low | Data model | Open-text answers equal to `"Right"`, `"Wrong"`, or `"No answer"` collide with outcome sentinels in `statsByQuiz` and `questionBreakdown` | Noted (needs owner decision on log format) |
| R13 | Low | Ops / Maintainability | No scheduled DB/uploads backup cron; 1h static cache without cache-busting query strings; duplicated `confetti`/`SHAPES` helpers across `host.js`, `play.js`, `take.js` | Noted |

## Detailed Findings

### R1. High-Severity Dependency Advisories (`engine.io`, `ws`)
Running `npm audit --omit=dev` against the current lockfile reports 3 high-severity DoS vulnerabilities:
- `engine.io <= 6.6.12`: unhandled upgrade error DoS (`GHSA-v775-f652-7rv6`) and memory exhaustion DoS (`GHSA-c8pq-854x-25q2`).
- `ws 8.0.0 - 8.22.2`: memory exhaustion DoS via unbounded automatic pong responses (`GHSA-37g9-w4hg-h9qr`).

Because this is a live WebSocket server exposed to the public internet, updating `socket.io` / `engine.io` / `ws` via `npm audit fix` should be part of the next deploy (keeping the `better-sqlite3` `allowScripts` constraint from `HANDOVER.md` in mind).

### R2. Synchronous `scryptSync` DoS via Large JSON Bodies and Passwords
In `server/index.js`, `app.use(express.json({ limit: "8mb" }))` is mounted globally to accommodate base64 image uploads on `/api/uploads/image`. Every auth route (`/api/login`, `/api/admin/login`, `/api/invite/:token/complete`) inherits that 8 MB cap and passes `req.body.password` directly to synchronous `crypto.scryptSync`. A single request carrying a multi-megabyte password blocks the single Node.js event loop and freezes all active games.

**Fix implemented:**
- Set the global `express.json` limit to `512kb` and mount an `8mb` parser specifically on `/api/uploads/image`.
- Cap password inputs at 256 characters before `scryptSync` runs (returning `bad_login` on login, or a `400` validation error on invite completion).
- Validate decoded salt and hash lengths in `server/auth.js` (`verifyPassword`) before invoking `scryptSync`.

### R3. Missing Deadline Guard in `Game.submitAnswer()`
`Game.ask()` schedules `closeQuestion()` at `q.t * 1000 + 250`, but `submitAnswer()` only checks `this.phase === "question"`. If the event loop lags or a 600 ms `earlyClose` timer is pending, answers arriving after the deadline plus grace period are still accepted.

**Fix implemented:** Reject answers in `submitAnswer()` when `Date.now() > this.questionEndsAt + 250` with `{ error: "Too late.", code: "too_late" }`.

### R4. Non-Cryptographic PIN Generation
`Rooms.newPin()` in `server/game.js` and `Attempt.finish()` in `server/selfpaced.js` use `Math.random()`. While PINs are only 4 digits and rate-limited, using `crypto.randomInt(1000, 10000)` eliminates predictable PRNG sequences.

**Fix implemented:** Switched both sites to `crypto.randomInt(1000, 10000)`.

### R5. Blank Numeric Target Silently Saved as `0` in Host Editor
In `public/js/host.js`, saving a numeric question computes `const target = Number($("eTarget").value)` and checks `Number.isFinite(target)`. Because `Number("")` is `0`, leaving the field empty silently saves `0` as the correct answer.

**Fix implemented:** Check `!$("eTarget").value.trim()` first and prompt `host.enterNumber`.

### R6. JSON Import Drops Slides and YouTube Media
`parseImport()` in `public/js/host.js` preserves `img` when re-importing an exported quiz JSON, but discards `slides` and `yt`, causing silent data loss on round-trip export/import.

**Fix implemented:** Preserve valid `yt` IDs and `slides` upload arrays (as well as all supported themes) during JSON import.

### R7. Unvalidated `categoryId` Causes 500 Errors on Quiz Save
`POST /api/quizzes` and `PUT /api/quizzes/:id` pass `Number(req.body.categoryId)` straight into SQLite with `foreign_keys = ON`. A deleted or invalid category ID triggers an unhandled `SQLITE_CONSTRAINT_FOREIGNKEY` exception (HTTP 500) instead of a clean `400 cat_invalid`.

**Fix implemented:** Validate non-null `categoryId` against `store.categories.get()` on both endpoints.

### R8. Mid-Question Kick Does Not Re-Check Early Close
When a player disconnects mid-question, `server/index.js` calls `game.closeIfAllAnswered()`. When a host kicks a player (`host:kick`), `players` and `answers` are pruned, but neither the host's `answered` counter nor `closeIfAllAnswered()` is updated, leaving the room waiting on the full timer if the kicked player was the last one unanswered.

**Fix implemented:** Emit updated `answered` counts to `g.hostRoom` and invoke `g.closeIfAllAnswered()` during `host:kick` when `g.phase === "question"`.

### R9. Minor Memory and Timer Leaks
- `Rooms.close()` and `Rooms.sweep()` deleted games from `this.games` without removing matching entries from `this.playerIndex` (unlike `Rooms.remove()`).
- The 30-minute auto-end timeout on `/api/demo/start` was never cleared when a demo finished early or was replaced.
- `uploadUsage` in `server/index.js` never swept expired host quota buckets.

**Fix implemented:** `Rooms.close()` and `Rooms.sweep()` delegate cleanup to `Rooms.remove()`; demo auto-end timeout is tracked and cleared on finish/replace; `uploadUsage` sweeps expired entries periodically.

### R10. Cookie and Host-Delete Consistency
- `clearAuthCookie()` omitted `; Secure` when `req.secure` was true, unlike `setAuthCookie()`.
- `DELETE /api/admin/hosts/:id` did not disconnect active host sockets immediately, unlike `PATCH` with `status: "disabled"`.

**Fix implemented:** `clearAuthCookie(req, res)` mirrors `Secure`, and host deletion disconnects active host sockets.

### R11. Client-Side Reliability and UX Polish
- In `public/js/host.js`, `$("s-edit").hidden === true` in the formatting keyboard shortcut listener is always `false` because screens toggle `.on` instead of `hidden`. Changed to `!$("s-edit").classList.contains("on")`.
- Guarded `Sound.music?.(...)` and `Sound.play?.(...)` in `host.js` against stale client caches.
- Added `try/catch` error alerts around `saveQuiz`, `openLobby`, `libSample`, `deleteQuiz` in `host.js` and mutation handlers in `admin.js`.
- Added Enter-key submission on `#jEmail` (`play.js`), `#tEmail` (`take.js`), and `#pw2` (`invite.js`).
- In the host library (`host.js`), self-paced quizzes now show a self-paced badge and open setup/share on the primary action instead of throwing a "quiz is self-paced" alert.
- On the phone join screen (`play.js`), returning players with a saved avatar start with the avatar builder collapsed so the Join button stays above the fold on 380x700 screens, while first-time visitors still see it open.

### R12. Open-Text Sentinel Collision (Deferred for Owner Decision)
`logEntry()` stores free-text answers as raw strings alongside `"Right"`, `"Wrong"`, and `"No answer"`. If a player types literally `"Right"` in an open-text discussion question, `statsByQuiz` and `questionBreakdown` treat that cell as a scored right answer. Fixing this cleanly requires prefixing or structuring text entries in `answers_json` (a data-format change), so it is flagged here rather than altered unilaterally.

### R13. Operational and Structural Notes (Deferred)
- **Backups:** Install a daily backup job (using `better-sqlite3`'s `.backup()` API since `sqlite3` CLI is not installed) covering `/var/lib/floor-quiz/floor-quiz.db` and `uploads/` with 14-day rotation.
- **Cache busting:** Production serves static assets with `maxAge: "1h"` and no version parameter. Adding a boot-time or version query string (`?v=...`) would prevent mixed old/new JS after deploys.
- **Shared client helpers:** `confetti()` and `SHAPES`/`shapeTag()` are duplicated across `host.js`, `play.js`, and `take.js`. Extracting a tiny `public/js/ui.js` would keep them in one place if more shared widgets are added later.
