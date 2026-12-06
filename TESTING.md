# Testing

## How to run
```bash
npm test            # Vitest unit + integration (jsdom / node + fake-indexeddb)
npm run build       # strict type-check + production build (required before e2e)
npm run e2e         # Playwright against `vite preview` (Chromium)
```
Fixtures for E2E are generated deterministically by `node e2e/fixtures/make-fixtures.mjs` (committed outputs: logo.png, subject.png, prop.png, tone.wav — stereo, 22.05 kHz, left channel fading in and right channel fading out so reversal and channel order are detectable).

## Latest results (2026-12-06)

### Unit & integration — 92 passed (12 files)
- `engines/image/__tests__/effects.test.ts` — geometry (mirror, 180°, 90° rotate with expansion, crop, zoom, homography, perspective), blur/pixelate (variance checks; slider changes output), colour effects, masks (polygon, brush, subtract, invert), selective effects, hide, erase, effect ordering, disabled effects / original untouched, all 25 effect types execute, auto cutout, manual mask subtract, silhouette + outline.
- `engines/audio/__tests__/audio.test.ts` — per-channel reversal without channel swap, ranged reversal, trim, delete, gain (dB), fades, speed, loop, ordered op pipeline with disabled op, WAV header validity and round trip.
- `engines/geography/__tests__/geo.test.ts` — dataset coverage/uniqueness, search by name/alias/code, real & symmetric adjacency, no-border countries (incl. corrected Sri Lanka), status classification, metadata↔geometry linkage, multipolygon island filtering (France keeps Corsica, drops overseas parts).
- `utils/answers.test.ts` — answer normalisation, alternatives, alias dedupe.
- `db/__tests__/repositories.test.ts` — all 13 game types persist, validation rejects mismatched content, versioning + conflict detection, revisions + restore, duplicate/archive/restore/delete, filtering, asset dedupe + reference protection + shared media kept on delete, built-in templates for all modes, template application without mutation, user templates, audio templates, collections, quiz/round building + moving + duplicating + multi-quiz membership, ZIP round trip into a clean DB, tampered/malformed package rejection.
- `features/presentation/scoring.test.ts` — multiplier, first-correct bonus, negative marking, idempotent marking, undo, competition ranking with ties.
- `engines/geography/__tests__/generator.test.ts` — seeded determinism, no repeats, region and UN-member filters, difficulty ordering by area, neighbour rounds only with real neighbours, mixed-mode cycling, generated questions validate and hints never contain the answer.
- `games/health.test.ts` — unfinished questions, missing media, answer giveaways, unreversed songs, duplicate answers, clean country question.
- `features/round-builder/demo.test.ts` — demo quiz: 7 non-empty rounds, 7 game modes, zero health-check errors.
- `features/presentation/reveal.test.ts` — slide order for all three reveal modes, numbering kept in the run-through, answer withheld on ask slides even with a forced host state, Space skips the reveal while asking and reveals during the run-through.
- `db/__tests__/performance.test.ts` — 10,000 questions: load summaries ≈ 50 ms, search+filter+sort ≈ 8 ms.
- `features/presentation/model.test.ts` — slide building, answer/aliases/notes/unrevealed hints absent from public state before reveal, present after, reveal-animation selection, Space action sequence.

### End-to-end (Playwright, Chromium) — 28 passed, 2 skipped (manual screenshot helpers)
| Spec | Covers |
|---|---|
| smoke | every page loads; all 13 game editors open and save; no page errors |
| flows 1 | normal logo one-click upload; canvas changes; bank shows it |
| flows 2+3 | altered logo: blur + rotation added, slider changes pixels, undo/redo restore exact canvas pixels, answer/alias/difficulty, reload restores everything, stored original bytes equal the fixture |
| flows 4 | country outline renders real geometry; island filter changes output; answer auto-filled |
| flows 5 | Austria's 8 real neighbours listed; Iceland flagged "no land borders" |
| flows 6 | silhouette auto cutout; compare with source; brush mask in Image Studio changes output |
| flows 7 | emoji paste + picker create emoji layers; keyboard nudge moves element |
| flows 8 | three props uploaded, grid layout; duplicate image deduplicated by hash |
| flows 9 | search-history entries, simulated dates, progressive reveal, reorder |
| flows 10 | WAV import, waveform range selection, reverse selection, exported WAV: valid header, stereo + sample rate preserved, samples reversed per channel inside range only |
| flows 11–15 | three questions, quiz with two rounds via drag & drop, host + audience windows, hints, answers hidden until reveal (BroadcastChannel traffic inspected — answers never sent early), audience reconnect after refresh, ZIP export, import into a clean DB, media/rounds/hints survive |
| exports | PNG (1920 wide), PDF question sheet, PDF answer key, PPTX (3 slides, media, answer in notes) |
| templates | save question as template, create from it, appears in "recently used" |
| canvas | mouse drag moves element, corner handle resizes, autosave persists across reload |
| a11y | axe-core audit (incl. colour contrast): no serious/critical violations on dashboard, bank, create, media, round builder, templates, import/export, settings, editor |
| finish: AI | mocked local provider: suggestions reviewed, one edited, one unchecked, reject leaves data unchanged, accept saves only the chosen items |
| finish: AI disabled | no AI controls rendered and no external network requests |
| finish: export | JPEG at 800 px and transparent PNG at 1000×563 from the rendered (pixelated) result |
| finish: animation | per-layer "zoom" animation reaches the audience slide on its reveal step; other steps fade |
| finish: media | thumbnails generated and stored separately; waveform ruler drag scrubs the playhead without creating a selection |
| showtime: live show | demo quiz → health check “Ready to present” → host + audience → 3 teams → answer checker exact/typo → marking → leaderboard (no answer leak) → countdown ring → podium with tie headline → scores survive host reload |
| showtime: palette & generator | Ctrl K creates a neighbours question; palette opens the generator; mixed European round of 6 reuses the empty default round and passes the health check; palette search opens a question |
| reveal at end | “end of the quiz” mode: reveal button disabled and `A` ignored while asking, no answer in any audience message, answers transition, each answer revealed with Space in the run-through, PPTX = questions first then an answers section |
| no data loss | edit then immediately leave the editor; edit then immediately switch question; crash-recovery snapshot restored after refresh and undoable; stale snapshot ignored |
| paper & results | team answer sheet PDF; results CSV with per-round column after marking a team |
| offline | after first load, with network disabled: navigate, create question, load geometry, autosave |

### Bugs found and fixed in the final sweep
- Edits made within the autosave delay were lost when leaving the editor or switching question (cleanup order); an in-flight save could stamp the next question with the previous question's version. Fixed with a synchronous flush chained after in-flight saves, plus a crash-recovery snapshot.
- Rounds sharing a title merged into one in PDF/PowerPoint exports. Exports now group by round id; the generator numbers repeated titles and never reuses a country already in the quiz.
- Podium declared an alphabetical winner on a tie (fixed earlier: tie-aware headline and medals).
- JSON import kept links to collections that do not exist in the library.

### Dependency review (2026-12-06)
- `npm audit`: **0 vulnerabilities** after pinning patched versions of build-time tooling via `overrides` in `package.json` (terser, glob, minimatch, cross-spawn) and `image-size`. Build, service-worker precache, and all unit/E2E tests pass with the pins.
- `image-size` (pulled in by pptxgenjs) is only used by pptxgenjs under Node.js and is not present in the browser bundle (verified by searching `dist/`).

### Manual checks performed
- Rendered team answer sheet PDF (two rounds, numbering continues 1–11).
- Visual review of dashboard, altered-logo editor (mirror + rotate output), neighbours map (Germany: 9 real neighbours, labelled, hidden target), silhouette (auto cutout), search history card.

### Not covered by automation
- Live AI providers (no credentials; the client side is tested against a mocked endpoint); long (multi-minute) audio performance; Firefox/Safari runs.
