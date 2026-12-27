# AI Learning — Automated Test Requirements & Traceability Matrix

> **Auto-Synced From Live Test Suites:** `12` suites · **`97` named subtests**  
> **Interactive Live Walkthrough Viewer:** `http://127.0.0.1:4177/vault/test-matrix` (watch every subtest below execute and light up green/red in real time!)

---

## T0-STATIC — Static Quality, Syntax, Zero-Blur, Secret Guard & Living Docs Parity *(Tier 0 · Security & Quality Gates)*
- **File:** [`tests/regression/static_release_gates.test.mjs`](../tests/regression/static_release_gates.test.mjs)
- **Business Requirement:** Prevents broken JavaScript, leaked API keys, mobile GPU blur drains, technical jargon leaks, and out-of-sync User Manuals/Living Avatars from ever reaching Staging or Live.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `GATE-1` | 100% ES-module syntax check across all functions/ and public/js/ files | Checks every frontend & backend ES-module file parses with zero syntax errors before deployment. | [L34](../tests/regression/static_release_gates.test.mjs#L34) |
| `GATE-2` | Zero frosted glass (backdrop-filter) & zero runtime Tailwind CDN across public/ | Prevents GPU-draining frosted glass blurs in Layer 3 and bans slow runtime Tailwind CDN scripts. | [L51](../tests/regression/static_release_gates.test.mjs#L51) |
| `GATE-3` | Zero visible 'CDN' technical jargon in user-facing UI text | Ensures internal tech jargon like 'CDN' never leaks into teacher- or student-facing screens. | [L71](../tests/regression/static_release_gates.test.mjs#L71) |
| `GATE-4` | Single unified soundEngine.js cache-buster version across all Layer 3 session modules | Verifies all student session modules load the exact same soundEngine cache-buster version. | [L98](../tests/regression/static_release_gates.test.mjs#L98) |
| `GATE-5` | Secret Guard — zero hardcoded private keys, Stripe live/test secrets, or Gemini API keys in source | Scans the codebase so no private keys, Stripe secrets, or Gemini API keys are ever hardcoded. | [L116](../tests/regression/static_release_gates.test.mjs#L116) |
| `GATE-6` | Media Diet Gate & 3-Way Living Documentation presence | Enforces strict media file size caps and confirms core documentation files remain present. | [L137](../tests/regression/static_release_gates.test.mjs#L137) |
| `GATE-7` | Living Docs & Avatar Pointer Parity (StudioGuide <-> studioGuideAi <-> guide.html <-> DOM selectors) | Enforces 3-way Living Documentation parity across guide.html, StudioGuide, studioGuideAi, and live DOM selectors. | [L160](../tests/regression/static_release_gates.test.mjs#L160) |

## T0-BILLING — Pay-As-You-Go Margin, Stripe Security & Zero-Unbilled-AI Audit *(Tier 0 · Billing & Profitability)*
- **File:** [`tests/regression/billing_transactions.test.mjs`](../tests/regression/billing_transactions.test.mjs)
- **Business Requirement:** Guarantees every AI, image, TTS, and search call earns net profit after Stripe/overhead fees, blocks open-redirect attacks, enforces the $10 minimum top-up floor, and audits for zero unbilled API calls.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `BIZ-1` | Every paid AI/Media/TTS/Search operation yields strictly positive net margin over raw Google bill | Proves every paid AI, image, TTS, and search call generates net profit above Google's raw bill. | [L34](../tests/regression/billing_transactions.test.mjs#L34) |
| `BIZ-2` | estimateOperationCost maxHoldUsd includes 15% variable safety buffer and exact platform fee | Verifies pre-authorization holds include the 15% safety buffer and exact lesson platform fee. | [L105](../tests/regression/billing_transactions.test.mjs#L105) |
| `BIZ-3` | Stripe multi-currency minor units handle 2-decimal (USD/GBP/THB/EUR) and zero-decimal (JPY/KRW) accurately | Confirms Stripe currency conversion handles 2-decimal (USD/GBP/THB) and 0-decimal (JPY/KRW) currencies accurately. | [L117](../tests/regression/billing_transactions.test.mjs#L117) |
| `BIZ-4` | Stripe 48h pre-charge email HMAC action tokens verify valid actions and reject tampered/expired tokens | Verifies 48-hour auto-top-up email confirmation links reject tampered or expired tokens. | [L135](../tests/regression/billing_transactions.test.mjs#L135) |
| `BIZ-5` | Stripe redirect origin & returnPath sanitizers block open-redirect attacks | Ensures Stripe checkout redirects only return to approved live or staging domains (blocking open redirects). | [L157](../tests/regression/billing_transactions.test.mjs#L157) |
| `BIZ-6` | Stripe top-up floor (>= $10 USD) & settled-funds-only idempotency contract present in stripePayments.js | Enforces the $10 minimum top-up floor and settled-funds-only credit rule inside stripePayments.js. | [L174](../tests/regression/billing_transactions.test.mjs#L174) |
| `BIZ-7` | Zero Unbilled AI/Image/TTS Calls Static Audit across entire functions/ tree | Audits every Cloud Function file so zero AI, image, or TTS calls ever bypass billingService.js. | [L182](../tests/regression/billing_transactions.test.mjs#L182) |
| `BIZ-8` | Promo credits never generate referral commissionable net profit | Guarantees free promotional credits never generate cash referral commissions. | [L223](../tests/regression/billing_transactions.test.mjs#L223) |

## T0-CLASSROOM — Google Classroom Sync, 90/10 Weighted Grading & Roster Reconciliation *(Tier 0 · Google Classroom & Grading)*
- **File:** [`tests/regression/classroom_sync_e2e.test.mjs`](../tests/regression/classroom_sync_e2e.test.mjs)
- **Business Requirement:** Verifies tamper-proof Classroom tokens, exact client/server 90/10 weighted grading (75% Core / 25% Games + 10% Order), gradebook syncing, offline beacons, and authoritative roster diffing.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `GC-1` | AES-256-GCM Classroom token encrypt/decrypt round-trip & tamper rejection | Verifies AES-256-GCM Classroom assignment tokens encrypt, decrypt, and reject any 1-character tampering. | [L42](../tests/regression/classroom_sync_e2e.test.mjs#L42) |
| `GC-2` | HMAC-SHA256 bound sendBeacon token binds attemptId + studentUid + lessonId and blocks replay/tampering | Verifies signed unload beacons bind attemptId, studentUid, and lessonId to block cross-lesson replay. | [L57](../tests/regression/classroom_sync_e2e.test.mjs#L57) |
| `GC-3` | Client <-> Server 90/10 Weighted Auto-Grading Math Parity across full progression, skipped tabs, 75/25 core/game weighting & 60/40 acoustic blend | Verifies exact client/server parity on 90/10 weighted grading (75% Core / 25% Games + 10% Order) and 60/40 acoustic blend. | [L77](../tests/regression/classroom_sync_e2e.test.mjs#L77) |
| `GC-4` | Full Google Classroom Gradebook Sync simulation (cached roster, live lookup fallback, missing entry, OAuth failure) | Simulates full Google Classroom gradebook syncing, roster fallbacks, missing submissions, and expired OAuth tokens. | [L116](../tests/regression/classroom_sync_e2e.test.mjs#L116) |
| `GC-5` | beaconLessonProgress HTTP endpoint enforces CORS, POST method, lessonId, and signed beacon verification | Verifies the beaconLessonProgress HTTP endpoint enforces CORS, POST method, and signed token verification. | [L216](../tests/regression/classroom_sync_e2e.test.mjs#L216) |
| `GC-6` | Full-stack Classroom synchronicity contract (traffic-light reconciliation, offline OAuth, 15-min timeout sweeper & Wi-Fi queue) | Checks traffic-light Classroom reconciliation, offline OAuth refresh, 15-minute timeout sweeper, and offline Wi-Fi queue. | [L242](../tests/regression/classroom_sync_e2e.test.mjs#L242) |
| `GC-7` | reconcileAuthoritativeRoster archives dropped Classroom students cleanly, preserves pre-enrolled & restores re-joined students | Verifies roster sync archives dropped Classroom students cleanly while restoring returning students' history. | [L267](../tests/regression/classroom_sync_e2e.test.mjs#L267) |
| `GC-8` | provisionRosterStudentsAsMembers pre-provisions new student members and links existing accounts without overwriting roles | Verifies Classroom roster students are pre-provisioned safely without overwriting existing teacher/admin roles. | [L296](../tests/regression/classroom_sync_e2e.test.mjs#L296) |

## T0-INTAKE-CEFR — Year-Intake CEFR Auto-Grouping & Differentiate by Level *(Tier 0 · Google Classroom & Grading)*
- **File:** [`tests/regression/intake_cefr_grouping.test.mjs`](../tests/regression/intake_cefr_grouping.test.mjs)
- **Business Requirement:** Ensures mixed-ability classes automatically group students by A0–C2 placement bands and assign private CEFR-calibrated lessons strictly to the matching students.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `IG-1` | normalizeCefrBand accepts A0-C2 case-insensitively and rejects invalid strings | Checks CEFR level normalization accepts A0–C2 case-insensitively and rejects invalid bands. | [L19](../tests/regression/intake_cefr_grouping.test.mjs#L19) |
| `IG-2` | summarizeRosterCefrGroups cleanly buckets placed bands and unplaced students | Verifies mixed-level class rosters summarize cleanly by placed CEFR band and unplaced students. | [L28](../tests/regression/intake_cefr_grouping.test.mjs#L28) |
| `IG-3` | applyPlacementToRoster updates existing Classroom student without duplicates and preserves googleUserId | Verifies saving a student's placement band updates their roster record without duplicates. | [L45](../tests/regression/intake_cefr_grouping.test.mjs#L45) |
| `IG-4` | resolveTargetedClassroomAssignees selects ONLY active Google Classroom studentIds matching targetCefrGroup | Verifies private Classroom assignments target ONLY active students matching that CEFR level. | [L67](../tests/regression/intake_cefr_grouping.test.mjs#L67) |
| `IG-5` | buildCefrCloneTitle cleanly replaces existing CEFR suffixes without stacking | Verifies differentiating a lesson replaces its CEFR suffix cleanly without stacking duplicate tags. | [L89](../tests/regression/intake_cefr_grouping.test.mjs#L89) |
| `IG-6` | sanitizeEnabledTabsForCefr auto-simplifies A0 differentiated lessons while keeping full tabs for A1-C2 | Verifies A0 differentiated lessons automatically omit heavy grammar tabs while keeping full tabs for A1–C2. | [L95](../tests/regression/intake_cefr_grouping.test.mjs#L95) |

## T0-PEDAGOGY — Word-Clearing Validator, Vocab Highlighting, TTS Sanitizer, A0 Pedagogy & GDPR Closure *(Tier 0 · Pedagogy & Student UX)*
- **File:** [`tests/regression/word_clearing_and_puzzles.test.mjs`](../tests/regression/word_clearing_and_puzzles.test.mjs)
- **Business Requirement:** Protects deep learning quality: real-time 3-sentence mastery checking, exact word-boundary highlighting (no 'her' inside 'Here'), icon-free British RP speech, A0 zero-jargon beginner boards, and UK GDPR erasure.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `PED-1` | sentenceChecker accepts valid sentences across exact, regular, irregular & silent-e inflections | Verifies the 3-sentence word-clearing validator accepts valid inflections (walked, bought, studying, reducing). | [L31](../tests/regression/word_clearing_and_puzzles.test.mjs#L31) |
| `PED-2` | sentenceChecker rejects missing keyword, near-typo, grammar errors, fragments & gibberish | Verifies missing keywords, spelling typos, broken auxiliaries, fragments, and gibberish are caught gently. | [L42](../tests/regression/word_clearing_and_puzzles.test.mjs#L42) |
| `PED-2B` | sentenceChecker catches verb complements, missing articles, missing be-verb & typos without false positives | Verifies real-world ESL grammar errors (like 'I enjoy to swim' or missing articles) are caught without false positives. | [L67](../tests/regression/word_clearing_and_puzzles.test.mjs#L67) |
| `PED-3` | checkAllThreeSentences enforces 3 distinct passing sentences before unlocking Word Inspector | Verifies Wordsearch hint penalties, 3-letter click selection, and 8-direction ray highlighting contracts. | [L107](../tests/regression/word_clearing_and_puzzles.test.mjs#L107) |
| `PED-4` | Wordsearch Hint-anchor, Crossword index parity & Discover/Games completion contracts intact | Verifies UK GDPR Section 6D account closure grace periods, community archiving, and statutory retention rules. | [L132](../tests/regression/word_clearing_and_puzzles.test.mjs#L132) |
| `GDPR-1` | Section 6D Account Closure preserves eternalised lessons, deletes private lessons & enforces 30-day grace | Verifies this automated contract passes without regression before release. | [L151](../tests/regression/word_clearing_and_puzzles.test.mjs#L151) |
| `PED-5` | highlightVocabClientSide & sentenceChecker never false-match pronoun/short-word prefixes (her!=here, us!=uses) | Verifies word-boundary vocab highlighting never falsely links 'her' inside 'Here' or 'us' inside 'uses'. | [L171](../tests/regression/word_clearing_and_puzzles.test.mjs#L171) |
| `PED-6` | sanitizeTextForTts strips emojis, silhouettes, and arrows without speaking icon names | Verifies emoji icons and arrows are stripped before TTS so speakers never read 'bust in silhouette' or 'right arrow'. | [L203](../tests/regression/word_clearing_and_puzzles.test.mjs#L203) |
| `PED-7` | A0 beginner zero-explanation guards & Word-Panel avatar stop-on-close / 2-intro cap intact | Verifies A0 zero-jargon Listen & Repeat boards, beginner prompt rules, and Word-Panel avatar stop/intro-cap behavior. | [L211](../tests/regression/word_clearing_and_puzzles.test.mjs#L211) |

## T0-PLACEMENT — Adaptive CEFR Level Check (A0–C2 Computer-Adaptive Testing) *(Tier 0 · Pedagogy & Student UX)*
- **File:** [`tests/regression/adaptive_placement.test.mjs`](../tests/regression/adaptive_placement.test.mjs)
- **Business Requirement:** Verifies that the free 2-minute Level Check drops absolute beginners gently to A0 without intimidating them and rapidly calibrates fluent C2 speakers in under 9 questions.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `CAT-1` | question bank has 42 balanced items (6 per CEFR band across 3 skills) | Verifies the adaptive Level Check bank holds 42 balanced items across A0–C2 and 3 language skills. | [L34](../tests/regression/adaptive_placement.test.mjs#L34) |
| `CAT-2` | pure beginner (misses everything) drops straight to A0, never sees B1+, stops early at 7 questions | Verifies an absolute beginner missing every question drops gently to A0 and finishes early at 7 questions. | [L45](../tests/regression/adaptive_placement.test.mjs#L45) |
| `CAT-3` | true A0 student (only gets A0 right) places at A0 and never sees B1+ | Verifies a true A0 learner places accurately at A0 and never encounters intimidating B1+ items. | [L53](../tests/regression/adaptive_placement.test.mjs#L53) |
| `CAT-4` | fluent C2 student leaps rapidly to C2 and confirms C2 cleanly in <= 9 questions | Verifies a fluent C2 learner ramps rapidly and confirms C2 cleanly within 9 questions. | [L60](../tests/regression/adaptive_placement.test.mjs#L60) |
| `CAT-5` | mid-level students (A1, A2, B1, B2, C1) calibrate accurately to their band | Verifies every intermediate band (A1, A2, B1, B2, C1) calibrates cleanly to its exact CEFR level. | [L67](../tests/regression/adaptive_placement.test.mjs#L67) |

## T0-YOUTUBE — YouTube Caption Sync, Non-Overlapping Clips & Supadata Cost Guard *(Tier 0 · YouTube & Media Sync)*
- **File:** [`tests/regression/youtube_transcript_sync.test.mjs`](../tests/regression/youtube_transcript_sync.test.mjs)
- **Business Requirement:** Ensures YouTube video lessons slice cleanly on exact sentence boundaries with zero overlapping clips, bills Supadata lookups profitably, and alerts PME before monthly quotas run dry.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `YT-1` | parseYouTubeCaptionXml parses Format 3 manual + ASR <s> word tags, decodes entities, strips [Music], and clamps overlaps | Verifies modern YouTube Format 3 word-level captions parse cleanly, strip [Music], and clamp overlaps. | [L11](../tests/regression/youtube_transcript_sync.test.mjs#L11) |
| `YT-2` | parseYouTubeCaptionXml falls back cleanly to legacy Format 1 <text> XML | Verifies clean fallback to legacy YouTube Format 1 caption XML. | [L30](../tests/regression/youtube_transcript_sync.test.mjs#L30) |
| `YT-3` | snapVideoClipsToTranscriptBoundaries recovers from multi-second timestamp drift using content-aware word anchor | Verifies content-aware word snapping recovers from multi-second YouTube timestamp drift. | [L39](../tests/regression/youtube_transcript_sync.test.mjs#L39) |
| `YT-4` | normalizeContiguousTimedLines & sanitizeVideoClips clamp stretched lines and drop 40s silent jumps so clips keep crisp stop points | Verifies silent jumps over 40s are dropped so video clips end crisply at real speech stops. | [L60](../tests/regression/youtube_transcript_sync.test.mjs#L60) |
| `YT-5` | normalizeSupadataSegments converts millisecond offsets, strips [Music], decodes entities, and clamps overlaps | Verifies Supadata transcript segments convert milliseconds cleanly and remove non-speech tags. | [L86](../tests/regression/youtube_transcript_sync.test.mjs#L86) |
| `YT-6` | billingService bills uncached Supadata transcriptLookups with guaranteed positive overhead margin | Verifies uncached Supadata lookups are billed with guaranteed positive net margin. | [L100](../tests/regression/youtube_transcript_sync.test.mjs#L100) |
| `YT-7` | evaluateSupadataOpsAlert triggers P2 warning at 80% monthly quota (once) and P1 on HTTP 402/429/401 | Verifies PME ops alerts trigger at 80% monthly Supadata quota (P2) and immediately on HTTP 401/402/429 (P1). | [L121](../tests/regression/youtube_transcript_sync.test.mjs#L121) |
| `YT-8` | snapVideoClipsToTranscriptBoundaries guarantees strictly non-overlapping clips & disjoint timedLines even from overlapping inputs | Verifies video lesson clips and timed lines are strictly non-overlapping with zero repeated dialogue. | [L140](../tests/regression/youtube_transcript_sync.test.mjs#L140) |

## T0-CHALLENGER — Adversarial Challenger Probes (Anti-Exploitation, Attempt-Decay & Budgets) *(Tier 0 · Adversarial & Anti-Abuse)*
- **File:** [`tests/regression/wave1_challenger.test.mjs`](../tests/regression/wave1_challenger.test.mjs)
- **Business Requirement:** Tries to break our own system: tests Gmail alias self-referral exploits, disposable emails, payout thresholds, 50% High Master Creator gating, strict attempt-decay (True/False 0%), and media size budgets.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `CH-1.1` | Billing: calculateCommissionableNetProfitUsd floating-point, zero, negative & full promo credit | Stress-tests commissionable net profit against zero, negative, NaN, Infinity, and full promo-credit edge cases. | [L53](../tests/regression/wave1_challenger.test.mjs#L53) |
| `CH-1.2` | Billing: computeUsageCost applies TopUpCostFactor > 1 and deducts promoCreditUsedUsd | Verifies TopUpCostFactor overhead and promo-credit deductions inside computeUsageCost. | [L103](../tests/regression/wave1_challenger.test.mjs#L103) |
| `CH-1.3` | Anti-Exploitation: Self-referral UID, canonicalizeEmail (+tag/dots/googlemail) & disposable domains | Blocks self-referrals across Gmail dots, +tags, googlemail aliases, and 15+ disposable email domains. | [L127](../tests/regression/wave1_challenger.test.mjs#L127) |
| `CH-1.4` | Payout & Wallet Swap thresholds + High Master Creator 50% gating | Verifies 14-day maturation, $1 wallet swap, $25 Stripe / $50 Wise payout floors, and 50% High Master Creator gating. | [L161](../tests/regression/wave1_challenger.test.mjs#L161) |
| `CH-2.1` | A0 active tab list excludes a_form & d_prac_meaning; g_comp -> k_gap_text -> l_true_false adjacency holds across A0..C2 | Confirms A0 hides heavy grammar tabs and g_comp -> k_gap_text -> l_true_false adjacency holds across A0–C2. | [L213](../tests/regression/wave1_challenger.test.mjs#L213) |
| `CH-2.2` | Unscramble period/punctuation stripping on edge sentences & trailing-whitespace tokens | Verifies Unscramble strips punctuation and trailing-space dots cleanly so no stray period tiles appear. | [L243](../tests/regression/wave1_challenger.test.mjs#L243) |
| `CH-2.3` | Word-Clearing depth strictly capped <= 4, token normalization on empty/huge strings, and $0.00 tier safety | Confirms recursive Word-Clearing caps strictly at Depth 4, sanitizes huge inputs, and protects $0 tier lessons. | [L265](../tests/regression/wave1_challenger.test.mjs#L265) |
| `CH-2.4` | 90/10 weighted grading math boundaries, unopened 0%, tightened attempt-decay contract & 60/40 acoustic blend | Tests 90/10 grading boundaries, unopened 0%, tightened attempt decay (binary T/F 0%, 3+ choices 100/40/0), and 60/40 blend. | [L309](../tests/regression/wave1_challenger.test.mjs#L309) |
| `CH-2.5` | Smart CEFR-change LP validation across all 7x7 (49) CEFR pairs A0..C2 | Tests all 49 (7×7) CEFR change pairs so teachers cannot accidentally downgrade a lesson below its Learning Point. | [L351](../tests/regression/wave1_challenger.test.mjs#L351) |
| `CH-3.1` | Zero backdrop-filter / backdrop-blur anywhere in Layer 3 | Verifies zero backdrop-filter/blur exists anywhere across Layer 3 student screens. | [L379](../tests/regression/wave1_challenger.test.mjs#L379) |
| `CH-3.2` | Waiting-eye media budget (<= 1 MB) and starter_library.json A0..C2 integrity | Enforces <= 1 MB budget on the waiting-eye MP4 and validates all 7 A0–C2 Starter Library JSON lessons. | [L399](../tests/regression/wave1_challenger.test.mjs#L399) |

## T0-MULTITIER — Multi-Tier Top-Up Ladder ($1/$3/$5/$10/$25), FIFO Bucket, 5-Referral Master Creator & Clean Exports *(Tier 0 · Billing & Commercial Exports)*
- **File:** [`tests/regression/multi_tier_topup_exports.test.mjs`](../tests/regression/multi_tier_topup_exports.test.mjs)
- **Business Requirement:** Verifies the 5-tier top-up ladder, nearest-lower floor bracket mapping ($12->$10), purchase-order FIFO $1 Clone Pass bucket, automatic 5-paid-referral 50% Master Content Creator promotion, neutral vs. owned Dual QR attribution, Eco Print PDF, and PowerPoint-clean OpenXML .PPTX exports.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `MT-1` | 5-Tier Ladder definitions ($1 Clone Pass, $3, $5, $10, $25) include PDF/PPTX/Slides on $1 | Verifies all 5 top-up tiers ($1/$3/$5/$10/$25) exist and $1 Clone Pass explicitly includes PDF/Eco PDF/PPTX/Slides. | [L30](../tests/regression/multi_tier_topup_exports.test.mjs#L30) |
| `MT-2` | Non-standard custom amounts map to nearest lower tier bracket ($12->$10, $7->$5, $4->$3) and block $2 | Verifies non-standard amounts map to the nearest lower bracket ($12->$10, $7->$5, $4->$3) and $2 is cleanly blocked. | [L41](../tests/regression/multi_tier_topup_exports.test.mjs#L41) |
| `MT-3` | $1 Clone Pass stays isolated from welcome/referral promos & strictly preserves 0% bonus | Verifies $1 Clone Pass keeps 0% bonus and Give-$3/Get-$3 never double-stacks with Welcome Bonus. | [L67](../tests/regression/multi_tier_topup_exports.test.mjs#L67) |
| `MT-4` | Purchase-order (FIFO) $1 bucket contract exists in stripePayments.js & compileLessonPayload.js | Verifies purchase-order FIFO $1 Clone Pass bucket tracking and public library cloning are wired end-to-end. | [L78](../tests/regression/multi_tier_topup_exports.test.mjs#L78) |
| `MT-5` | Master Content Creator (50%) threshold is strictly 5 unique paid referrals (even $1) with anti-fraud check | Verifies Master Content Creator (50%) requires strictly 5 unique paid referrals (even $1) with anti-fraud deduplication. | [L88](../tests/regression/multi_tier_topup_exports.test.mjs#L88) |
| `MT-6` | Dual QR Attribution stays neutral on platform Free Library lessons and embeds ?ref= on owned/cloned lessons | Verifies Dual QR attribution stays neutral on Free Library lessons and embeds ?ref=<teacherUid> on owned/cloned lessons. | [L104](../tests/regression/multi_tier_topup_exports.test.mjs#L104) |
| `MT-7` | Eco Print PDF & PowerPoint-Clean .PPTX pass strict OpenXML sanitization (zero phantom overrides, duplicate IDs, or 2018 ahyp ext) | Verifies Eco Print PDF and PowerPoint-clean .PPTX pass strict OpenXML sanitization (0 phantom overrides, 0 dup IDs, 0 ahyp ext). | [L113](../tests/regression/multi_tier_topup_exports.test.mjs#L113) |

## T0-UNIT — Wave 1 Core Unit Suite (Tabs, Exports, Referrals & Telemetry) *(Tier 0 · Core Platform Contracts)*
- **File:** [`tests/wave1_unit.test.mjs`](../tests/wave1_unit.test.mjs)
- **Business Requirement:** Validates core lesson tab order, magazine-grade PDF/PowerPoint generation, referral profit-share splits, and fail-open telemetry bridges.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `CHECK` | A1.8 & A1.3/A1.4: Tab order g_comp -> k_gap_text -> l_true_false and A0 tab sanitization | Checks core lesson tab ordering, A0 simplification, and Unscramble punctuation rules. | [L78](../tests/wave1_unit.test.mjs#L78) |
| `A1.6` | Unscramble sanitization strips standalone and trailing periods | Checks core lesson tab ordering, A0 simplification, and Unscramble punctuation rules. | [L95](../tests/wave1_unit.test.mjs#L95) |
| `A4.8` | Smart CEFR-change LP validation blocks lowering below LP, allows raising | Checks smart CEFR-change Learning Point validation. | [L104](../tests/wave1_unit.test.mjs#L104) |
| `A2` | Word-Clearing depth capped <= 4 and heuristic morphology extraction | Checks Word-Clearing depth cap and heuristic prefix/root/suffix extraction. | [L117](../tests/wave1_unit.test.mjs#L117) |
| `A5` | Placement test $0.00 scoring, email gate bypass, and Starter Library JSON schema | Checks zero-cost Placement Test scoring and Starter Library JSON schema. | [L130](../tests/wave1_unit.test.mjs#L130) |
| `A6` | 90/10 Weighted Auto-Grading, Sequential Conformity, 60/40 Acoustic blend & Bound Beacon Token | Checks 90/10 auto-grading, sequential conformity, acoustic blending, and signed unload beacon tokens. | [L178](../tests/wave1_unit.test.mjs#L178) |
| `A7` | Magazine-Grade PDF (%PDF-) & PPTX (PK) exports + deterministic grids & session URLs | Generates real binary PDF and PowerPoint PPTX exports and checks file magic bytes and puzzle grids. | [L200](../tests/wave1_unit.test.mjs#L200) |
| `A8` | Net-Profit separation, Referral 10%/1% & 50% HMC shares, anti-exploitation & account closure | Checks net-profit separation, 10%/1% and 50% High Master Creator splits, anti-abuse, and account closure. | [L223](../tests/wave1_unit.test.mjs#L223) |
| `A9` | Telemetry & Ecosystem Bridge fail-open defaults & strict events/v1 + ops/v1 conformance | Checks telemetry and PME ecosystem bridge fail-open resilience and schema compliance. | [L278](../tests/wave1_unit.test.mjs#L278) |
| `A10` | Multi-Tiered Top-Up Ladder ($1 Clone Pass, $3, $5, $10, $25) & Eco Print PDF | Verifies this automated contract passes without regression before release. | [L320](../tests/wave1_unit.test.mjs#L320) |

## T0-ECOSYSTEM — Cross-Repo Acceptance Contracts (AI Learning / Marketing Engine / PME) *(Tier 0 · Ecosystem & Governance)*
- **File:** [`tests/acceptance/program_acceptance.test.mjs`](../tests/acceptance/program_acceptance.test.mjs)
- **Business Requirement:** Guarantees branch safety, Marketing Engine subject-independence, PME SDK byte budgets, and strict cross-repo contract compatibility.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `CHECK` | Wave 0 Contracts & RELEASE_BOARD.md integrity | Verifies this automated contract passes without regression before release. | [L210](../tests/acceptance/program_acceptance.test.mjs#L210) |
| `CHECK` | Secret Guard & Syntax workflows exist and PASS across all 4 repos | Verifies this automated contract passes without regression before release. | [L289](../tests/acceptance/program_acceptance.test.mjs#L289) |
| `CHECK` | AI TEACHING SYSTEM branch safety & production deploy workflow untouched | Verifies this automated contract passes without regression before release. | [L316](../tests/acceptance/program_acceptance.test.mjs#L316) |
| `CHECK` | AI TEACHING SYSTEM: Zero backdrop-filter/blur in Layer 3 & capped <=12px in Layer 1/2 | Verifies this automated contract passes without regression before release. | [L335](../tests/acceptance/program_acceptance.test.mjs#L335) |
| `CHECK` | AI TEACHING SYSTEM: Waiting Eye MP4 (<= 1 MB) & WebP poster exist and wired | Verifies this automated contract passes without regression before release. | [L376](../tests/acceptance/program_acceptance.test.mjs#L376) |
| `CHECK` | AI TEACHING SYSTEM: Tab ordering (g_comp -> k_gap_text -> l_true_false) & A0 rules | Verifies this automated contract passes without regression before release. | [L393](../tests/acceptance/program_acceptance.test.mjs#L393) |
| `CHECK` | AI TEACHING SYSTEM: LP replacement of Focus, Studio Polish & Sound Motifs | Verifies this automated contract passes without regression before release. | [L452](../tests/acceptance/program_acceptance.test.mjs#L452) |
| `CHECK` | AI TEACHING SYSTEM: Section 6D in terms.html & privacy.html + Static Placement & Starter Library + firebase.json + functions/index.js | Verifies this automated contract passes without regression before release. | [L485](../tests/acceptance/program_acceptance.test.mjs#L485) |
| `CHECK` | Marketing Engine: Core modules are 100% subject-independent | Verifies this automated contract passes without regression before release. | [L572](../tests/acceptance/program_acceptance.test.mjs#L572) |
| `CHECK` | Marketing Engine: Manifest, 30 seeded creators & events/v1 compatibility | Verifies this automated contract passes without regression before release. | [L600](../tests/acceptance/program_acceptance.test.mjs#L600) |
| `PME` | sdk/pme-client.js <= 15,360 bytes raw & gzipped + fail-safe isolation | Verifies this automated contract passes without regression before release. | [L652](../tests/acceptance/program_acceptance.test.mjs#L652) |
| `PME` | ops/v1 manifest compatibility & Release Gatekeeper regression sign-off blocking | Verifies this automated contract passes without regression before release. | [L705](../tests/acceptance/program_acceptance.test.mjs#L705) |

## T1-PREVIEW — Live Staging HTTP, Payload Sanitization, Functions & Arabic RTL Smoke *(Tier 1 · Live Staging Verification)*
- **File:** [`tests/e2e/live_staging_smoke.mjs`](../tests/e2e/live_staging_smoke.mjs)
- **Business Requirement:** Hits the real live Staging deployment over HTTPS to confirm HTTP 200 across all entry pages, sanitized lesson payloads with zero leaked tokens, live Cloud Functions auth checks, and Arabic RTL rendering.

| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |
| :--- | :--- | :--- | :--- |
| `LIVE-1` | All 11 HTML entry points on v1-preview return HTTP 200 with zero runtime Tailwind CDN or blur | Fetches all 11 live Staging HTML pages over HTTPS to confirm HTTP 200 and zero Tailwind CDN or blur. | [L41](../tests/e2e/live_staging_smoke.mjs#L41) |
| `LIVE-2` | Free Starter Library static payload loads all 7 CEFR levels (A0–C2) at $0.00 AI cost | Fetches the live Starter Library JSON over HTTPS and confirms all 7 A0–C2 lessons load cleanly. | [L52](../tests/e2e/live_staging_smoke.mjs#L52) |
| `LIVE-3` | /api/lesson-payload/:id serves sanitized v3 Argument Clinic payload with zero PII/tokens | Checks the live /api/lesson-payload endpoint strips private tokens/PII before serving student JSON. | [L62](../tests/e2e/live_staging_smoke.mjs#L62) |
| `LIVE-4` | Live asia-east2 Cloud Functions endpoints enforce validation & authentication cleanly | Verifies live asia-east2 Cloud Functions reject unauthenticated or malformed calls cleanly. | [L81](../tests/e2e/live_staging_smoke.mjs#L81) |
| `LIVE-5` | PME Runtime Flags fail-open gracefully when endpoint is unreachable or timed out | Verifies PME runtime feature flags fail open gracefully when offline. | [L97](../tests/e2e/live_staging_smoke.mjs#L97) |
| `LIVE-6` | Headless Chrome CDP smoke check on live v1-preview session (console, footer, % Complete, Arabic RTL, zero 'CDN') | Runs a live headless Chrome check on Staging verifying console cleanliness, Arabic RTL, and zero 'CDN' text. | [L110](../tests/e2e/live_staging_smoke.mjs#L110) |
