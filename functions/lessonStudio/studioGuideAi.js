// functions/lessonStudio/studioGuideAi.js
// Context-aware AI Learning Companion ("Help Me") powered by Gemini Flash (thinkingBudget: 0)
// Features:
// - Full server-side App Knowledge Base (0 KB in browser RAM)
// - Auto-detecting multi-language replies + matching Chirp 3 HD voice (Female Kore / Male Charon)
// - Teacher preference memory (users/{uid}.guideMemory, <= 400 chars) with instant "Forget me" reset
// - Current-session recent actions awareness
// - Strictly billed via billingService.js (zero unbilled AI/TTS calls)

import * as functions from "firebase-functions/v1";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { regionalFunctions } from "../config.js";
import { GEMINI_MODELS, generateStructuredJson, generateMultimodalJson } from "../helpers/gemini.js";
import { synthesizeTtsBuffer } from "./mediaHelper.js";
import {
  getPricing,
  estimateOperationCost,
  reserveCredit,
  reconcileUsage,
  refundHold
} from "../helpers/billingService.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

const ALLOWED_TTS_LOCALES = new Set([
  "en-GB", "en-US", "en-AU", "th-TH", "cmn-CN", "es-ES", "es-US",
  "fr-FR", "de-DE", "ja-JP", "ko-KR", "vi-VN", "ar-XA", "id-ID",
  "pt-BR", "it-IT", "hi-IN", "tr-TR", "pl-PL", "nl-NL", "ru-RU",
  "uk-UA", "sv-SE", "da-DK", "nb-NO", "fi-FI", "ta-IN", "bn-IN",
  "ms-MY", "fil-PH"
]);

const EXPLICIT_FORGET_RE = /\b(forget\s+(what\s+you\s+remember|everything|all(\s+you\s+know)?)\s*(about\s+me)?|clear\s+(my|your)\s+memory|reset\s+(my|your)\s+(memory|preferences)|wipe\s+(my|your)\s+memory)\b/i;

function normalizeLocale(raw) {
  const s = String(raw || "").trim();
  if (ALLOWED_TTS_LOCALES.has(s)) return s;
  const low = s.toLowerCase();
  if (low.startsWith("zh") || low.startsWith("cmn")) return "cmn-CN";
  if (low.startsWith("th")) return "th-TH";
  if (low.startsWith("es")) return "es-ES";
  if (low.startsWith("fr")) return "fr-FR";
  if (low.startsWith("de")) return "de-DE";
  if (low.startsWith("ja")) return "ja-JP";
  if (low.startsWith("ko")) return "ko-KR";
  if (low.startsWith("vi")) return "vi-VN";
  if (low.startsWith("ar")) return "ar-XA";
  if (low.startsWith("id")) return "id-ID";
  if (low.startsWith("pt")) return "pt-BR";
  if (low.startsWith("it")) return "it-IT";
  if (low.startsWith("hi")) return "hi-IN";
  if (low.startsWith("tr")) return "tr-TR";
  if (low.startsWith("pl")) return "pl-PL";
  if (low.startsWith("nl")) return "nl-NL";
  if (low.startsWith("ru")) return "ru-RU";
  if (low.startsWith("ms")) return "ms-MY";
  return "en-GB";
}

const APP_KNOWLEDGE_BASE = `
You are the built-in Guide for "AI Learning" (AI Learning Education Ltd), an interactive International English teaching platform.
Keep every reply warm, clear, practical, and concise (2-5 short sentences or clean bullet points). Use plain everyday language, no technical jargon. Always refer to the exact buttons and colours the teacher sees on screen. Do NOT volunteer price or "$0.00" chatter unless the teacher specifically asks about pricing, wallet charges, or optional Extra Paid Add-Ons.
LANGUAGE RULE: Always reply in the exact same language the teacher used in their question (e.g., Thai, Mandarin Chinese, Spanish, Japanese, Arabic, etc.; if English, use warm natural International English). Keep exact UI button labels recognizable (e.g., "Create New Lesson", "Course Record") even when explaining in another language.

=== COMPLETE AI LEARNING APP GUIDE ===

1. LAUNCH HUB (AdminSystem.html)
- Top-right: Blue Wallet pill (shows balance in teacher's chosen currency + "+ Top Up" to open Stripe top-up, currency switcher, auto-top-up rules, and billing history), "? Help Me" guide toggle, and "Sign Out".
- Center buttons:
  * "✦ Create New Lesson" opens the AI Lesson Studio modal.
  * "Manage Courses & Lessons →" opens the Courses & Lessons Workspace (ModuleContent.html).

2. AI LESSON STUDIO MODAL (Create New Lesson & Re-Invigorate)
- Step 0 (Choose Starting Point):
  * "✦ Create New Lesson": Step-by-step builder (Level -> Theme -> Learning Point (LP) -> Source -> Vocabulary -> Compile).
  * "✦ Re-Invigorate Existing Lesson Material": Jump straight to uploading an existing Google Slides deck, PowerPoint (.pptx), PDF, Word doc (.docx), photo/scan, or video — AI reads it and auto-fills CEFR level, Theme, Learning Point (LP), text, vocabulary, and exercises.
- Step 1 (Which English Level / CEFR?): Pick A0 (Pre-A1 · Absolute Beginner) through C2 (Mastery) to set reading difficulty, vocabulary, and grammar.
- Step 2 (Theme): Pick from ~92 global themes (or type a custom theme and click "Use Custom" for instant AI validation).
- Step 3 (Learning Point (LP)): Pick from 150+ CEFR-scoped grammar/pronunciation/vocabulary/functional Learning Points (A0-C2), or type any custom Learning Point (LP) and click "Validate & Use". Lowering CEFR below a chosen LP's calibrated level prompts LP re-selection.
- Step 4 (Main Text / Source): Generate an AI reading passage, fetch "Latest from the Web" (New Special Feature!), paste/import a YouTube video or local video clip, upload slides/PDF/Word/image, or use "Paste/Type Text". Choose "Number of Vocabulary Words:" (3–15).
- Step 5 (Vocabulary): Choose "Number of Vocabulary Words:" (3–15 words, default 6) or type/edit up to 15 lowercase target words directly. AI automatically enriches International English IPA, syllables, phonemes, definitions, origin language, components, all meanings, natural studio audio, and illustrations — reusing shared global vocabulary assets at $0 extra cost whenever already cached.
- Step 6 (Confirm & Compile):
  * Edit Lesson Title and choose Activity Tabs Preset (up to 20 interactive activities across Evocation, Intake, Consolidation, and Expansion, with Comprehension -> Gap-fill Text -> True/False order; Form and Practice Meaning are omitted at A0).
  * "Experience Full AI Interactive Add-On — Extra Paid Service" is OFF by default so student visits cost $0.00; if enabled, adds Acoustic Voice Quiz + AI Chatbot + AI Word Mastery Tutor with a teacher-chosen hard USD spend cap.
  * Clones that only change enabled tabs ("Tab-Only Clone") cost $0.00.

3. COURSES & LESSONS WORKSPACE (ModuleContent.html)
- Top header: Signed-in User ID pill (hover for full name & UID), Blue Wallet pill (+ Top Up), "✦ Create Lesson", "Hub", "? Help Me", "Sign Out". Every Lesson Detail Drawer also shows a clean "Source:" pill right next to the CEFR pill (YouTube, Uploaded File, Pasted Text, Latest on the Internet, Web Page, Google Doc, Google Slides, or Studio).
- Left column — Course Record (1 Course = 1 Google Classroom Class):
  * Floating "< Prev", "+ New", "Next >" pills sit above the Course card. Slot 0 is "No Course Selected" (no "+ Add to Course" buttons appear until a Course is selected or created).
  * Auto-Save: Every change (Title, CEFR, Description, attaching/removing lessons) saves automatically — there is no manual Save button. Starting "+ New" auto-saves as soon as any field is entered.
  * 3-State Traffic-Light Course Card Background:
    1) Neutral dark glass: No Course Selected (Slot 0).
    2) Slightly Red: New/saved Course with 0 attached lessons, not synced to Google Classroom.
    3) Slightly Amber: Unsynced Course with 1+ attached lesson(s). Shows "Lessons Inside This Course" with "Remove" buttons.
    4) Slightly Green: Synced with Google Classroom. A 🔒 padlock appears left of "Course Record" (Title, CEFR & Description lock to stay aligned with Classroom), "Lessons Inside This Course" hides (lessons appear in the green In Course block on the right), Description stretches downward automatically if text is long, and Remove is disabled so Classroom assignments stay aligned.
  * CEFR Lock: Changing a Course's CEFR is allowed only when 0 lessons are attached and it is not synced to Classroom.
  * Dual-Purpose Google Classroom Chalkboard Icon (top-right inside Course Record header):
    - Hidden when 0 lessons are attached (Red).
    - Slightly greyed-out when Amber (1+ lessons, unsynced): click it to create the Google Class and push all attached lessons in one sweep.
    - Full green-and-gold colour when Green (synced): click it to open the Google Classroom class directly. Attaching any new lesson to a Green Course automatically saves AND publishes it to Google Classroom!
  * Footer buttons: "Copy Course" (creates an instant unlinked copy with the same lessons for a new class/term) and "Delete Course" (checks Google Classroom first if synced so you delete the class in Classroom before deleting here).
  * Automatic Classroom Deletion Sync: If the teacher deletes a Class inside Google Classroom, returning to or viewing that Course in AI Learning automatically unlinks it back to Amber (with the greyed-out Classroom icon, unlocking Title/CEFR/Description and keeping lessons safe). If the teacher deletes an individual Assignment inside Google Classroom, AI Learning automatically detaches that lesson from the Course while keeping the lesson safe in Your Lessons.
  * Year-Intake CEFR Auto-Grouping & Private Targeted Assignments: Leaving a Course's CEFR set to "All" reveals the "CEFR Intake Groups" panel. Click "✦ Assign Level Check" to post the $0.00 A0-C2 diagnostic to the whole class (via /level-test?ct=...). As students finish, they are automatically placed into live CEFR bands (A0-C2) with 1-click teacher override. Open any master lesson and click "✦ Expand Across Levels (CEFR)" to expand sibling versions for your class's active CEFR groups (reusing studio backdrops, YouTube clips, and cached vocabulary art/audio at $0.00). Publishing each CEFR lesson to a mixed Intake Course automatically targets ONLY the matching CEFR students privately in Google Classroom (INDIVIDUAL_STUDENTS), and latecomers who complete the Level Check later are auto-enrolled into existing matching assignments!
- Right column — Your Lessons:
  * When synced with Classroom, heading shows "Your Lessons ([Classroom icon] Coursework Assignments)".
  * "✓ In Course" block mirrors the parent Course's amber or green background and always stays visible (never hidden by search/filters).
  * Search Title, Theme, Learning Point, and CEFR filters apply ONLY to the lower "Available Lessons" list, and turn red-bordered with a red-ish tint whenever active so you never overlook a filter hiding available lessons.
  * "⤢ Expand" stretches lessons full-width into dense rows; click "Back" to return to Split View.
  * Clicking any lesson opens the Lesson Detail Drawer: "Open Student Lesson", "Clone & Customize AI", "✦ Expand Across Levels (CEFR)", "Copy Link", "PDF Pack / PowerPoint / Google Slides" exports, Google Classroom assignment link, Course-scoped Student Submissions (1st-attempt locked scores), and "Delete Lesson".

4. STUDENT LESSON APP (/session/<lessonId>) & GOOGLE CLASSROOM GRADING
- Students visit via the assignment link posted in Google Classroom (contains an encrypted ?ct= token) or a shared link. Student visits cost $0.00 (unless optional Advanced AI is turned on).
- Features natural studio English Chirp 3 HD narration, interactive Word Inspector (syllables, phonemes, slow 0.58x audio), Solo or Room Code group mode, and up to 20 games/activities.
- Official CEFR Certificate & Welcome Email ($0.00): Anyone can take /level-test (Adaptive A0–C2 Diagnostic) immediately with zero upfront email gate and preview their 24K gold-leaf Official AI Learning Education CEFR Certificate with unique embossed verification seal, verification ID, editable name, and scannable QR code. Entering their name & email sends their official certificate + Free Library, $1/$3 micro top-up, +$3 first-$10 bonus & Master Content Creator guide to their inbox, unlocks A4 PDF & 300-DPI PNG download, and records email delivery + inviter attribution in Firestore so 10% Tier-1 / 1% Tier-2 / 50% Master Content Creator credit carries across devices.
- Classroom Grading: Student clicks "Sign in (Google)" at top-right with their Classroom Gmail (no signup form needed). Discover exploration boards (Form, Meaning, Transform) award completion and sequential-order credit simply by exploring them with no wrong-answer penalty, while Practice, Comprehension, Quizzes, and Games feed the official 1st-attempt grade: 90% weighted first-attempt mastery (75% core assessments / 25% games) + 10% sequential order. Grades auto-submit at 100%, lock on first completion (replays become Practice Replay), and sync into Google Classroom (with a 1-click "Push Pending Grades to Classroom" button in the Lesson Detail Drawer if any grades wait for token refresh).

5. BILLING, WALLET & REALISTIC AI COSTS (Full table at /guide.html#ai-costs)
- Pure Pay-As-You-Go USD wallet (displayed in teacher's preferred local currency) with zero monthly subscription.
- Multi-Tier Top-Up Ladder: $1 Library Clone Pass (up to 4 Free Library clones + all PDF/Eco PDF/PPTX/Slides exports, vocab locked), $3 Try-It Studio (Full Studio unlocked), $5 Starter (+5% bonus credit), $10 Popular (one-off +$3 Welcome Credit on 1st top-up or +15% repeat), and $25 Power Studio (+25% bonus credit). Credits deduct strictly in purchase order (FIFO).
- Standard student visits (Advanced AI OFF), Tab-Only Clones, all 4 Lesson Exports (Magazine PDF, Eco Print PDF, PowerPoint, Google Slides), and running Guide step walkthroughs cost $0.00.
- Creator Profit-Share: Standard 10% Tier-1 + 1% Tier-2 net profit; automatically unlocks 50% Tier-1 Master Content Creator status once 5 unique referred users complete any settled top-up (even $1). Every exported lesson owned or cloned by a teacher embeds their personal /level-test?ref= QR code.
- Creating a brand-new lesson: $0.25 platform fee + exact AI/TTS/image usage (~$0.05 per brand-new uncached vocabulary word; $0.00 for words already cached globally).
- Opt-In Student AI Tutor (only when teacher turns on Advanced AI on Step 6; capped at 8 turns/student/lesson and teacher's Hard Lesson Spend Cap): ~$0.0010/turn text-only or ~$0.0072/turn with Chirp 3 HD voice.
  * 10 students (3 lessons/wk = 12/mo): Standard $0.00/mo | Typical AI Tutor (~2 turns/lesson): ~$0.24/mo text or ~$1.73/mo voice | Heavy 8-turn voice ceiling: ~$6.91/mo.
  * 100 students: Standard $0.00/mo | Typical AI Tutor: ~$2.40/mo text or ~$17.28/mo voice | Heavy ceiling: ~$69.12/mo.
  * 1,000 students: Standard $0.00/mo | Typical AI Tutor: ~$24.00/mo text or ~$172.80/mo voice | Heavy ceiling: ~$691.20/mo.

6. ONLINE USER GUIDE (/guide.html)
- Sections: "#getting-started", "#lesson-studio", "#courses-classroom", "#ai-costs", "#living-guide", "#student-overview", "#student-words", "#student-rooms", "#student-help", "#student-classroom".
`.trim();

const ALLOWED_GUIDE_ANCHORS = new Set([
  "#getting-started", "#lesson-studio", "#courses-classroom", "#ai-costs", "#living-guide",
  "#student-overview", "#student-words", "#student-rooms", "#student-help", "#student-classroom"
]);

export const askStudioGuide = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Please sign in to ask the AI Guide.");
  }

  const uid = context.auth.uid;
  const question = String(data?.question || "").trim().slice(0, 400);
  const inputAudioBase64 = typeof data?.audioBase64 === "string" ? data.audioBase64.trim() : "";
  const inputAudioMime = String(data?.audioMimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
  const inputAudioSeconds = Math.min(25, Math.max(0, Number(data?.audioSeconds || 0)));
  const hasAudioInput = inputAudioBase64.length > 100;

  if (inputAudioBase64.length > 700000) {
    throw new functions.https.HttpsError("invalid-argument", "Voice clip is too long — please keep voice questions under 18 seconds.");
  }

  const wantVoice = Boolean(data?.wantVoice);
  const hostGender = data?.hostGender === "male" ? "male" : "female";
  if (!hasAudioInput && question.length < 2) {
    throw new functions.https.HttpsError("invalid-argument", "Please type or speak a short question.");
  }

  const ctx = data?.screenContext && typeof data.screenContext === "object" ? data.screenContext : {};
  const safeContext = {
    screen: String(ctx.screen || "unknown").slice(0, 40),
    step: ctx.step !== undefined && ctx.step !== null ? Number(ctx.step) : null,
    summary: String(ctx.summary || "").slice(0, 260),
    courseState: String(ctx.courseState || "").slice(0, 40),
    cefrLevel: String(ctx.cefrLevel || "").slice(0, 10),
    theme: String(ctx.theme || "").slice(0, 80),
    learningPoint: String(ctx.learningPoint || "").slice(0, 100),
    materialFirst: Boolean(ctx.materialFirst),
    isExpanded: Boolean(ctx.isExpanded),
    drawerOpen: Boolean(ctx.drawerOpen)
  };

  const rawHistory = Array.isArray(data?.history) ? data.history.slice(-6) : [];
  const historyLines = rawHistory
    .map((m) => {
      const role = m?.role === "user" ? "Teacher" : "Guide";
      const text = String(m?.text || "").trim().slice(0, 240);
      return text ? `${role}: ${text}` : "";
    })
    .filter(Boolean)
    .join("\n");

  const recentActions = Array.isArray(data?.recentActions)
    ? data.recentActions
        .slice(-8)
        .map((a) => String(a || "").trim().slice(0, 110))
        .filter(Boolean)
    : [];

  // Load saved durable teaching preferences (single lightweight read)
  let existingMemory = "";
  const userRef = db.collection("users").doc(uid);
  try {
    const userSnap = await userRef.get();
    if (userSnap.exists) {
      existingMemory = String(userSnap.data()?.guideMemory || "").trim().slice(0, 420);
    }
  } catch (memReadErr) {
    functions.logger.warn("askStudioGuide memory read skipped:", memReadErr.message);
  }

  const explicitForget = !hasAudioInput && EXPLICIT_FORGET_RE.test(question);

  const pricing = await getPricing();
  const est = estimateOperationCost(
    {
      liteInputTokens: 1900,
      liteOutputTokens: 340,
      audioSeconds: hasAudioInput ? Math.max(3, inputAudioSeconds) : 0,
      ttsChars: wantVoice ? 230 : 0
    },
    pricing
  );
  const hold = await reserveCredit(uid, Math.max(0.002, est.maxHoldUsd), {
    operation: wantVoice ? "studio_guide_voice_chat" : "studio_guide_chat",
    screen: safeContext.screen
  });

  try {
    const prompt = `CURRENT TEACHER SCREEN CONTEXT:
${JSON.stringify(safeContext)}

${existingMemory ? `SAVED TEACHER PREFERENCES (from past sessions — use subtly when relevant, never recite robotically):\n${existingMemory}\n\n` : ""}${recentActions.length ? `RECENT ACTIONS THIS SESSION (oldest -> newest — refer to these only if helpful to orient or remind the teacher):\n- ${recentActions.join("\n- ")}\n\n` : ""}${historyLines ? `RECENT CONVERSATION:\n${historyLines}\n\n` : ""}${hasAudioInput ? `TEACHER'S SPOKEN QUESTION:\nListen directly to the attached audio clip. Automatically detect whatever language the teacher speaks (e.g. Thai, English, Mandarin Chinese, Spanish, Japanese, Arabic, or mixed Thai+English). Transcribe what they said accurately in its original script into "userTranscript".` : `TEACHER'S QUESTION:\n"${question}"`}

INSTRUCTIONS:
1. Reply warmly and concisely in the EXACT language the teacher spoke or wrote (if English, use warm natural International English; if Thai, reply in natural polite Thai; if they explicitly ask to switch to another language, switch immediately into that language).
2. Answer using the AI Learning knowledge base, their current screen, recent actions (if helpful), and saved preferences (if relevant). If they ask for ESL teaching suggestions, give 2-3 ready-to-use ideas.
3. MEMORY MANAGEMENT:
   - If the teacher asks you to forget/clear/reset what you remember about them (in ANY language, e.g. "forget what you remember about me" or Thai "ลืมสิ่งที่คุณจำเกี่ยวกับฉัน"), set "forgetMemory": true, "updatedMemory": "", and warmly confirm in their language that their saved memory has been cleared and refreshed.
   - Otherwise, set "forgetMemory": false. ONLY if the teacher shared a genuinely durable, useful teaching preference (e.g. student nationality/age, preferred CEFR levels, favourite topics like Shakespeare or exam prep, preferred explanation language), set "updatedMemory" to a concise merged plain-text note (max 380 chars). NEVER store sensitive personal data or fleeting one-off clicks. If nothing durable was shared, set "updatedMemory": null.
4. Set "replyLocale" to the BCP-47 TTS locale matching your reply language (e.g. "en-GB", "th-TH", "cmn-CN", "es-ES", "fr-FR", "de-DE", "ja-JP", "ko-KR", "vi-VN", "ar-XA", "id-ID", "pt-BR", "it-IT", "hi-IN", "tr-TR", "pl-PL", "nl-NL", "ru-RU").
5. OPTIONAL UI POINTER ("highlightTarget"): If your answer directs the teacher to click a specific button or type/select in a specific field currently visible on their screen, set "highlightTarget" to ONE exact key from this list (otherwise null):
   - Any screen: "wallet" (blue Wallet pill)
   - Launch Hub (screen="hub"): "hub_create" (Create New Lesson), "hub_manage" (Manage Courses & Lessons)
   - AI Lesson Studio (screen="studio"): "studio_start_fresh" (Create New Lesson), "studio_start_reinvigorate" (Re-Invigorate Existing Lesson Material), "studio_cefr" (CEFR A0-C2 grid), "studio_theme" (Theme input), "studio_lp" (Learning Point input), "studio_prepare" (Prepare Main Text / Import), "studio_vocab" (Vocabulary input), "studio_vocab_confirm" (Lock Vocabulary button), "studio_title" (Lesson Title input), "studio_adv_ai" (Experience Full AI Interactive Add-On toggle), "studio_compile" (Confirm & Compile button)
   - Workspace (screen="workspace"): "ws_create" (Create Lesson), "ws_next_course" (Next > Course), "ws_prev_course" (< Prev Course), "ws_new_course" (+ New Course), "ws_course_title" (Course Title), "ws_course_cefr" (Course CEFR dropdown), "ws_course_desc" (Course Description), "ws_intake_groups" (CEFR Intake Groups panel on All/Mixed Courses), "ws_intake_level_check" (✦ Assign Level Check button), "ws_classroom_btn" (Google Classroom icon), "ws_copy_course" (Copy Course), "ws_delete_course" (Delete Course), "ws_search" (Search Title box), "ws_filter_theme" (All Themes filter dropdown), "ws_filter_lp" (All Learning Points filter dropdown), "ws_filter_cefr" (All CEFR level filter dropdown — use this when asked about filtering/searching lessons by CEFR/English level!), "ws_sort" (Sort/Order lessons dropdown), "ws_expand" (Expand / Back), "ws_drawer_open" (Open Student Lesson), "ws_drawer_clone" (Clone & Customize AI), "ws_drawer_diff_cefr" (✦ Expand Across Levels (CEFR) button inside Lesson Detail Drawer), "ws_drawer_copy" (Copy Link), "ws_drawer_attach" (Attach to Course), "ws_drawer_export" (PDF/PowerPoint/Slides exports), "ws_drawer_delete" (Delete Lesson), "ws_drawer_back" (Back to List)
6. OPTIONAL ONLINE GUIDE LINK ("guideAnchor"): If the teacher asks about costs/pricing tables, full setup walkthroughs, Classroom rules, or student instructions where reading the online guide would help, set "guideAnchor" to ONE matching anchor from ["#getting-started", "#lesson-studio", "#courses-classroom", "#ai-costs", "#living-guide", "#student-overview", "#student-words", "#student-rooms", "#student-help", "#student-classroom"] (otherwise null).

Return STRICT JSON:
{
  "userTranscript": string (if audio was provided, clean transcript of what the teacher said in its original script; if text was provided, return empty string ""),
  "answer": string (plain friendly text, concise, 2-5 sentences or short dash bullets; no markdown code fences),
  "spokenSummary": string (1-2 warm, natural spoken sentences in the reply language, max 210 characters, no symbols or bullets),
  "replyLocale": string,
  "highlightTarget": string | null,
  "guideAnchor": string | null,
  "forgetMemory": boolean,
  "updatedMemory": string | null
}`;

    let aiRes;
    if (hasAudioInput) {
      aiRes = await generateMultimodalJson({
        model: GEMINI_MODELS.FLASH_LITE,
        systemInstruction: APP_KNOWLEDGE_BASE,
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: inputAudioMime,
              data: inputAudioBase64
            }
          }
        ],
        thinkingBudget: 0,
        maxOutputTokens: 520,
        temperature: 0.3
      });
    } else {
      aiRes = await generateStructuredJson({
        model: GEMINI_MODELS.FLASH_LITE,
        systemInstruction: APP_KNOWLEDGE_BASE,
        prompt,
        thinkingBudget: 0,
        maxOutputTokens: 460,
        temperature: 0.3
      });
    }

    const parsed = aiRes.data || {};
    const userTranscript = hasAudioInput ? String(parsed.userTranscript || "").trim().slice(0, 400) : "";
    const shouldForget = explicitForget || EXPLICIT_FORGET_RE.test(userTranscript) || Boolean(parsed.forgetMemory);
    const replyLocale = normalizeLocale(parsed.replyLocale);
    const highlightTarget =
      typeof parsed.highlightTarget === "string" && /^[a-z0-9_]{2,32}$/.test(parsed.highlightTarget.trim())
        ? parsed.highlightTarget.trim()
        : null;
    const rawAnchor = typeof parsed.guideAnchor === "string" ? parsed.guideAnchor.trim() : "";
    const guideAnchor = ALLOWED_GUIDE_ANCHORS.has(rawAnchor) ? rawAnchor : null;

    let answer = String(parsed.answer || "").trim() ||
      "I'm here to help — try asking about your current step, Google Classroom sync, or lesson ideas.";
    if (shouldForget && !parsed.forgetMemory) {
      answer = "Done — I've cleared everything I remembered about your preferences so we're starting completely fresh!";
    }

    const spokenSummary = String(parsed.spokenSummary || answer)
      .replace(/[•✦🔒→*"`]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 220);

    // Persist or clear memory only when changed (zero extra writes on normal turns)
    let memoryCleared = false;
    let memorySaved = false;
    try {
      if (shouldForget) {
        await userRef.set(
          { guideMemory: "", guideMemoryUpdatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
        memoryCleared = true;
      } else if (typeof parsed.updatedMemory === "string") {
        const nextMem = parsed.updatedMemory.trim().slice(0, 400);
        if (nextMem && nextMem !== existingMemory) {
          await userRef.set(
            { guideMemory: nextMem, guideMemoryUpdatedAt: FieldValue.serverTimestamp() },
            { merge: true }
          );
          memorySaved = true;
        }
      }
    } catch (memWriteErr) {
      functions.logger.warn("askStudioGuide memory write skipped:", memWriteErr.message);
    }

    let audioBase64 = null;
    let ttsChars = 0;
    if (wantVoice && spokenSummary) {
      const voiceSuffix = hostGender === "male" ? "Charon" : "Kore";
      const voiceName = `${replyLocale}-Chirp3-HD-${voiceSuffix}`;
      try {
        const tts = await synthesizeTtsBuffer(spokenSummary, voiceName, replyLocale);
        if (tts.buffer) {
          audioBase64 = tts.buffer.toString("base64");
          ttsChars = tts.charsCount;
        }
      } catch (ttsErr) {
        functions.logger.warn(`askStudioGuide voice synthesis (${voiceName}) skipped:`, ttsErr.message);
      }
    }

    const billing = await reconcileUsage(
      uid,
      hold.holdId,
      {
        aiCalls: [
          {
            model: aiRes.model,
            usageMetadata: aiRes.usageMetadata,
            ...(hasAudioInput ? { audioSeconds: Math.max(1, inputAudioSeconds) } : {})
          }
        ],
        ttsChars
      },
      { operation: wantVoice ? "studio_guide_voice_chat" : "studio_guide_chat", screen: safeContext.screen }
    );

    return {
      userTranscript,
      answer,
      spokenSummary,
      replyLocale,
      highlightTarget,
      guideAnchor,
      audioBase64,
      memorySaved,
      memoryCleared,
      billing
    };
  } catch (err) {
    await refundHold(uid, hold.holdId, err.message);
    if (err instanceof functions.https.HttpsError) throw err;
    functions.logger.error("askStudioGuide failed:", err);
    throw new functions.https.HttpsError("internal", `Guide could not answer right now: ${err.message}`);
  }
});
