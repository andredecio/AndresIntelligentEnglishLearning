# AI Learning (*Andre's Intelligent Learning*) — Project Status & Handoff

> **Last Updated:** 2026-12-24  
> **Repo:** `C:\Users\ACER\AI TEACHING SYSTEM` (branch **`main`**, tagged **`v1.0.0`** on GitHub)  
> **Engineering, Profitability & Living Documentation Rules:** Always read [`GEMINI.md`](./GEMINI.md) alongside this file.

---

## 1. Live Production Environment (`v1.0.0`) & Accounts

- **Firebase Project:** `enduring-victor-460703-a2` (Blaze Plan · Region `asia-east2` · Active Media Bucket `enduring-victor-460703-a2.firebasestorage.app`, `996 MB`)
- **Live Production Hosting (`v1.0.0`):**
  - URL: **`https://enduring-victor-460703-a2.web.app`** (`/version.json` reports `"version": "v1.0.0"`, `"channel": "production"`)
  - GitHub: **`main`** @ `7807cc5` tagged **`v1.0.0`** (`https://github.com/andredecio/AndresIntelligentEnglishLearning`; legacy feature branches `feature/3-layer-consolidation` and `feature/interactive-admin-builder` cleaned up)
  - Master Program Release Board: synced in `C:\Users\ACER\.gemini\antigravity\scratch\Master Program\RELEASE_BOARD.md`
  - Key Entry Points:
    - Sign-In / Entry: `/index.html`
    - Layer 1 Launch Hub: `/AdminSystem.html`
    - Layer 2 Courses & Lessons Workspace: `/ModuleContent.html`
    - Layer 3 Student Lesson Player: `/session/<lessonId>`
    - Free Entry Tools: `/level-test` (`A0–C2`), `/starter-library`
    - Official User Guide (Teacher + Student): `/guide.html`
    - Legal & Profit-Share Terms: `/terms.html` (Section 2B: `10%+1%` 2-Tier Profit-Share, `50%` HMC, Give-$3/Get-$3), `/privacy.html`
- **Database & Storage Hygiene (Verified Clean 24 Dec 2026):**
  - Purged legacy Firestore collections `learningContent` (175 docs) and `paymentPlans` (9 docs); 15 active collections remain clean (`COURSE: 12`, `LESSON: 52`, `vocabulary: 16,646`, `syllables: 718`, `phonemes: 131`, `Themes: 96`, `learning_points: 152`, `users: 13`, `youtube_transcripts: 8`, `lessonAttempts: 4`, `stripeEvents: 4`, `Pricing: 3`, `trialClaims: 2`, `userClassroomTokens: 1`, `ops_config: 1`).
  - Deleted 5 unused GCS buckets: `enduring-victor-460703-a2-backups` (17 files), `andredeciobucket1`, `experimenting_with_vertex_ai`, `gcf-sources-190391960875-asia-southeast1`, and `gcf-sources-190391960875-us-central1` (`>819 MB` freed). Active `enduring-victor-460703-a2.firebasestorage.app` and `asia-east2` buckets untouched.
- **Test Accounts:**
  - Teacher Test Account: `andredecio100@gmail.com` (`UID vaS3QK3RjHSOYKbq7mCfMNYYlLl1`)
  - Master Admin Account: `andredecio@yahoo.com` (`UID WxGARaxfYcQCrR7YXBn6jcmf8Ix2`, `admin: true`)
  - Student Test Accounts: `lunateq101@gmail.com`, `williamliam2561@gmail.com`
- **Protected Local Secrets (Never Commit/Log/Delete):**
  - `.local-secrets/key.json`, `.local-secrets/gemini.env`, `.local-secrets/raw_video_backups/`, `.local-secrets/raw-assets-backup/`, `functions/.env` (all gitignored).

---

## 2. Completed & Live `v1.0.0` Systems

- **Master Program & 4-Repo Suite (`v1.0.0` Frozen):**
  - **AI Learning (`main` @ `v1.0.0`):** Static Release Gates `7/7` PASS (`GATE-1..7`), Media Diet Gate `7/7` PASS, pre-compiled static Tailwind CSS, zero frosted glass globally, 12-language UI + unambiguous 3-letter ISO mnemonics (`ENG/ZHO/ESP/POR/ARA/THA/UKR/RUS/IND/VIE/JPN/KOR`), gender-matched Clara/Oliver voices (`pickBestGuideVoice`), Word-Clearing 3-sentence `$0.00` grammar/keyword mastery gate, Global Single-Voice Audio Arbiter, Splash Cipher resilience, clean `XX% Complete` progress pill, live Classroom gradebook sync (`lunateq101@gmail.com` verified `97%` synced), Year-Intake CEFR auto-grouping & 1-click differentiation (`22/22` regression tests PASS), and Supadata YouTube caption sync + forever cache (`youtube_transcripts`).
  - **Master Program (`C:\Users\ACER\.gemini\antigravity\scratch\Master Program`, `feat/v1-wave0`):** Border contracts (`events-v1`, `ops-v1`, `domain-email-v1`), synced `RELEASE_BOARD.md`, `PME_WAVE2_DRILLS_SIGNOFF.json`.
  - **Marketing Engine (`C:\Users\ACER\.gemini\antigravity\scratch\Marketing Engine`, `feat/v1-launch`):** `15/15` unit/acceptance + `5/5` Gatekeeper PASS.
  - **Problem Management Engine (`C:\Users\ACER\.gemini\antigravity\scratch\Problem Management Engine`, `feat/v1-launch`):** `18/18` core tests + `5/5` Wave 2 Resilience Drills PASS.
- **Commercial Incorporation Direction Decided (24 Dec 2026):**
  - **UK Ltd Name:** **`AI Learning Education Ltd`** *(zero Companies House matches; plain `AI Learning Ltd` is taken by Co. No. `16097838`)*.
  - **Target Domain:** **`ailearningeducation.com`** *(+ optional `.co.uk`, `.uk`, `ailearning.education` — all showed no DNS; buy at-cost on Cloudflare ~$10/yr)*.
  - **Shareable Friend Launch-Funding Brief:** `C:\Users\ACER\.gemini\antigravity\brain\afe70b81-65d6-470d-b13a-9ccfec9b1989\AI_Learning_Launch_Cost_Brief.md` (~£176–£247 lean-to-non-resident launch budget; ask £250–£300).

---

## 3. Immediate Next Actions (Pick Up Right Here!)

1. **Full Visual & Functional Walkthrough of Live `v1.0.0` System:** Walk through every screen of `https://enduring-victor-460703-a2.web.app` (Sign-in, Launch Hub, Courses/Lessons Workspace, Lesson Studio, Student Lesson Player, Level Test, Starter Library, Legal/Guide) to verify visual polish and capture any final tweaks.
2. **Hands-On Guided Training — Problem Management Engine (`PME`) & Marketing Engine:** Walk Andre step-by-step through how to operate, monitor, triage incidents/circuit-breakers/rollbacks in **PME**, and how to run the Approval Queue, 3,202 ex-student reconnection kit, and creator CRM in the **Marketing Engine**.
3. **Zero-Cost & Week 1 Critical-Path Human Launch Steps:**
   - **£0 Immediate:** Complete free **GOV.UK One Login** Director Identity Verification (`https://www.gov.uk/guidance/verify-your-identity-for-companies-house`) to obtain the 11-character Personal Code (saves £65 by unlocking the £115 Privacy Package); create 2 empty Firebase projects (`W1-H3`); create official AI Learning Facebook Page & YouTube channel (`W2-H4`).
   - **Once Launch Bridge Funds Ready (~£250–£300):** Buy `ailearningeducation.com` on Cloudflare (`W1-H2`) → incorporate **`AI Learning Education Ltd`** via Rapid Formations Privacy (£114.99) or Non-Residents (£179.99) (`W1-H1`) → open **Wise Business** (`W1-H4`) → configure Resend DNS (`W2-H1`), Live Stripe KYC (`W2-H2`), and submit **Google OAuth & Google Workspace Marketplace** review (`W2-H3`, 2–4 wk lead time).
4. **Optional Technical Follow-Ups (Post-Walkthrough):**
   - Backfill remaining 8 older captioned YouTube lessons (`$0.00` AI cost).
   - Classroom Sync Phase 2 (Pub/Sub push receiver, eager class creation, External Class Migration).

---

## 4. Queued Post-`v1.0.0` Product Roadmap

- **Companion Repos:** `Master Program`, `Marketing Engine`, `Problem Management Engine`, `living-avatar-engine` (next-gen Perceptive Teacher-Avatar & Living Archive Sanctuary).
- **`v2.0.0` / `v3.0.0` Horizons:** Multi-language Layer 3 content overlays & localized Welcome studio casts; Student Accounts & "Best Lesson in the World" voting; Live Zoom / Google Meet co-teaching companion mode; interactive 3D ("digital clay") vocabulary models.
