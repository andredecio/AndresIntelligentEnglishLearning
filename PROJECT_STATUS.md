# AI Learning (*Andre's Intelligent Learning*) — Project Status & Handoff

> **Last Updated:** 2026-12-23  
> **Repo:** `C:\Users\ACER\AI TEACHING SYSTEM` (branch `feature/3-layer-consolidation`)  
> **Engineering, Profitability & Living Documentation Rules:** Always read [`GEMINI.md`](./GEMINI.md) alongside this file.

---

## 1. Live Environment & Accounts

- **Firebase Project:** `enduring-victor-460703-a2` (Blaze Plan · Region `asia-east2` · Default Bucket `enduring-victor-460703-a2.firebasestorage.app`)
- **Active Isolated Hosting Preview Channel (`v1-preview`):**
  - URL: `https://enduring-victor-460703-a2--v1-preview-u2wu2zph.web.app`
  - **Latest Deployed Version:** `50ff4efe446b83cb` (expires `2027-01-22`)
  - **Google OAuth Preview Origin:** Authorized in Google Cloud Console for OAuth Client `190391960875-g53jhbjrkbp0u42bg7bb9trufjjbmk1d.apps.googleusercontent.com`.
  - Key Entry Points:
    - Sign-In / Entry: `/index.html`
    - Layer 1 Launch Hub: `/AdminSystem.html`
    - Layer 2 Courses & Lessons Workspace: `/ModuleContent.html`
    - Layer 3 Student Lesson Player: `/session/<lessonId>`
    - Free Entry Tools: `/level-test` (`A0–C2`), `/starter-library`
    - Official User Guide (Teacher + Student): `/guide.html`
    - Legal & Profit-Share Terms: `/terms.html` (Section 2B: `10%+1%` 2-Tier Profit-Share, `50%` HMC, Give-$3/Get-$3), `/privacy.html`
- **Production Hosting (`enduring-victor-460703-a2.web.app` & `main` branch):** **STRICTLY UNTOUCHED** — do NOT merge to `main`, do NOT run `firebase deploy --only hosting`, and do NOT overwrite live Cloud Functions without explicit approval.
- **Test Accounts:**
  - Teacher Test Account: `andredecio100@gmail.com` (`UID vaS3QK3RjHSOYKbq7mCfMNYYlLl1`)
  - Master Admin Account: `andredecio@yahoo.com` (`UID WxGARaxfYcQCrR7YXBn6jcmf8Ix2`, `admin: true`)
  - Student Test Accounts:
    - `lunateq101@gmail.com` (active Google Classroom live sync test student)
    - `williamliam2561@gmail.com` (earlier Classroom sync verified account)
- **Active Live Classroom Sync Test Fixture (`v1-preview`):**
  - Course: **`Live Classroom Sync Test`** (`CEFR A2`, Course 1 of 9, **Green + 🔒**, Google Classroom ID `894479773879`)
  - Google Class URL: `https://classroom.google.com/c/ODk0NDc5NzczODc5` (Code `qzchzauz`)
  - Lesson: **`Saturday Market Routine (Sync Test)`** (`lessonId: rRjrPsM1iguFL9VKf8gj`, 3 words: `walk`, `buy`, `read`, Advanced AI OFF)
  - Assignment URL: `https://classroom.google.com/c/ODk0NDc5NzczODc5/a/OTA0MTQ2NjkzNTIz/details` (CourseWork ID `904146693523`)
  - Tracked Student URL: `https://enduring-victor-460703-a2--v1-preview-u2wu2zph.web.app/session/rRjrPsM1iguFL9VKf8gj?v=1&ct=O5e0EPmBoupE9MK0FWRxSY0uh3e8o3Q5naQwdkYrhb0-EDaJQV79l_aikut1gYXzT4CWU0kYWenFJmJVJteCQpwroOa6NkENNhe8DC70jYDQWNkN0Z5xjfpf7lhFaP2w_a-Wxjv4tp0JVbTesPhBErq25qmgLNXLSHaJ`
- **Protected Assets & Secrets (Never Commit/Log/Delete):**
  - Firestore `learningContent` collection (protected legacy data — never delete)
  - `.local-secrets/key.json`, `.local-secrets/gemini.env`, `.local-secrets/raw_video_backups/`, `.local-secrets/raw-assets-backup/` (gitignored)
  - `functions/.env` (gitignored)

---

## 2. Completed & Verified Milestones (Wave 0, Wave 1, Wave 2 & Live Student QA)

### A. Master Program v1.0.0 Builds & Cross-Repo Verification (All Committed)
- **Master Program (`C:\Users\ACER\.gemini\antigravity\scratch\Master Program`, branch `feat/v1-wave0`, `a230c33`):** Border contracts (`events-v1`, `ops-v1`, `domain-email-v1`), `RELEASE_BOARD.md`, and approved `PME_WAVE2_DRILLS_SIGNOFF.json`.
- **Marketing Engine (`C:\Users\ACER\.gemini\antigravity\scratch\Marketing Engine`, branch `feat/v1-launch`, `99ff730`):** `15/15` unit/acceptance tests + `5/5` Gatekeeper PASS.
- **Problem Management Engine (`C:\Users\ACER\.gemini\antigravity\scratch\Problem Management Engine`, branch `feat/v1-launch`, `f4cfa7d`):** `18/18` core tests + `5/5` Wave 2 Resilience Drills (`tests/pme_5_drills_wave2.test.mjs`) PASS.
- **AI Learning (`feature/3-layer-consolidation`):**
  - Wave 0–2 (`10a490f`, `f22f35c`): `32/32` unit/challenger/acceptance PASS, `pme-client.js`, pre-compiled `public/css/tailwind.compiled.css` (replaced runtime Tailwind CDN), 15 oversized JPGs converted to WebP, `diet_gate_prod: PASS (7/7)`, `39/39` local CDP + `21/21` live preview CDP PASS.
  - Brand & Commercial Polish (`c22d305`, `fcbd84a`): Recentered brand eye iris (`50.0% × 50.4%`, `?v=eye5`) across `eye-open.webp`, 20-frame blink strip & favicons; surfaced 2-Tier Profit-Share (`10%+1%`, `50%` HMC, Give-$3/Get-$3) in `terms.html` (4 languages), `guide.html`, and `index.html`.
  - Classroom Sync Regression Suite (`af7ab59`): Wired `syncScoreToGoogleClassroom` into `sweepTimedOutLessonAttempts` + `tests/regression/classroom_sync_e2e.test.mjs` (`6/6` PASS). *(Note: `submitLessonGradeToClassroom`, `publishLessonToClassroom`, `syncCourseClassroomRoster`, `verifyClassroomBeforeRemoval` are live; additive `exchangeClassroomAuthCode`, `saveLessonProgressCheckpoint`, `beaconLessonProgress`, `sweepTimedOutLessonAttempts` are local-only until production function deploy is approved.)*

### B. Live Student Walkthrough Fixes & Pedagogical Upgrades (Commits `4529fb8` → `598c608`)
- **Zero Frosted Glass Globally (`72ff2e9`):** Eliminated all remaining `backdrop-filter: blur` / frosting across Layers 1, 2, and 3 (`session.html`, `AdminSystem.html`, `index.html`, `ModuleContent.html`, `LessonBuilderModal.css`, `WalletModal.js`, opaque `#070d1d` `#wordPopoverCard`).
- **Sequence-Jump Avatar Enforcement & Clean Audio (`6bbe97d`, `7fcf290`, `8d19814`, `c5b4521`):**
  - Lazy-loads and summons the Living Avatar with spoken warning on out-of-sequence jumps across `A0–C2`, suppressing auto tab-intro audio (`_nudgeActiveUntil` 5s lock) so two voices never collide.
  - Fires the 4-colour AI Learning Sequence Rainbow Boom on clean forward stage transitions (`Welcome → Discover → Practice & Games → Speak & Create`).
- **Word-Clearing Inspector & 3-Sentence Mastery Gate (`480449f`, `0b6ad1d`, `72ff2e9`, `2077c53`):**
  - Syllables & Phonemes promoted above the fold with `#popPhonemesTray` auto-expanded and phoneme `title`/`category`/`description` restored.
  - Heteronym pronunciation fixed (`"read"` → `/riːd/` via `syllableTree[0].audioUrl` at boot).
  - Living Avatar auto-summons (~1.15s) pointing at `#popSentencePractice` to invite writing 3 sentences.
  - Real-time `$0.00` English keyword + grammar checker (`public/js/session/sentenceChecker.js`) refuses to speak broken/missing-keyword sentences and locks `closePop()` until all 3 sentences pass.
- **Splash Cipher Resilience, Single `soundEngine` & Clean Progress Pill (`8fa2519`, `598c608`):**
  - Fixed Splash Cipher final-letter lockup (`renderControls()` runs before isolated `try/catch` side effects), unified `soundEngine.js?v=perf10` across all session modules, added `e.code` (`KeyA–KeyZ`) non-Latin keyboard layout fallback, waited for all 3 words before auto-submitting, and added `sessionStorage` progress persistence across reloads.
  - Replaced `"Submit Score (XX%)"` pill with **`XX% Complete`** (`✓ 100% Complete` when saved) — visible on all lessons across all 4 languages, synced to `guide.html`, `StudentGuide.js`, and `studentGuideAi.js`.

### C. Live Classroom Gradebook Sign-Off, YouTube Sync Overhaul & UX Polish (Deployed to `v1-preview` + Cloud Functions `asia-east2`)
- **Live End-to-End Classroom Gradebook Sync — PASSED:** Verified live for `lunateq101@gmail.com` on `Live Classroom Sync Test` / `Saturday Market Routine (Sync Test)` (`rRjrPsM1iguFL9VKf8gj`): locked `officialFirstScore: 97`, `completedPct: 100`, `autoSubmitted: true`, `classroomSynced: true`. Fixed expired teacher Classroom token reconnect in `ModuleContent_Studio.js`.
- **Phase 1 Classroom Sync Backend & 12 Cloud Functions Deployed (`asia-east2`):** Added `reconcileAuthoritativeRoster` + `provisionRosterStudentsAsMembers` (`8/8` tests PASS in `tests/regression/classroom_sync_e2e.test.mjs`) and deployed `beaconLessonProgress`, `saveLessonProgressCheckpoint`, `exchangeClassroomAuthCode`, `sweepTimedOutLessonAttempts`, and updated Classroom/Lesson Studio/Guide functions.
- **Global YouTube Caption & Timestamp Sync Overhaul (Supadata + Forever Cache + Ops Governance):**
  - Integrated **Supadata Transcript API** (`mode=native`, `SUPADATA_API_KEY` in gitignored `functions/.env`) + Firestore forever cache (`youtube_transcripts/{videoId}`, `$0.00` on repeat videos) + Innertube fallback in `functions/lessonStudio/mediaHelper.js` (`7/7` tests PASS in `tests/regression/youtube_transcript_sync.test.mjs`).
  - Added fail-closed `transcriptLookups` billing in `billingService.js` + `recalculateCustomerPrices.js`, caption-gated Live Synced Clips (`captionGrounded` flag + amber uncaptioned teacher notice in `LessonBuilderModal.js`), and contiguous `timedLines` stop-point guardrails in `prepareMainText.js` & `tabsCore.js`.
  - **Integral Operational Governance:** Monthly usage & cache-hit telemetry tracked in `ops_telemetry/supadata_monthly_{YYYY-MM}` against configurable `ops_config/supadata` (`plan`, `monthlyLimit`, `warnPct`). Automatically logs `ops_alerts` and emits PME (`ops/v1`) incidents: `P2 transcript_quota_warning` at 80% monthly credits, `P1 transcript_quota_exhausted` on HTTP `402`/`429`, and `P1 transcript_auth_error` on HTTP `401`/`403`.
  - **Scaling Runbook (Zero Redeploy):** Upgrade plan at `dash.supadata.ai` (`Free 100` → `Pro $17/mo · 3,000` → `Mega $47/mo · 30,000` → `Giga $297/mo · 300,000`), update `ops_config/supadata` (`plan`, `monthlyLimit`), and tune `Pricing/CostAndProfit.transcriptLookupGooglePrice` (`0.006` while on Pro; `0.003` once on Mega).
  - Verified live in `asia-east2` on `nrgB9Rb-0b8` (*Gibbons*, `captionGrounded: true`, `33` segments, `$0.0027` raw / `$0.0032` customer — 3.6× cheaper than uncaptioned multimodal) and backfilled 5 high-confidence captioned lessons (`Gibbons v2`, `Mastering Parts of Speech v3`, `Mastering 'Would Like' v3`, `Attention is Destiny v3`, `Mastering 'Used To' v3`).
- **Layer 3 UX & Audio Polish:** Side-by-side YouTube + Live Synced Transcript layout, strictly non-overlapping clip snapping (`9008c68`, `YT-8`), clip-by-clip `Next →` navigation, fixed horizontal `← Prev` / `Next →` footer grid, royal blue Welcome vs turquoise Discover contrast, interactive Discover completion, post-completion clean replay screen (`↺ Do it again`), Wordsearch 3-letter click fix, upgraded `$0.00` grammar/syntax checker (`sentenceChecker.js`), Global Single-Voice Audio Arbiter (`soundEngine.js` + `StudentGuide.js`), and scrubbed all visible `"CDN"` UI text.
- **Year-Intake CEFR Auto-Grouping & 1-Click Differentiation:** Mixed/All Courses reveal `CEFR Intake Groups` (`ModuleContent.html` / `ModuleContent_Studio.js`) with 1-click `$0.00` `publishIntakeLevelCheckToClassroom` (`/level-test?ct=...` in `levelTestApp.js`), `submitIntakePlacementResult` (with latecomer `modifyAssignees` auto-enrolment), `updateStudentCefrGroup` teacher override, `compileLessonPayload` `mode: "clone_cefr"` differentiation (`✦ Differentiate by CEFR` modal), and automatic private `INDIVIDUAL_STUDENTS` Classroom targeting in `publishLessonToClassroom` (`22/22` regression tests PASS: `GC-1..8`, `IG-1..6`, `YT-1..8`).

---

## 3. Immediate Next Actions (Pick Up Right Here!)

1. **Backfill Remaining 8 Older Captioned YouTube Lessons (`$0.00` AI cost):** Run `backfill_youtube_captions.mjs --apply` once local IP YouTube `timedtext` `429` cooldown clears (or via one-off Cloud Function).
2. **Classroom Sync Phase 2 (Remaining Items):** Lock governance policy decisions, add Pub/Sub push receiver, eager class creation on Course save, and External Class Migration (Year-Intake CEFR Auto-Grouping is now implemented!).
3. **Production Go-Live Gate (Only When User Approves):**
   - Switch to UK Ltd live Stripe keys, Resend domain email (`domain-email-v1`), USD Cloud Billing, and promote `feature/3-layer-consolidation` → `main` / live production hosting (`enduring-victor-460703-a2.web.app`).

---

## 4. Queued Companion Projects & Roadmap

- **Companion Repos (All Wave 1–2 Complete & Parked Ready):**
  - `C:\Users\ACER\.gemini\antigravity\scratch\Master Program` (`feat/v1-wave0`)
  - `C:\Users\ACER\.gemini\antigravity\scratch\Marketing Engine` (`feat/v1-launch`)
  - `C:\Users\ACER\.gemini\antigravity\scratch\Problem Management Engine` (`feat/v1-launch`)
  - `C:\Users\ACER\.gemini\antigravity\scratch\living-avatar-engine` (Next-gen Perceptive Teacher-Avatar & Living Archive Sanctuary)
- **Post-v1.0.0 Product Roadmap:**
  - Multi-Language Layer 3 Content Overlays & localized cultural Welcome studio casts.
  - Student Accounts & Teacher Review Holding Area + Global "World-Wide Lessons" Directory & Voting.
  - Live Zoom / Google Meet co-teaching companion mode & interactive 3D ("digital clay") vocabulary models.
