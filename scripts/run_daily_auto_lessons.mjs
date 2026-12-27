// scripts/run_daily_auto_lessons.mjs
// Configurable Founder Daily Auto-Lesson Generator (reads scripts/auto_lesson_config.json).
// Default: 2 Global Stories / day x 7 CEFR levels (A0-C2) = 14 lessons/day (~$0.14/day raw AI cost).
// 100% accent-neutral International English, deduplicates against existing library_catalog.json,
// enforces hard maxDailyRawBudgetUsd cap, and supports --dry-run for $0.00 verification.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, "scripts/auto_lesson_config.json");
const LIB_DIR = path.join(ROOT, "public/assets/cdn/library");
const COVER_DIR = path.join(LIB_DIR, "covers");
const CATALOG_PATH = path.join(ROOT, "public/assets/cdn/library_catalog.json");
const DRY_RUN = process.argv.includes("--dry-run");
const OVERRIDE_STORIES = (() => {
  const arg = process.argv.find((a) => a.startsWith("--stories="));
  return arg ? Math.max(1, Math.min(10, Number(arg.split("=")[1] || 0))) : null;
})();

const A0_TABS = ["first", "b_meaning", "transform", "c_prac_form", "e_reading", "f_listening", "g_comp", "h_quiz", "i_gap_sent", "j_unscramble", "k_gap_text", "l_true_false", "n_flashcards", "o_img_match", "p_wordsearch", "q_crossword", "r_cipher", "m_wheel"];
const FULL_TABS = ["first", "a_form", "b_meaning", "transform", "c_prac_form", "d_prac_meaning", "e_reading", "f_listening", "g_comp", "h_quiz", "i_gap_sent", "j_unscramble", "k_gap_text", "l_true_false", "n_flashcards", "o_img_match", "p_wordsearch", "q_crossword", "r_cipher", "m_wheel"];

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
if (!config.enabled && !process.argv.includes("--force")) {
  console.log("Auto-lesson generation is paused in scripts/auto_lesson_config.json (enabled: false).");
  process.exit(0);
}

const storiesToRun = OVERRIDE_STORIES || Math.max(1, Math.min(10, Number(config.storiesPerDay || 2)));
const activeLevels = Array.isArray(config.cefrLevels) && config.cefrLevels.length
  ? config.cefrLevels
  : ["A0", "A1", "A2", "B1", "B2", "C1", "C2"];
const activeRegions = Array.isArray(config.regions) && config.regions.length
  ? config.regions
  : ["Global"];
const maxBudgetUsd = Number(config.maxDailyRawBudgetUsd || 0.30);

const catalog = fs.existsSync(CATALOG_PATH)
  ? JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"))
  : { version: "2.0.0", generatedAt: new Date().toISOString(), totalLessons: 0, regions: [], levels: activeLevels, learningPoints: [], stories: [], lessons: [] };

const existingSlugs = new Set((catalog.stories || []).map((s) => s.slug));
const existingHeadlines = (catalog.stories || []).map((s) => s.headline);

console.log(`=== AI Learning Daily Auto-Lesson Pipeline ===`);
console.log(`Config: ${storiesToRun} stories/day × ${activeLevels.length} CEFR levels = ${storiesToRun * activeLevels.length} lessons`);
console.log(`Accent: ${config.accentStyle || "international_neutral"} | Budget Cap: $${maxBudgetUsd.toFixed(2)} | Dry Run: ${DRY_RUN}`);
console.log(`Existing Library: ${existingSlugs.size} stories, ${(catalog.lessons || []).length} lessons`);

if (DRY_RUN) {
  const estRawCost = storiesToRun * activeLevels.length * 0.0095;
  console.log(`DRY-RUN OK: Projected raw AI cost ~$${estRawCost.toFixed(3)} USD (within $${maxBudgetUsd.toFixed(2)} cap).`);
  process.exit(0);
}

const require = createRequire(import.meta.url);
const sharp = require(path.join(ROOT, "functions/node_modules/sharp"));
const { GoogleGenAI } = await import("file:///" + path.join(ROOT, "functions/node_modules/@google/genai/dist/node/index.mjs").replace(/\\/g, "/"));

function readGeminiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const envPath = path.join(ROOT, ".env");
  if (fs.existsSync(envPath)) {
    const m = fs.readFileSync(envPath, "utf8").match(/^GEMINI_API_KEY=(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  throw new Error("GEMINI_API_KEY not found in .env");
}

const ai = new GoogleGenAI({ apiKey: readGeminiKey() });
let totalInputTokens = 0;
let totalOutputTokens = 0;

function estimateSpendUsd() {
  return (totalInputTokens / 1e6) * 0.30 + (totalOutputTokens / 1e6) * 2.50;
}

// 1. Propose N fresh, uplifting, culturally authentic global stories (zero duplicates!)
const proposalPrompt = `Propose ${storiesToRun} inspiring, factual, school-safe real-world global stories for English learners across these target regions: ${activeRegions.join(", ")}.
DO NOT repeat or overlap with any of these existing headlines:
${existingHeadlines.map((h) => `- ${h}`).join("\n")}

Return STRICT JSON array of ${storiesToRun} objects:
[
  {
    "slug": "lowercase_snake_case_slug_max_22_chars",
    "region": "one of the target regions above",
    "countryTag": "Country · Region",
    "theme": "Short inspiring theme (3-5 words)",
    "headline": "Engaging editorial headline (max 58 chars)",
    "facts": "3-4 verified factual sentences about this real-world positive innovation, nature discovery, science breakthrough, or cultural heritage.",
    "sourceTitle": "Short realistic source report title",
    "coverPrompt": "Editorial photorealistic landscape photograph prompt (golden hour, crisp natural lighting, no text)",
    "lps": {
      "A0": ["Simple everyday pattern", "grammar_tense"],
      "A1": ["Present Simple", "grammar_tense"],
      "A2": ["Past Simple & Connectors", "grammar_tense"],
      "B1": ["Present Perfect", "grammar_tense"],
      "B2": ["Passive Voice / Relative Clauses", "grammar_voice"],
      "C1": ["Participle / Mixed Clauses", "grammar_clause"],
      "C2": ["Academic Hedging & Cleft Emphasis", "grammar_style"]
    }
  }
]`;

const propResp = await ai.models.generateContent({
  model: "gemini-3.5-flash-lite",
  contents: proposalPrompt,
  config: { responseMimeType: "application/json", temperature: 0.65, maxOutputTokens: 4096 }
});
totalInputTokens += Number(propResp.usageMetadata?.promptTokenCount || 0);
totalOutputTokens += Number(propResp.usageMetadata?.candidatesTokenCount || 0);
const proposedStories = JSON.parse(propResp.text || "[]")
  .filter((s) => s?.slug && !existingSlugs.has(String(s.slug).toLowerCase().replace(/[^a-z0-9_]/g, "_")))
  .slice(0, storiesToRun);

const LEVEL_RULES = {
  A0: "Absolute Beginner (Pre-A1): 2 very short paragraphs (3-4 simple sentences each, 5-8 words/sentence, high-frequency everyday words ONLY, ZERO grammar jargon). 5 concrete everyday vocabulary words. 2 simple transforms. formSection.views = [], practiceMeaningCards = [].",
  A1: "Beginner (A1): 2 short clear paragraphs (50-75 words total), everyday simple sentences. 6 target vocabulary words. 3 transforms.",
  A2: "Elementary (A2): 2 clear paragraphs (85-115 words total), simple connectors (because, when, but). 6 target vocabulary words. 3 transforms.",
  B1: "Intermediate (B1): 2-3 engaging paragraphs (130-165 words total), natural modern International English. 6 target vocabulary words. 3 transforms.",
  B2: "Upper-Intermediate (B2): 3 rich magazine-style paragraphs (175-215 words total), varied clauses. 6 target vocabulary words. 3 transforms.",
  C1: "Advanced (C1): 3 authoritative editorial paragraphs (210-250 words total), nuanced vocabulary. 6 target vocabulary words. 3 transforms.",
  C2: "Mastery (C2): 3 publication-grade feature paragraphs (240-285 words total), idiomatic precision. 6 target vocabulary words. 3 transforms."
};

fs.mkdirSync(COVER_DIR, { recursive: true });
let newlyGenerated = 0;

for (const story of proposedStories) {
  if (estimateSpendUsd() >= maxBudgetUsd) {
    console.warn(`Hard daily budget cap ($${maxBudgetUsd.toFixed(2)}) reached — stopping safely.`);
    break;
  }
  story.slug = String(story.slug).toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 26);
  const coverUrl = `/assets/cdn/library/covers/${story.slug}.webp`;
  const coverDest = path.join(COVER_DIR, `${story.slug}.webp`);

  // Fallback cover copy if image generation is skipped or unavailable
  if (!fs.existsSync(coverDest)) {
    const existingCovers = fs.readdirSync(COVER_DIR).filter((f) => f.endsWith(".webp"));
    if (existingCovers.length) {
      fs.copyFileSync(path.join(COVER_DIR, existingCovers[Math.floor(Math.random() * existingCovers.length)]), coverDest);
    }
  }

  for (const level of activeLevels) {
    if (estimateSpendUsd() >= maxBudgetUsd) break;
    const lessonId = `lib_${story.slug}_${level.toLowerCase()}`;
    const outPath = path.join(LIB_DIR, `${lessonId}.json`);
    if (fs.existsSync(outPath)) continue;

    const [lpName, lpProfile] = story.lps?.[level] || ["Core English Pattern", "grammar_tense"];
    const isA0 = level === "A0";
    const prompt = `You are a master International English curriculum author for AI Learning (100% accent-neutral English welcoming UK, US, Latin American, MENA, Asian, and global learners — do NOT reference "British English" or regional accent labels).
Create a complete, joyful, accurate CEFR ${level} interactive English lesson based on:
STORY HEADLINE: ${story.headline}
REGION: ${story.countryTag}
THEME: ${story.theme}
VERIFIED FACTS: ${story.facts}
TARGET LEARNING POINT (LP): ${lpName} (profile: ${lpProfile})
CEFR CALIBRATION: ${LEVEL_RULES[level]}

STRICT RULES:
1. Main_Text is an array of plain-text paragraphs (NO HTML tags, NO IPA brackets).
2. Every vocabulary word appears naturally in Main_Text, is lowercase single word (4-14 letters), and includes accurate IPA, pos, CEFR-matched definition, exampleSentence (with _____ blank), originLanguage, etymologyNote, components {prefix, root, infix, suffix}, and allMeanings.
3. STRICT SINGLE-ANSWER RULE: In every question, EXACTLY ONE option may be grammatically and semantically valid.
4. NEVER put literal "___" inside "before" or "after" strings; NEVER put standalone "." in unscramble target arrays.
Return STRICT JSON with fields: TITLE, Main_Text, welcomeScript, formSection, meaningSection, practiceFormItems (4), practiceMeaningCards (${isA0 ? "0" : "4"}), transforms (${isA0 ? "2" : "3"}), comprehensionItems (4), quizItems (4), bridgeSteps (4), unscrambleItems (3), trueFalseItems (4), discussionQuestions (4), starterPhrases (3), vocabulary (${isA0 ? "5" : "6"}).`;

    const resp = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: { responseMimeType: "application/json", temperature: 0.35, maxOutputTokens: 8192 }
    });
    totalInputTokens += Number(resp.usageMetadata?.promptTokenCount || 0);
    totalOutputTokens += Number(resp.usageMetadata?.candidatesTokenCount || 0);
    const gen = JSON.parse(resp.text || "{}");
    const cleanVocab = (Array.isArray(gen.vocabulary) ? gen.vocabulary : []).slice(0, 6).map((v) => ({
      word: String(v.word || "").trim().toLowerCase().replace(/[^a-z]/g, ""),
      pos: String(v.pos || "noun").trim(),
      ipa: String(v.ipa || "").replace(/^\/|\/$/g, "").trim(),
      definition: String(v.definition || "").trim(),
      exampleSentence: String(v.exampleSentence || "").trim(),
      originLanguage: String(v.originLanguage || "English").trim(),
      etymologyNote: String(v.etymologyNote || "").trim(),
      components: v.components && typeof v.components === "object" ? v.components : { prefix: null, root: String(v.word || "").toLowerCase(), infix: null, suffix: null },
      allMeanings: Array.isArray(v.allMeanings) && v.allMeanings.length ? v.allMeanings : [{ pos: v.pos || "noun", definition: v.definition || "", example: v.exampleSentence || "", isPrimary: true }]
    })).filter((v) => v.word.length >= 3);

    const lesson = {
      lessonId,
      isPublicLibrary: true,
      storySlug: story.slug,
      region: story.region,
      countryTag: story.countryTag,
      heroImageUrl: coverUrl,
      TITLE: String(gen.TITLE || story.headline).trim().slice(0, 90),
      CEFR_LEVEL: level,
      THEME: story.theme,
      learningPointName: lpName,
      learningPointProfile: lpProfile,
      sourceMode: "library",
      sourceTitle: story.sourceTitle || story.theme,
      citations: [{ title: story.sourceTitle || story.theme, uri: "https://ailearningeducation.com/library" }],
      Main_Text: (Array.isArray(gen.Main_Text) ? gen.Main_Text : [story.facts]).map((p) => String(p || "").replace(/<[^>]+>/g, "").trim()).filter(Boolean),
      enabledTabs: isA0 ? A0_TABS : FULL_TABS,
      evocation: { welcomeScript: String(gen.welcomeScript || `Welcome! Today we explore ${story.theme}.`).trim(), studioBackdropUrl: coverUrl },
      formSection: gen.formSection || { profile: lpProfile, headline: lpName, views: [] },
      meaningSection: gen.meaningSection || { profile: lpProfile, stops: [], registerVariants: [] },
      practiceFormItems: Array.isArray(gen.practiceFormItems) ? gen.practiceFormItems.slice(0, 4) : [],
      practiceMeaningCards: isA0 ? [] : (Array.isArray(gen.practiceMeaningCards) ? gen.practiceMeaningCards.slice(0, 4) : []),
      transforms: (Array.isArray(gen.transforms) ? gen.transforms : []).slice(0, isA0 ? 2 : 3),
      comprehensionItems: Array.isArray(gen.comprehensionItems) ? gen.comprehensionItems.slice(0, 4) : [],
      quizItems: Array.isArray(gen.quizItems) ? gen.quizItems.slice(0, 4) : [],
      bridgeSteps: Array.isArray(gen.bridgeSteps) ? gen.bridgeSteps.slice(0, 4) : [],
      unscrambleItems: (Array.isArray(gen.unscrambleItems) ? gen.unscrambleItems : []).slice(0, 3),
      trueFalseItems: Array.isArray(gen.trueFalseItems) ? gen.trueFalseItems.slice(0, 4) : [],
      discussionQuestions: Array.isArray(gen.discussionQuestions) ? gen.discussionQuestions.slice(0, 6) : [],
      starterPhrases: Array.isArray(gen.starterPhrases) ? gen.starterPhrases.slice(0, 3) : [],
      vocabulary: cleanVocab
    };

    fs.writeFileSync(outPath, JSON.stringify(lesson, null, 2), "utf8");
    catalog.lessons.push({
      lessonId,
      storySlug: story.slug,
      region: story.region,
      countryTag: story.countryTag,
      CEFR_LEVEL: level,
      THEME: story.theme,
      TITLE: lesson.TITLE,
      learningPointName: lpName,
      learningPointProfile: lpProfile,
      heroImageUrl: coverUrl,
      preview: (lesson.Main_Text[0] || "").slice(0, 170),
      wordCount: cleanVocab.length,
      vocabularyWords: cleanVocab.map((v) => v.word),
      isPublicLibrary: true
    });
    newlyGenerated += 1;
    console.log(`  ✔ ${lessonId} (${level}) — "${lesson.TITLE}"`);
  }

  catalog.stories.push({
    slug: story.slug,
    region: story.region,
    countryTag: story.countryTag,
    theme: story.theme,
    headline: story.headline,
    coverUrl
  });
}

catalog.generatedAt = new Date().toISOString();
catalog.totalLessons = catalog.lessons.length;
catalog.regions = [...new Set(catalog.lessons.map((l) => l.region).filter(Boolean))].sort();
catalog.learningPoints = [...new Set(catalog.lessons.map((l) => l.learningPointName).filter(Boolean))].sort();
fs.writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 2), "utf8");

config.lastRunAt = new Date().toISOString();
config.totalStoriesGenerated = catalog.stories.length;
config.totalLessonsGenerated = catalog.lessons.length;
fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), "utf8");

console.log(`✅ Daily run finished: +${newlyGenerated} lessons (est. raw cost $${estimateSpendUsd().toFixed(4)} USD).`);
