# AI Learning — Central Command Hub User Guide

> **Executive Reference & Maintenance Manual** (Linked to Clara / Oliver Living Avatar Walkthrough)  
> **Single Bookmark URL:** `http://127.0.0.1:4177` (launched via `Open-Release-Hub.bat` or `node tests/release_hub.mjs`)  
> **Web View Inside Hub:** `http://127.0.0.1:4177/command-guide`

---

## Quick Orientation: Why Four Connected Screens?

Your business runs on **one single bookmark** (`http://127.0.0.1:4177`) that acts as your executive cockpit across three separate engines so a failure in marketing or ops can never bring down your teaching app:

1. **Central Command Hub (Top Shell):** Your single front door, overall GO / NO-GO traffic light, one-click tab switcher, and Living Avatar walkthrough.
2. **AI Learning & Release Testing (Tab 1):** Your pre-flight safety check before teachers or students ever see an update — verifies billing profits, Classroom grading, CEFR grouping, YouTube sync, and phone/desktop visuals.
3. **Problem Management Hub — PME / SPOR (Tab 2):** Your emergency control room and uptime shield — ranks live issues by business damage (`0–100`), lets you flip instant kill-switches (Circuit Breakers) or roll back a release in one click, and watches API costs and backups.
4. **Marketing Engine (Tab 3):** Your human-gated growth desk — drafts multilingual posts (never auto-publishes without your click), tracks which links actually produce paying top-ups, and manages your 30-creator affiliate roster (`10%+1%` Standard and `50%` High Master Creators).

---

<a id="central-hub"></a>
## 1. Central Command Hub (Top Bar & Navigation Shell)

### Business Purpose
Eliminates hunting across terminals, folders, or multiple cloud dashboards. Gives you one executive view of whether the platform is **safe to ship**, **healthy in production**, and **growing smoothly**.

### Displays & Buttons
| Control / Display | What It Does in Business Terms |
|---|---|
| **Verdict Pill (`GO — SHIP READY` / `NO-GO — BLOCKED`)** | Your instant traffic light from the latest automated test run. Green (`GO`) means zero blocking regressions; Red (`NO-GO`) means the safety net caught a problem before customers saw it. |
| **✦ Help Guide** | Opens **Clara / Oliver** (your Living Guide Avatar) for a stage-by-stage narrated walkthrough across all 4 hubs, complete with animated on-screen pointer arrows and automatic tab switching. |
| **📖 User Guide** | Opens this executive reference manual (`/command-guide`) in a clean browser tab. |
| **Top Switcher Tabs** | Switches smoothly in one click between **✦ AI Learning & Release Testing**, **🛡️ Problem Management (PME)**, and **📣 Marketing Engine**. |
| **AI Learning Sign-In (Preview ↗ / Live ↗)** | Opens the actual AI Learning web app in a new tab — **Preview** is your safe staging sandbox (`v1-preview`); **Live** is the real customer-facing site. |

### How to Enter & Maintain It
- **How to enter:** Double-click `Open-Release-Hub.bat` (or run `node tests/release_hub.mjs`), then open `http://127.0.0.1:4177`.
- **What to enter / maintain:** Nothing to type. On localhost (`127.0.0.1`), you are automatically authenticated as the **Commander** across all tabs. Keep `Open-Release-Hub.bat` bookmarked; restart it only if you pulled new code for the hub itself.

---

<a id="release-testing"></a>
## 2. AI Learning & Release Testing (Tab 1)

### Business Purpose
Your automated **quality assurance & profit-protection engine**. Before you show a new feature to beta teachers or push to real paying users, this screen verifies that every financial rule, security boundary, Google Classroom gradebook link, YouTube sync, and phone layout works with zero regressions.

### Displays & Buttons
| Control / Display | What It Does in Business Terms |
|---|---|
| **▶ Quick Check (`Tier 0 · ~60s · $0`)** | Fast local audit after any small code edit (`$0.00` AI cost). Runs 10 automated gates: syntax & security secrets, zero frosted glass, Billing & Profit-Margin math, Wave 1 core rules, anti-abuse challenger probes, Word-Clearing grammar, Classroom sync, Year-Intake CEFR Auto-Grouping (`T0-INTAKE-CEFR`), YouTube Supadata/clip sync, Living Docs parity (`GATE-7`), and the PME preview Gatekeeper. |
| **▶ Preview Test Drive (`Tier 1 · ~4m`)** | Everything in Tier 0 **plus** a live automated browser that visits your `v1-preview` site across Desktop, Portrait Phone, and Landscape Phone, checks Arabic right-to-left (RTL) layout, and verifies sanitized payloads. Run after deploying features to `v1-preview`. |
| **▶ Full Pre-Prod MOT (`Tier 2`)** | Your full pre-launch "roadworthiness certificate" right before promoting to real paying users. Runs the strict **production** PME Gatekeeper and verifies all 6 dedicated QA accounts are ready for financial and GDPR end-to-end checks. |
| **👤 Sync 6 QA Accounts** | Creates or refreshes your 6 dedicated Email+Password test accounts (including a 2-tier referral chain and a disposable GDPR deletion test account) without touching real Gmail accounts. |
| **Quick Links (`Teacher Studio ↗`, `Level Check ↗`, `YouTube Sync Test ↗`)** | Direct one-click shortcuts to visually inspect your preview app. |
| **4 KPI Cards** | Instant executive summary: *Latest Tier Run*, *Checks Passed* (`10/10`), *Run Duration*, and *QA Test Accounts*. |
| **Live Runner Log Panel** | Appears automatically while a Tier test is running so you can watch every gate pass in real time. |
| **Latest Release Checks** | Green (`PASS`) or Red (`FAIL`) card for every gate with timing. Click **Inspect Error Output** on any red card to see the exact failing line. |
| **PME Panel / QA Roster / Past Release Runs** | Right-hand sidebars showing PME incident status (`0 Open Blockers`), your test account roster (passwords strictly hidden), and clickable history of previous runs so you can compare releases over time. |

### How to Enter & Maintain It
- **How to enter:** Default landing tab at `http://127.0.0.1:4177` (or click **✦ AI Learning & Release Testing**).
- **What to enter / maintain:**
  1. After small code edits: click **Quick Check (Tier 0)** — confirm green **GO — SHIP READY**.
  2. After preview deploys: click **Preview Test Drive (Tier 1)**.
  3. Before live production launch: click **Sync 6 QA Accounts** (once) and **Full Pre-Prod MOT (Tier 2)**.
  4. Never edit `.local-secrets/release-reports/` manually; reports and history archive automatically.

---

<a id="pme-console"></a>
## 3. Problem Management Hub — PME / SPOR (Tab 2)

### Business Purpose
Your **24/7 reliability cockpit and revenue protector**. Instead of drowning in raw technical error logs, PME groups identical faults into a single **Problem**, ranks them by real business impact (**DamageScore 0–100**), protects you from runaway AI/trial bills (**Cost Watchdog**), lets you disable a misbehaving subsystem without redeploying (**Circuit Breakers**), and guarantees you can reverse a bad release in one click (**Rollback Registry**).

### Displays & Buttons
| Control / Display | What It Does in Business Terms |
|---|---|
| **Tenant Dropdown (`All Tenants` / `ai-learning` / `marketing-engine`)** | Filters the entire cockpit to one product line or shows all products together. |
| **Role Badge (`Commander` / `Specialist` / `Viewer`)** | Shows your authority level (RBAC). Only a **Commander** can flip Circuit Breakers, trigger Rollbacks, or Verify & Close Problems. |
| **Refresh & Runbooks & Docs** | Reloads live telemetry or opens step-by-step emergency playbooks (`billing-stripe`, `classroom-oauth`, `p0-outage`, `backup-restore`, `rollback`). |
| **7 Reliability KPI Cards** | *Highest Active DamageScore* (`0–100`), *Open P0/P1 Problems*, *Release Readiness* (`GO`/`BLOCKED`), *MTTR* (average fix speed), *MTBF* (uptime reliability), *Cost Watchdog Status*, and *Backup Verification SLA* (`26h` cadence). |
| **Active Problems & Incidents List** | Sorted highest DamageScore first. Each card displays Severity (`P0`–`P3`), occurrence count, route, and action buttons: **Diagnose / Workaround** (log root cause & temporary fix), **Regression Sign-Off** (opens formal sign-off modal), and **Verify & Close** (Commander-only final closure). |
| **Remote Circuit Breakers (`Active` ↔ `Tripped OFF`)** | Emergency kill-switches for risky paid or external subsystems (e.g., pausing paid AI add-ons, free trials, or Classroom sync during an upstream outage) while keeping the rest of AI Learning online cleanly. |
| **Cost Watchdog & Backup SLA (`Verify Backup Now`)** | Tracks whether free-trial usage is staying safely below paid revenue and confirms your Firestore database backups are fresh (< 26 hours old). Click **Verify Backup Now** after a scheduled backup check. |
| **Route & Device Hotspots (`Run Probes Now`)** | Shows which URLs or device types (iOS Safari, Android Chrome, Desktop) generate the most faults. Click **Run Probes Now** to fire live synthetic health checks immediately. |
| **Release Readiness (`Open Release Hub`)** | Displays the latest automated Tier 0/1/2 verdicts synced straight from Tab 1. |
| **1-Click Rollback Registry (`Rollback`)** | Lists every tagged release (`v1.0.0`, `v1.0.1`) with a Commander-only **Rollback** button to revert instantly if a live deploy misbehaves. |
| **Escalation Cascade Log** | Audit trail of every automated `P0`/`P1` alert sent (Email / Webhook / SMS) so you can confirm alerts reached you. |

### How to Enter & Maintain It
- **How to enter:** Click **🛡️ Problem Management (PME)** in the top switcher (or open `/pme`).
  - *Local Command Hub:* Auto-authenticated as **Commander** — no token needed.
  - *Standalone Deployed Cloud URL (production):* Paste your Firebase **Operator ID Token** into the login gate and click **Authenticate**.
- **What to enter to maintain it:**
  - **When fixing a `P0`/`P1` or Shared-Core problem:** Click **Regression Sign-Off** and enter:
    1. **Fix Version** in SemVer format (e.g., `v1.0.1`),
    2. **Tested Suites** (comma-separated, e.g., `syntax, secret-guard, pme-unit, preview-smoke`),
    3. Tick **Knock-on regression check passed** (confirming zero breakage in sibling modules),
    4. Short **Verification Notes**, then click **Approve & Record Sign-Off**.
  - **Routine weekly check:** Confirm `0` open `P0`/`P1` items, `Cost: Nominal`, and `Backup: Fresh` (click **Verify Backup Now** if overdue).
  - **Emergency:** Flip the relevant **Circuit Breaker** to `Tripped (OFF)` first to stop bleeding/errors, then **Rollback** if needed.

---

<a id="marketing-engine"></a>
## 4. Marketing Engine (Tab 3)

### Business Purpose
Your **zero-spam, human-controlled growth & creator partner desk**. AI drafts multilingual marketing posts and creator outreach messages, **but nothing ever publishes or sends without your explicit approval**. It measures **real paying outcomes** (sign-ups → activated lessons → first Stripe top-up → Net Revenue) rather than vanity clicks.

### Displays & Buttons (4 Sub-Tabs)

#### Sub-Tab A: Creative Queue (*Human-in-the-Loop Publishing*)
| Control / Display | What It Does in Business Terms |
|---|---|
| **Language Pills (`All`, `EN`, `ไทย`, `中文`, `العربية`) & Status Filter** | Filters draft posts by language or workflow stage (`Pending`, `Approved`, `Edited`, `Skipped`, `Published`). |
| **+ Generate Multilingual Batch** | Generates a fresh batch of ready-to-review posts, carousels, and 60-second video scripts (ideal for Google Flow clips!) across EN, Thai, Chinese, and Arabic — every draft lands as **Pending** (never auto-posted). |
| **Queue Cards & Live Phone Preview** | Click any card to inspect the exact mobile layout, hook line, and call-to-action link on the right, then click **Approve**, **Edit** (opens title/body editor → **Save & Approve**), **Skip**, or **Publish**. |

#### Sub-Tab B: Twin Lead Funnels
| Control / Display | What It Does in Business Terms |
|---|---|
| **Side-by-Side Flagship Funnel Cards** | Compares your two primary acquisition engines head-to-head: **(1) Free CEFR Level Check (`/level-test`)** vs. **(2) Give-$3 / Get-$3 Partner & Referral Loop** — showing Leads, Conversions, Conversion Rate %, and Net Revenue (`$`). |

#### Sub-Tab C: Real-Outcome Attribution
| Control / Display | What It Does in Business Terms |
|---|---|
| **Stage KPI Strip** | Tracks real movement through every business milestone: *Placement Completed → Signed Up → Activated (First Lesson) → Classroom Pushed → First Purchase (Stripe Top-Up) → Net Revenue*. |
| **UTM Source & Campaign Table** | Tells you exactly which channel & campaign (e.g., `youtube` / `founding_wisdom_01`, `facebook` / `flow_demo`) generated real paying teachers — so you double down on winners and cut waste. |
| **Partner & Referral Code Table** | Shows leads, paid conversions, and Net Revenue earned per creator's unique `Ref Code` and tier (`10%+1%` Standard vs `50%` High Master Creator). |

#### Sub-Tab D: Partner & Creator CRM
| Control / Display | What It Does in Business Terms |
|---|---|
| **Platform / Tier / Status Filters** | Slices your 30+ verified YouTube & TikTok ESL creators by platform, commission tier, and outreach status (`New`, `Invited`, `Active`, `Vetted 50%`). |
| **Outreach Draft** | Generates a personalized invitation email/DM (pre-filled with their unique referral link and Give-$3/Get-$3 terms) ready for you to review and copy/send. |
| **Mark Invited** | Advances a creator's status from `New` → `Invited` once you've sent their message so you never double-message anyone. |
| **Vet 50%** | Promotes a proven top creator from Standard (`10% Tier 1 + 1% Tier 2`) to **High Master Creator (`50%` Tier 1 net-profit share)**. |

### How to Enter & Maintain It
- **How to enter:** Click **📣 Marketing Engine** in the top switcher (or open `/marketing`).
  - Select the active **Tenant** (`ai-learning`) and **Console Language** (`EN` / `ไทย` / `中文` / `العربية`) at top-right.
  - **Operator Key button:** On localhost, your admin key is injected automatically if set in environment; on deployed cloud hosting, click **Operator Key**, paste your `X-Admin-Key`, and click **Save for Session** (stored only in browser session memory, cleared when you close the tab).
- **What to enter / maintain (Weekly 15-Minute Growth Routine):**
  1. Open **Creative Queue** → click **+ Generate Multilingual Batch** → **Edit** or **Approve** the strongest 2–3 posts/scripts (pair 60s scripts with your Google Flow videos!).
  2. Open **Partner & Creator CRM** → filter `Status: New` → click **Outreach Draft** on 3–5 creators → send → click **Mark Invited**.
  3. Open **Real-Outcome Attribution** → check which `UTM` campaigns and `Ref Codes` drove `First Purchase` & `Net Revenue`.

---

<a id="glossary"></a>
## 5. Plain-English Glossary of Names, Acronyms & Mnemonics

| Term / Mnemonic | Stands For | Plain-English Business Meaning |
|---|---|---|
| **SPOR** | Single Point of Reference | One authoritative screen (PME) for every operational fault, outage, and release gate — so nothing gets lost in emails or chat logs. |
| **PME** | Problem Management Engine | Your isolated reliability & incident-response engine (`Tab 2`). |
| **DamageScore** | Live Impact Score (`0–100`) | Priority number combining severity, affected users, and recurrence. Always fix the highest DamageScore first. |
| **P0 / P1 / P2 / P3** | Priority / Severity Levels | **P0:** Emergency (outage or billing/money broken — immediate alert). **P1:** High (major feature broken, e.g., Classroom sync or quota exhausted). **P2:** Medium (early warning, e.g., Supadata at 80% quota). **P3:** Low (minor cosmetic/edge issue). |
| **MTTR** | Mean Time to Resolution | Average minutes it takes from a problem appearing to a verified fix going live. Lower is better. |
| **MTBF** | Mean Time Between Failures | Average hours the system runs cleanly between P0/P1 incidents. Higher is better. |
| **SLA** | Service-Level Agreement | Internal reliability promise (here: database backups must stay fresher than **26 hours**). |
| **Circuit Breaker** | Remote Kill-Switch | A safe toggle that turns off one failing feature (like paid AI chat or free trials) in seconds without taking down the whole app. |
| **Release Gatekeeper** | Automated Ship Blocker | Script in PME that blocks a deploy (`NO-GO`) if any unresolved `P0`/`P1` lacks a formal Regression Sign-Off or if static/security checks fail. |
| **MOT** | Ministry of Transport Test *(UK)* | Used here as a friendly nickname for **Tier 2 Full Pre-Prod MOT** — the thorough roadworthiness check before launching to paying customers. |
| **Tier 0 / 1 / 2** | Release Test Escalation Levels | **Tier 0:** 60s local checks (`$0`). **Tier 1:** Live preview browser test drive (`~4m`). **Tier 2:** Full pre-production sign-off. |
| **CDP** | Chrome DevTools Protocol | Headless Chrome automation used in Tier 1 to actually render your pages on Desktop, Portrait Phone, and Landscape Phone and check for JS/layout errors. |
| **ops/v1 & events-v1** | Cross-Repo Event Contracts | Standardized JSON message formats so AI Learning can send incident alerts to PME (`ops/v1`) and conversion milestones to Marketing Engine (`events-v1`) cleanly. |
| **RBAC** | Role-Based Access Control | Permission tiers in PME: **Viewer** (read-only), **Specialist** (diagnose & submit sign-offs), **Commander** (full authority: circuit breakers, rollbacks, final closure). |
| **SemVer** | Semantic Versioning (`vX.Y.Z`) | Standard release numbering: `v1.0.0` (major launch), `v1.0.1` (bug fix patch), `v1.1.0` (new feature). |
| **UTM** | Urchin Tracking Module | Standard tags on marketing links (`?utm_source=youtube&utm_campaign=flow_demo`) that prove which post produced paying customers. |
| **CRM** | Customer / Creator Relationship Manager | Your organized directory of YouTube/TikTok ESL creators (`Tab 3 → Partner & Creator CRM`) tracking outreach status and commission tier. |
| **HMC** | High Master Creator (`50%`) | Invitation-only vetted partner tier earning **50% Tier-1 net-profit share** (vs. standard **10% Tier 1 + 1% Tier 2**). |
| **PLG** | Product-Led Growth | Growth driven by the product itself (free `/level-test` + `/starter-library` + Give-$3/Get-$3 referrals) rather than heavy paid ads. |
| **CEFR (`A0–C2`)** | Common European Framework of Reference | International English proficiency scale from **A0** (Absolute Beginner) and **A1/A2** through **B1/B2** to **C1/C2** (Mastery). |
| **QA** | Quality Assurance | Pre-release testing using your dedicated multi-user QA roster so real customer accounts are never polluted. |
| **GDPR** | General Data Protection Regulation | Privacy law requiring clean, verified account closure and personal-data anonymization when a user deletes their account. |
| **RTL** | Right-to-Left | Arabic script reading/layout direction (`dir="rtl"`), automatically verified during Tier 1 browser checks. |
| **Supadata** | YouTube Transcript API | Managed caption-fetching service backed by our Firestore forever cache (`youtube_transcripts/{videoId}`), monitored automatically by PME alerts (`P2` at 80%, `P1` on exhaustion). |

---

## 6. Recommended Weekly Maintenance Cadence (15–20 Minutes Total)

1. **After any feature update:** Open Central Command Hub → run **Quick Check (Tier 0)** → confirm **GO — SHIP READY**.
2. **Before showing beta teachers:** Run **Preview Test Drive (Tier 1)** → open **Preview Sign-In** to spot-check.
3. **Monday morning Ops check (3 min):** Click **🛡️ Problem Management (PME)** → verify `0` Open `P0/P1`, `Cost: Nominal`, `Backup: Fresh`.
4. **Monday morning Growth check (10 min):** Click **📣 Marketing Engine** → approve 2–3 drafts in **Creative Queue**, message 3–5 new creators in **Partner & Creator CRM**, and review **Real-Outcome Attribution**.
5. **Before live production launch:** Run **Full Pre-Prod MOT (Tier 2)** and verify all calendar gates in your `v1.0.0` launch schedule.
