# AI Learning (*Andre's Intelligent Learning*) — Project Status & Handoff

> **Last Updated:** 2026-12-20  
> **Repo:** `C:\Users\ACER\AI TEACHING SYSTEM` (branch `feature/3-layer-consolidation`, pushed to `origin`)  
> **Engineering, Profitability & Living Documentation Rules:** Always read [`GEMINI.md`](./GEMINI.md) alongside this file.

---

## 1. Live Environment & Accounts

- **Firebase Project:** `enduring-victor-460703-a2` (Blaze Plan · Region `asia-east2` · Default Bucket `enduring-victor-460703-a2.firebasestorage.app`)
- **Active Hosting Preview Channel (`studio-preview`):**
  - URL: `https://enduring-victor-460703-a2--studio-preview-x1hmubh4.web.app`
  - **Latest Deployed Version:** `225b68ce052069db` (expires `2026-12-27`)
  - Key Entry Points:
    - Sign-In / Entry: `/index.html`
    - Layer 1 Launch Hub: `/AdminSystem.html`
    - Layer 2 Courses & Lessons Workspace: `/ModuleContent.html`
    - Layer 3 Student Lesson Player: `/session/<lessonId>`
    - Official User Guide (Teacher + Student): `/guide.html`
    - Legal: `/terms.html`, `/privacy.html`
- **Production Hosting (`enduring-victor-460703-a2.web.app`):** Intentionally untouched until Pre-Launch Diet Gate & UK Ltd live payment switch.
- **Test Accounts:**
  - Teacher Test Account: `andredecio100@gmail.com` (`UID vaS3QK3RjHSOYKbq7mCfMNYYlLl1`)
  - Master Admin Account: `andredecio@yahoo.com` (`UID WxGARaxfYcQCrR7YXBn6jcmf8Ix2`, `admin: true`)
  - Student Test Account (Google Classroom verified): `williamliam2561@gmail.com` (verified live Classroom invite → 75% completion → 75/100 grade sync!)
- **Protected Assets & Secrets (Never Commit/Log/Delete):**
  - Firestore `learningContent` collection (protected legacy data — never delete)
  - `.local-secrets/key.json`, `.local-secrets/gemini.env`, `.local-secrets/raw_video_backups/` (gitignored)
  - `functions/.env` (contains Stripe sandbox secrets & `CLASSROOM_TOKEN_SECRET`, gitignored)

---

## 2. Completed & Verified Systems

### A. Billing, Profitability & Stripe Sandbox (Phases 1–3 Complete)
- **Prime Directive (`GEMINI.md` §7/§8):** Zero unbilled AI/TTS/Image/Media calls; all billable work routes through `functions/helpers/billingService.js` reading live `Pricing/CostAndProfit` (`recalculateCustomerPrices` trigger live).
- **Hybrid Pricing Live:** Chirp 3 HD (`$0.000030/char`, customer `$0.000054/char`).
- **Stripe Sandbox Live:** `createTopUpCheckoutSession`, `createCardSetupSession`, `updateWalletPreferences`, `stripeWebhook` (settled-funds-only idempotent crediting), and `processMonthlyTopUpChecks`. Blue-styled Wallet pill (`Wallet: $... + Top Up`) positioned top-right across all teacher screens (`AdminSystem.html`, `ModuleContent.html`, `LessonBuilderModal`).
- **Legal Consent & Footer Links:** `public/terms.html`, `public/privacy.html`, and `public/guide.html` linked consistently across sign-in, hub, workspace, and every lesson creation modal step.

### B. Ergonomic Workspace Polish, Traffic-Light Courses & Lean Classroom Auto-Sync
- **End-to-End Google Classroom Flow Verified Live:** Course creation → lesson attachment → Google Classroom push → student join → 75% activity completion → automatic `75/100` grade sync in Classroom!
- **Traffic-Light Course States (`public/ModuleContent.html`, `public/js/ModuleContent_Studio.js?v=rework37`):**
  - Floating `< Prev`, `+ New`, `Next >` pills positioned outside/above the Course box so primary inputs never shift.
  - 3 soft state tints: **Red-ish** (new/empty course) → **Light Amber** (has attached lessons, not pushed) → **Green-ish** (Classroom synced, matching "In Course" lesson block tint).
  - Autosave on field entry & attachment; non-verbal **Google Classroom icon** (greyed-out until synced, pushes & opens Classroom on click); padlock beside `Course Record` with hover tooltip when locked; red highlight on active search/filter fields; dynamic Description height when synced; tightened Course card spacing (`rows="3"`) to prevent premature scrollbars.
  - **Non-Classroom Uncluttering:** Hidden right-hand Classroom box on standalone lessons (`md:grid-cols-1`) and hidden Classroom/Auth buttons on standalone student sessions unless `advancedAi.enabled === true`.
  - **Lean Background Classroom Reconciliation (`functions/lessonStudio/classroomLessonSync.js`):** Automatically detects deleted Classroom Classes (reverts Course to Amber, keeps lessons safe) and deleted Assignments (detaches cleanly) with 10-minute cooldown and return-from-Classroom guard (zero wasted polling).
- **3–15 Vocabulary Words & Expanded C1/C2 Learning Points:** Upgraded `inspectVocabulary.js`, `compileLessonPayload.js`, `exportLessonFunctions.js` (2-slide PPTX/Slides split for 9–15 words), `LessonBuilderModal.js`, and `tabsGames.js` (Wordsearch & Crossword up to 15 words).

### C. Living Studio Guide (Clara & Oliver) — Teacher & Student (`$0.00` Tier 1 + Opt-In Tier 2 AI)
- **Photorealistic Living Medallion (`public/assets/studio/guide/`):**
  - Seamless 20s 2-part calm idle loops (`idle_1` + `idle_2`: subtle up/right/down/left glances) AND seamless 20s 2-part talking loops (`talking_1` + `talking_2`, `first_frame === last_frame`, zero head jump!).
  - **Flush Speech-Onset Web Audio Lip-Sync (`StudioGuide.js?v=avatar13`, `StudentGuide.js?v=stuguide10`):** Scans decoded `AudioBuffer` onset (<0.1ms), pre-rolls talking video ~200ms during the 180ms DAC wake-up lead-in so lips open flush with word #1, and uses live `AnalyserNode` (`40ms` poll) for smooth mid-sentence pause deceleration with zero `currentTime` jerks.
  - Draggable vertical stack (medallion on top, ribbon + input bar underneath), traditional rotating **Yin-Yang (`☯`) SVG** Clara/Oliver toggle, animated **Red Poking Arrow** auto-pointing at exact buttons/filters, smart audio queue, forgettable `users/{uid}.guideMemory`, and native `MediaRecorder` multimodal voice input (`askStudioGuide`, `askStudentGuide`).
  - **Student Guide Guardrails:** Mobile Single Active Video Decoder Guard (auto-pauses medallion `<video>` to WebP poster on video tabs); bottom `[ 🎤 | Ask ]` bar completely hidden whenever unusable (`!advancedAiEnabled`, `!isSignedIn`, or `turnsRemaining <= 0`).
- **4-Language `$0.00` Packs + Mini-Earth Globe Switcher (`EN / ไทย / 中文 / العربية`):**
  - **318 pre-generated Chirp 3 HD MP3 clips** across Clara & Oliver for English, Thai, Mandarin Chinese, and Arabic + shared lazy `public/js/guideLocalePacks.js`.
  - Full-color **Mini-Earth Globe SVG** language dropdown on **both Teacher screens** (`public/js/teacherUiI18n.js` across `index.html`, `AdminSystem.html`, `ModuleContent.html`, bi-directionally synced with `StudioGuide.js`) and **Student lessons** (`session.html` + `sessionApp.js`, translating header, Journey bar, 4 stage pills, all 22 activity sub-tab pills, and Prev/Next buttons, RTL-safe).

### D. Sensory Craft, Pedagogical Polish & Living Brand Identity
- **Concert-Hall Orchestral Web Audio Engine (`public/js/soundEngine.js?v=perf9`):**
  - Stereo wooden-hall `ConvolverNode` reverb, warmth EQ, detuned string ensemble, French horns, concert harp, warm flute glow, felt-mallet timpani, and velvet low-cello gentle miss — upgraded across Welcome chord, correct answers, wizard steps, taps, and **5 joyful major-key orchestral endings** on a true Fisher-Yates shuffle bag.
- **5-Style Randomized "AI Learning Sequence" Glowing End-"Boom" (`sessionApp.js?v=vocab47`):**
  - True 5-item shuffle bag across **Blue · Turquoise · Orange · Yellow** visuals (*Golden-Orange Supernova*, *4-Colour Prism Curtain*, *Blue/Turquoise Twin Shockwaves*, *Four-Corner Spotlight Frame*, *40-Orb Rising Spark Shower*), `2.35s–2.6s` savourable pacing, mounted on `document.body` aligned to `#tabStage` so synchronous `innerHTML` redraws never wipe it out; wired across all **12** sequence & puzzle activities.
- **Pedagogical & UX Refinements (`tabsCore.js?v=vocab24`, `tabsGames.js?v=vocab29`):**
  - **`Discover → Form` Sub-Pill Navigation:** Bottom `Next →` / `← Previous` buttons now step cleanly through every sub-pill in `Form` before advancing to `Meaning`.
  - **True Fisher-Yates Shuffling** of all multiple-choice positions across `Practice Form`, `Practice Meaning` (50/50 left/right swap), `Comprehension` (with accurate 50/50 Hint Lantern), `Mixed Quiz` (MCQ + dropdown), and `Sentence Gap-Fill`.
  - **`Transform` Click-to-View Copy:** Automatically reframes imperative cues into *"Click the button below to see this sentence transformed…"* (`✦ Show Transformation`).
  - **Splash Cipher:** Single-line `flex-nowrap` fluid tile sizing for long words (even 14–18 letters), modifier-key guard (`Ctrl/Alt/Meta/repeat`), and `Missed letters` feedback on `Soaked!`.
  - **Listening Studio:** Slim `36px` single-row header strip (+135px more transcript room) with a real Web Audio `AnalyserNode` live voice-reactive oscilloscope wave flicker (zero idle CPU when paused).
- **Unclipped Living Brand Eye (`public/assets/brand/`, `public/js/brandEyeBlink.js?v=eye4`):**
  - Outpainted full unclipped glowing amber-and-teal eye (`11 KB` WebP) + regenerated all favicons.
  - **20-frame photorealistic macro eye blink** packed into one `90.5 KB` WebP sprite strip (`steps(19, end)` `580ms` GPU-composited blink, synced 3-stage browser favicon, blinks on click, ~7s welcome blink, and 1–2 times every ~9–11 minutes with zero idle CPU).
- **Living Documentation (`public/guide.html` & `GEMINI.md` §8):** Complete two-tab Teacher & Student User Guide live, plus permanent sync rule codified in `GEMINI.md`.

---

## 3. Immediate Next Actions & Open Polish Items

1. **[P0 — DO-OR-DIE] CEFR A1 / Beginner Comprehension Calibration (Real-World QA Finding):**
   - Observed firsthand watching an **A1 child/beginner** go through a lesson: beginners disengage rapidly if they cannot follow the thread.
   - **Required fixes:** Strictly grade generated lesson vocabulary, clues, instructions, and reading sentences to shorter, simpler high-frequency A1 words & concise structures — **AND** calibrate the Living Teacher-Avatar's spoken/written guidance (`StudentGuide.js`, `askStudentGuide`, and lesson prompts) to match the student's CEFR level (short, clear, encouraging A1 phrasing rather than B2/C1 idioms, paired with effortless native-language toggle when stuck).
2. **Incident, Problem & Customer Feedback Management Loop:**
   - Lightweight, zero-clutter in-app **"Report Issue / Suggest Improvement"** flow + structured admin triage queue feeding directly into version-controlled fixes and UX upgrades.
3. **Two Tiny Optional Polish Items (Non-Blocking):**
   - Case-insensitively deduplicate mixed-case Learning Points in `#lessonLpFilter` (`public/js/ModuleContent_Studio.js`).
   - Silence the 12 verbose `DEBUG FS:` console logs in `public/firebase-services.js`.
4. **Server-Side Classroom Offline OAuth (`refresh_token`):** Zero-clutter permanent background roster/class reconciliation without needing periodic popup re-auth.
5. **Parked Companion Projects:**
   - `C:\Users\ACER\.gemini\antigravity\scratch\living-avatar-engine` — Next-generation Perceptive Teacher-Avatar & Living Archive Sanctuary blueprint.
   - `C:\Users\ACER\.gemini\antigravity\scratch\Marketing Engine` — Subject-independent omnichannel growth & institutional acquisition engine (Tenant #1: AI Learning).
   - `C:\Users\ACER\.gemini\antigravity\scratch\Problem Management Engine` — Standardized, product-agnostic reliability, incident/problem detection, contingency, versioning, fix promulgation, and executive ops engine (Tenant #1: AI Learning).

---

## 4. Queued Product Roadmap

- **Milestone 2 — Multi-Language Layer 3 Content Overlays:** Extend beyond the 4-language `$0.00` UI & Guide packs already live to per-lesson immutable Flash-Lite explanation/definition overlays + localized cultural Welcome studio casts.
- **Milestone 3 — Student Accounts & Teacher Review Holding Area:** Classroom students get full `users/{uid}` accounts (including native language preference) and can submit lessons to a teacher's Holding Area for approval or Global nomination.
- **Milestone 4 — Global & Country "World-Wide Lessons" Directory + Periodic Voting.**
- **Milestone 5 — 2-Tier Profit-Share Referral Rewards** (strictly capped at 10% Tier 1 + 1% Tier 2 of actual net profit) & **Income-Generation Initiatives** (e.g. downloadable PDF/print packs, creator marketplace).
- **Future Product Frontiers (Post-MVP):**
  - **Personal AI Teacher** (persistent adaptive 1-on-1 companion aligned to each student's CEFR level & memory, bridging into `living-avatar-engine`).
  - **Live Zoom & Google Meet Integration** (seamless co-teaching companion mode for live online tutors without forcing a heavy proprietary desktop app).
  - **High-Craft 3D Interactive Interface Elements** (genuinely polished, GPU-disciplined 3D learning environments — miles beyond basic 3D demos).
- **Pre-Launch Diet Gate & Phase 4 UK Ltd Go-Live:** Convert remaining oversized images to WebP, replace runtime Tailwind CDN with pre-compiled static CSS, switch to UK Ltd live Stripe keys + Resend domain email + USD Cloud Billing, and promote `studio-preview` → production hosting (`enduring-victor-460703-a2.web.app`).
