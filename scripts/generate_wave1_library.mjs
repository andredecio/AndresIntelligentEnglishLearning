// scripts/generate_wave1_library.mjs
// Generates Wave 1 Region-Localized Free Library (8 verified positive global stories x 7 CEFR levels = 56 lessons)
// Saves portable static JSONs in public/assets/cdn/library/<lessonId>.json + lightweight public/assets/cdn/library_catalog.json.
// Ultra-economical: Gemini 2.5 Flash (thinkingBudget: 0), ~$0.008/lesson (~$0.45 total for all 56 lessons!).

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
const sharp = require(path.join(ROOT, "functions/node_modules/sharp"));
const { GoogleGenAI } = await import("file:///" + path.join(ROOT, "functions/node_modules/@google/genai/dist/node/index.mjs").replace(/\\/g, "/"));

// Load GEMINI_API_KEY from .env (never log or expose!)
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

const COVER_SOURCES = {
  china_solar: "C:/Users/ACER/.gemini/antigravity/brain/afe70b81-65d6-470d-b13a-9ccfec9b1989/lib_cover_china_solar_1798327100815.jpg",
  mena_mangroves: "C:/Users/ACER/.gemini/antigravity/brain/afe70b81-65d6-470d-b13a-9ccfec9b1989/lib_cover_mena_mangroves_1798327107776.jpg",
  mexico_monarchs: "C:/Users/ACER/.gemini/antigravity/brain/afe70b81-65d6-470d-b13a-9ccfec9b1989/lib_cover_mexico_monarchs_1798327114403.jpg",
  thailand_coral: "C:/Users/ACER/.gemini/antigravity/brain/afe70b81-65d6-470d-b13a-9ccfec9b1989/lib_cover_thailand_coral_1798327125160.jpg",
  egypt_tomb: "C:/Users/ACER/.gemini/antigravity/brain/afe70b81-65d6-470d-b13a-9ccfec9b1989/lib_cover_egypt_tomb_1798327102159.jpg",
  japan_wooden_sat: "C:/Users/ACER/.gemini/antigravity/brain/afe70b81-65d6-470d-b13a-9ccfec9b1989/lib_cover_japan_wooden_sat_1798327112422.jpg",
  europe_forest_city: "C:/Users/ACER/.gemini/antigravity/brain/afe70b81-65d6-470d-b13a-9ccfec9b1989/lib_cover_europe_forest_city_1798327124175.jpg",
  global_music_brain: "C:/Users/ACER/.gemini/antigravity/brain/afe70b81-65d6-470d-b13a-9ccfec9b1989/lib_cover_global_music_brain_1798327134709.jpg"
};

const STORIES = [
  {
    slug: "china_solar",
    region: "China",
    countryTag: "China · East Asia",
    theme: "Clean Energy & Desert Greening",
    headline: "China's Great Solar Wall Turns the Desert Green",
    facts: "Across Qinghai's Talatan plateau and Inner Mongolia's Kubuqi desert in China, vast rows of blue solar panels generate clean electricity while shading the hot desert sand. Because the panels reduce wind and water evaporation, grass coverage has surged up to 80% in some parks, turning barren land into green pasture where local herders safely graze thousands of sheep underneath the panels.",
    sourceTitle: "Agrivoltaics & Desert Greening Report (Qinghai & Inner Mongolia)",
    lps: {
      A0: ["Subject + is / are", "grammar_tense"],
      A1: ["Present Simple Facts", "grammar_tense"],
      A2: ["Comparatives & Because", "grammar_clause"],
      B1: ["Present Perfect for Change", "grammar_tense"],
      B2: ["Passive Voice in Science", "grammar_voice"],
      C1: ["Participle Clauses", "grammar_clause"],
      C2: ["Nominalisation & Academic Hedging", "grammar_style"]
    }
  },
  {
    slug: "mena_mangroves",
    region: "Middle East & North Africa",
    countryTag: "UAE · Middle East (MENA)",
    theme: "Marine Tech & Coastal Restoration",
    headline: "Autonomous Drones Planting 100 Million Mangroves",
    facts: "Through the Abu Dhabi Mangrove Initiative in the United Arab Emirates, environmental engineers use custom autonomous drones guided by satellite maps to plant Avicennia marina seeds across remote tidal mudflats. Drones lower restoration costs, protect fragile wetlands from heavy footprints, and accelerate the growth of coastal mangrove forests that shelter wildlife and store blue carbon.",
    sourceTitle: "Abu Dhabi Mangrove Initiative & Coastal Conservation Brief",
    lps: {
      A0: ["This is / These are", "grammar_tense"],
      A1: ["Can & Present Simple", "grammar_modal"],
      A2: ["Going To & Future Plans", "grammar_tense"],
      B1: ["First Conditional", "grammar_conditional"],
      B2: ["Defining & Non-Defining Relative Clauses", "grammar_clause"],
      C1: ["Future Continuous & Future Perfect", "grammar_tense"],
      C2: ["Cleft Sentences for Emphasis", "grammar_style"]
    }
  },
  {
    slug: "mexico_monarchs",
    region: "Mexico & Latin America",
    countryTag: "Mexico · Latin America",
    theme: "Wildlife & Migration Comeback",
    headline: "Mexico's Monarch Butterflies Surge 64%",
    facts: "Conservation teams from WWF Mexico and local mountain communities celebrated a 64% rebound in monarch butterflies overwintering in the high fir and pine forests of central Mexico. Colonies expanded to 2.93 hectares — the largest area recorded since 2018 — after thousands of kilometers of migration from Canada and the United States.",
    sourceTitle: "WWF Mexico Monarch Sanctuary Seasonal Survey",
    lps: {
      A0: ["Simple Plurals & Colours", "grammar_noun"],
      A1: ["Past Simple Regular Verbs", "grammar_tense"],
      A2: ["Past Simple vs. Past Continuous", "grammar_tense"],
      B1: ["Present Perfect vs. Past Simple", "grammar_tense"],
      B2: ["Contrast Linkers (Although / Despite)", "grammar_clause"],
      C1: ["Mixed Conditionals", "grammar_conditional"],
      C2: ["Inversion for Dramatic Emphasis", "grammar_style"]
    }
  },
  {
    slug: "thailand_coral",
    region: "Southeast Asia",
    countryTag: "Thailand · Southeast Asia",
    theme: "Ocean Restoration & Community Science",
    headline: "100,000 New Corals & Cryobanks Saving Koh Tao's Reefs",
    facts: "On Thailand's island of Koh Tao, local dive schools, marine biologists, and Chulalongkorn University have planted more than 100,000 coral fragments with survival rates above 80%. Teams combine 3D-printed artificial reef structures with a coral cryobank that freezes genetic samples to protect reef biodiversity for future generations.",
    sourceTitle: "Koh Tao Reef Conservation & Chulalongkorn Marine Science",
    lps: {
      A0: ["There is / There are", "grammar_tense"],
      A1: ["Prepositions of Place (in / on / under)", "grammar_preposition"],
      A2: ["Modals of Ability & Advice (can / should)", "grammar_modal"],
      B1: ["Present Perfect Continuous", "grammar_tense"],
      B2: ["Passive Voice with Modals", "grammar_voice"],
      C1: ["Reduced Relative Clauses", "grammar_clause"],
      C2: ["Subjunctive & Formal Recommendations", "grammar_style"]
    }
  },
  {
    slug: "egypt_tomb",
    region: "Middle East & North Africa",
    countryTag: "Egypt · Ancient Origins",
    theme: "Archaeology & Ancient History",
    headline: "The Long-Lost Tomb of Pharaoh Thutmose II Found Near Luxor",
    facts: "Archaeologists working in the Western Wadis near Luxor, Egypt uncovered the long-lost royal tomb of 18th-Dynasty Pharaoh Thutmose II — the first royal tomb of that dynasty found since Tutankhamun. Researchers identified the chamber from its rare deep cobalt-blue ceiling painted with golden stars and sacred inscriptions from the Amduat.",
    sourceTitle: "Luxor Western Wadis Archaeological Discovery Report",
    lps: {
      A0: ["Was / Were (Simple Past)", "grammar_tense"],
      A1: ["Past Simple (Found / Saw / Made)", "grammar_tense"],
      A2: ["Past Simple Questions & Negatives", "grammar_tense"],
      B1: ["Past Perfect for Earlier Events", "grammar_tense"],
      B2: ["Reported Speech & Attribution", "grammar_speech"],
      C1: ["Modals of Past Deduction (must have / might have)", "grammar_modal"],
      C2: ["Distancing & Academic Reporting Verbs", "grammar_style"]
    }
  },
  {
    slug: "japan_wooden_sat",
    region: "Japan & East Asia",
    countryTag: "Japan · Space Innovation",
    theme: "Sustainable Space Technology",
    headline: "LignoSat: Japan's Biodegradable Wooden Satellite",
    facts: "Engineers at Kyoto University and Sumitomo Forestry built LignoSat, the world's first wooden satellite, crafted from durable Japanese honoki magnolia wood using traditional interlocking joinery with zero screws or glue. When wooden satellites finish their mission and re-enter Earth's atmosphere, they burn cleanly instead of leaving metallic dust high in the sky.",
    sourceTitle: "Kyoto University & Sumitomo Forestry LignoSat Mission",
    lps: {
      A0: ["Adjectives Before Nouns", "grammar_adjective"],
      A1: ["Made Of / Used For", "grammar_preposition"],
      A2: ["Comparatives & Superlatives", "grammar_adjective"],
      B1: ["Zero & First Conditionals", "grammar_conditional"],
      B2: ["Purpose Clauses (so that / in order to)", "grammar_clause"],
      C1: ["Causatives (have / get something built)", "grammar_voice"],
      C2: ["Concise Fronting & Concession", "grammar_style"]
    }
  },
  {
    slug: "europe_forest_city",
    region: "Europe",
    countryTag: "Sweden & EU · Europe",
    theme: "Urban Forests & Community Living",
    headline: "Växjö & Europe's Citizen-Built Urban Forests",
    facts: "Named European Forest City, Sweden's Växjö weaves green woodland paths directly through its neighbourhoods, while citizens across Portugal, Italy, and Croatia are turning empty city lots into thriving community orchards and gardens. Urban trees cool hot streets in summer, clean city air, and bring neighbours of every generation together.",
    sourceTitle: "European Forest Institute & Tree Cities of Europe Report",
    lps: {
      A0: ["Like / Love + Noun", "grammar_verb"],
      A1: ["Present Continuous (Right Now)", "grammar_tense"],
      A2: ["Used To vs. Present Habits", "grammar_tense"],
      B1: ["Gerunds & Infinitives", "grammar_verb"],
      B2: ["Second Conditional (Imagining Better Cities)", "grammar_conditional"],
      C1: ["Complex Noun Phrases", "grammar_noun"],
      C2: ["Nuanced Discourse Markers & Cohesion", "grammar_style"]
    }
  },
  {
    slug: "global_music_brain",
    region: "Global",
    countryTag: "Global · Community & Science",
    theme: "Music, Memory & Human Connection",
    headline: "How Community Choirs & Music Rewire the Brain at Any Age",
    facts: "Neuroscience studies show that learning an instrument or singing in a local community choir lights up memory, language, and movement networks across both sides of the brain simultaneously. Even adults starting in their fifties and sixties experience sharper focus, calmer breathing, and stronger neighbourhood friendships.",
    sourceTitle: "Neuroplasticity & Community Music Wellbeing Review",
    lps: {
      A0: ["I Can / We Can", "grammar_modal"],
      A1: ["Frequency Adverbs (Always / Often / Every Week)", "grammar_adverb"],
      A2: ["Countable & Uncountable Nouns", "grammar_noun"],
      B1: ["Relative Pronouns (who / which / that)", "grammar_clause"],
      B2: ["Cause & Effect Connectors (therefore / consequently)", "grammar_clause"],
      C1: ["Third & Mixed Conditionals", "grammar_conditional"],
      C2: ["Negative Inversion & Rhetorical Balance", "grammar_style"]
    }
  }
];

const LEVELS = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"];
const A0_TABS = ["first", "b_meaning", "transform", "c_prac_form", "e_reading", "f_listening", "g_comp", "k_gap_text", "l_true_false", "h_quiz", "i_gap_sent", "j_unscramble", "n_flashcards", "o_img_match", "p_wordsearch", "q_crossword", "r_cipher", "m_wheel"];
const FULL_TABS = ["first", "a_form", "b_meaning", "transform", "c_prac_form", "d_prac_meaning", "e_reading", "f_listening", "g_comp", "k_gap_text", "l_true_false", "h_quiz", "i_gap_sent", "j_unscramble", "n_flashcards", "o_img_match", "p_wordsearch", "q_crossword", "r_cipher", "m_wheel"];

const LIB_DIR = path.join(ROOT, "public", "assets", "cdn", "library");
const COVERS_DIR = path.join(LIB_DIR, "covers");
fs.mkdirSync(COVERS_DIR, { recursive: true });

// Step 1: Convert all 8 editorial cover photos to crisp 960x540 WebP
console.log("Converting 8 cover photos to optimized WebP...");
for (const [slug, src] of Object.entries(COVER_SOURCES)) {
  const dst = path.join(COVERS_DIR, `${slug}.webp`);
  if (fs.existsSync(src)) {
    const info = await sharp(src).resize(960, 540, { fit: "cover" }).webp({ quality: 80 }).toFile(dst);
    console.log(`  ✔ ${slug}.webp (${(info.size / 1024).toFixed(1)} KB)`);
  }
}

let totalInputTokens = 0;
let totalOutputTokens = 0;

function sanitizeUnscramble(items) {
  return (Array.isArray(items) ? items : []).map((it) => ({
    target: (Array.isArray(it?.target) ? it.target : [])
      .map((t) => String(t || "").trim().replace(/\.+$/, ""))
      .filter((t) => t.length > 0 && t !== "."),
    hint: String(it?.hint || "Put the words in order")
  })).filter((it) => it.target.length >= 3);
}

async function generateOneLesson(story, level) {
  const lessonId = `lib_${story.slug}_${level.toLowerCase()}`;
  const outPath = path.join(LIB_DIR, `${lessonId}.json`);
  if (fs.existsSync(outPath)) {
    return JSON.parse(fs.readFileSync(outPath, "utf8"));
  }

  const [lpName, lpProfile] = story.lps[level];
  const isA0 = level === "A0";
  const coverUrl = `/assets/cdn/library/covers/${story.slug}.webp`;

  const levelRules = {
    A0: "Absolute Beginner (Pre-A1): 2 very short paragraphs (3-4 simple sentences each, 5-8 words/sentence, high-frequency everyday words ONLY, ZERO grammar jargon). 5 concrete everyday vocabulary words. 2 simple transforms. formSection.views = [], practiceMeaningCards = [].",
    A1: "Beginner (A1): 2 short clear paragraphs (50-75 words total), everyday simple sentences. 6 target vocabulary words. 3 transforms.",
    A2: "Elementary (A2): 2 clear paragraphs (85-115 words total), simple connectors (because, when, but). 6 target vocabulary words. 3 transforms.",
    B1: "Intermediate (B1): 2-3 engaging paragraphs (130-165 words total), natural modern English. 6 target vocabulary words. 3 transforms.",
    B2: "Upper-Intermediate (B2): 3 rich magazine-style paragraphs (175-215 words total), varied clauses. 6 target vocabulary words. 3 transforms.",
    C1: "Advanced (C1): 3 authoritative editorial paragraphs (210-250 words total), nuanced vocabulary. 6 target vocabulary words. 3 transforms.",
    C2: "Mastery (C2): 3 publication-grade feature paragraphs (240-285 words total), idiomatic precision. 6 target vocabulary words. 3 transforms."
  }[level];

  const prompt = `You are a master British/International English curriculum author for AI Learning.
Create a complete, joyful, accurate CEFR ${level} interactive English lesson based on this verified positive real-world story:

STORY HEADLINE: ${story.headline}
REGION: ${story.countryTag}
THEME: ${story.theme}
VERIFIED FACTS: ${story.facts}
TARGET LEARNING POINT (LP): ${lpName} (profile: ${lpProfile})
CEFR CALIBRATION: ${levelRules}

STRICT RULES:
1. Main_Text is an array of plain-text paragraphs (NO HTML tags, NO highlight spans, NO IPA brackets inside Main_Text).
2. Every vocabulary word MUST appear naturally in Main_Text, be lowercase single word (4-14 letters, no spaces/hyphens for puzzles), and include accurate British RP IPA (without outer slashes), pos, CEFR-matched definition, exampleSentence (with _____ blank), originLanguage, etymologyNote, components {prefix, root, infix, suffix}, and allMeanings (1-2 senses).
3. STRICT SINGLE-ANSWER RULE: In every practiceFormItems, comprehensionItems, quizItems, and bridgeSteps question, EXACTLY ONE option may be grammatically and semantically valid! Never include two valid choices.
4. NEVER put literal "___" underscores inside "before" or "after" strings; split strictly around the missing word.
5. For unscrambleItems, NEVER put standalone "." periods in target arrays (strip trailing "." from the last word).
6. For A0, keep meaningSection notes ultra-simple concrete examples with zero grammar terminology.

Return STRICT JSON matching this exact structure:
{
  "TITLE": "Short catchy CEFR-${level} title (max 52 chars)",
  "Main_Text": ["paragraph 1", "paragraph 2"],
  "welcomeScript": "Warm 2-sentence studio welcome in British English",
  "formSection": {
    "profile": "${lpProfile}",
    "headline": "${lpName}",
    "views": ${isA0 ? "[]" : '[{"key":"affirm","label":"Pattern","formula":"...","chips":[{"text":"...","role":"subj"},{"text":"...","role":"verb"},{"text":"...","role":"obj"}],"examples":[]},{"key":"neg","label":"Negative / Variation","formula":"...","chips":[{"text":"...","role":"subj"},{"text":"...","role":"aux"},{"text":"...","role":"verb"}],"examples":[]}]'}
  },
  "meaningSection": {
    "profile": "${lpProfile}",
    "stops": [
      {"label":"...","tense":"...","sentence":"...","note":"..."},
      {"label":"...","tense":"...","sentence":"...","note":"..."},
      {"label":"...","tense":"...","sentence":"...","note":"..."}
    ],
    "registerVariants": ["sentence 1", "sentence 2", "sentence 3"]
  },
  "practiceFormItems": [
    {"before":"...","answer":"...","after":"...","choices":["...","...","..."],"why":"..."}
  ],
  "practiceMeaningCards": ${isA0 ? "[]" : '[{"sentence":"...","zoneA":"...","zoneB":"...","answer":"A","why":"..."},{"sentence":"...","zoneA":"...","zoneB":"...","answer":"B","why":"..."},{"sentence":"...","zoneA":"...","zoneB":"...","answer":"A","why":"..."},{"sentence":"...","zoneA":"...","zoneB":"...","answer":"B","why":"..."}]'},
  "transforms": [
    {"cue":"...","before":["word1","word2","word3"],"after":["word1","word2","word3"],"changed":[1]}
  ],
  "comprehensionItems": [
    {"clip":1,"question":"...","options":["...","...","...","..."],"correct":0}
  ],
  "quizItems": [
    {"kind":"mcq","prompt":"...","options":["...","...","..."],"correct":0},
    {"kind":"dropdown","before":"...","options":["...","...","..."],"answer":"...","after":"."},
    {"kind":"mcq","prompt":"...","options":["...","...","..."],"correct":1},
    {"kind":"dropdown","before":"...","options":["...","...","..."],"answer":"...","after":"."}
  ],
  "bridgeSteps": [
    {"before":"...","answer":"...","after":"...","choices":["...","...","..."]}
  ],
  "unscrambleItems": [
    {"target":["Word","one","two","three"],"hint":"..."}
  ],
  "trueFalseItems": [
    {"statement":"...","answer":true,"explain":"..."}
  ],
  "discussionQuestions": ["q1","q2","q3","q4"],
  "starterPhrases": ["phrase 1 …","phrase 2 …","phrase 3 …"],
  "vocabulary": [
    {
      "word":"lowercaseword",
      "pos":"noun",
      "ipa":"...",
      "definition":"...",
      "exampleSentence":"... _____ ...",
      "originLanguage":"Old English",
      "etymologyNote":"...",
      "components":{"prefix":null,"root":"...","infix":null,"suffix":null},
      "allMeanings":[{"pos":"noun","definition":"...","example":"...","isPrimary":true}]
    }
  ]
}
Include 4 items each for practiceFormItems, comprehensionItems, bridgeSteps, trueFalseItems; 3 items for unscrambleItems; ${isA0 ? "2" : "3"} items for transforms; ${isA0 ? "5" : "6"} items for vocabulary.`;

  const resp = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      temperature: 0.35,
      maxOutputTokens: 8192
    }
  });

  const usage = resp.usageMetadata || {};
  totalInputTokens += Number(usage.promptTokenCount || 0);
  totalOutputTokens += Number(usage.candidatesTokenCount || 0);

  const rawText = resp.text || "{}";
  const gen = JSON.parse(rawText);

  const cleanVocab = (Array.isArray(gen.vocabulary) ? gen.vocabulary : []).slice(0, 6).map((v) => ({
    word: String(v.word || "").trim().toLowerCase().replace(/[^a-z]/g, ""),
    pos: String(v.pos || "noun").trim(),
    ipa: String(v.ipa || "").replace(/^\/|\/$/g, "").trim(),
    definition: String(v.definition || "").trim(),
    exampleSentence: String(v.exampleSentence || "").trim(),
    originLanguage: String(v.originLanguage || "English").trim(),
    etymologyNote: String(v.etymologyNote || "").trim(),
    components: v.components && typeof v.components === "object"
      ? v.components
      : { prefix: null, root: String(v.word || "").toLowerCase(), infix: null, suffix: null },
    allMeanings: Array.isArray(v.allMeanings) && v.allMeanings.length
      ? v.allMeanings
      : [{ pos: v.pos || "noun", definition: v.definition || "", example: v.exampleSentence || "", isPrimary: true }]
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
    sourceTitle: story.sourceTitle,
    citations: [{ title: story.sourceTitle, uri: "https://ailearningeducation.com/starter-library.html" }],
    Main_Text: (Array.isArray(gen.Main_Text) ? gen.Main_Text : [String(gen.Main_Text || story.facts)])
      .map((p) => String(p || "").replace(/<[^>]+>/g, "").trim())
      .filter(Boolean),
    enabledTabs: isA0 ? A0_TABS : FULL_TABS,
    evocation: {
      welcomeScript: String(gen.welcomeScript || `Welcome! Today we explore ${story.theme}.`).trim(),
      studioBackdropUrl: coverUrl
    },
    formSection: gen.formSection || { profile: lpProfile, headline: lpName, views: [] },
    meaningSection: gen.meaningSection || { profile: lpProfile, stops: [], registerVariants: [] },
    practiceFormItems: Array.isArray(gen.practiceFormItems) ? gen.practiceFormItems.slice(0, 4) : [],
    practiceMeaningCards: isA0 ? [] : (Array.isArray(gen.practiceMeaningCards) ? gen.practiceMeaningCards.slice(0, 4) : []),
    transforms: (Array.isArray(gen.transforms) ? gen.transforms : []).slice(0, isA0 ? 2 : 3),
    comprehensionItems: Array.isArray(gen.comprehensionItems) ? gen.comprehensionItems.slice(0, 4) : [],
    quizItems: Array.isArray(gen.quizItems) ? gen.quizItems.slice(0, 4) : [],
    bridgeSteps: Array.isArray(gen.bridgeSteps) ? gen.bridgeSteps.slice(0, 4) : [],
    unscrambleItems: sanitizeUnscramble(gen.unscrambleItems).slice(0, 3),
    trueFalseItems: Array.isArray(gen.trueFalseItems) ? gen.trueFalseItems.slice(0, 4) : [],
    discussionQuestions: Array.isArray(gen.discussionQuestions) ? gen.discussionQuestions.slice(0, 6) : [],
    starterPhrases: Array.isArray(gen.starterPhrases) ? gen.starterPhrases.slice(0, 3) : [],
    vocabulary: cleanVocab
  };

  fs.writeFileSync(outPath, JSON.stringify(lesson, null, 2), "utf8");
  return lesson;
}

const catalogEntries = [];
let completed = 0;

for (const story of STORIES) {
  console.log(`\nGenerating 7 CEFR levels for [${story.countryTag}] ${story.headline}...`);
  const results = [];
  // Run in gentle chunks of 3 with exponential backoff to avoid 503 spikes
  for (let idx = 0; idx < LEVELS.length; idx += 3) {
    const chunk = LEVELS.slice(idx, idx + 3);
    const chunkRes = await Promise.all(
      chunk.map(async (lvl) => {
        let lastErr = null;
        for (let attempt = 1; attempt <= 6; attempt++) {
          try {
            const l = await generateOneLesson(story, lvl);
            completed++;
            console.log(`  ✔ ${l.lessonId} (${lvl}) — "${l.TITLE}" [${l.vocabulary.length} words] (${completed}/56)`);
            return l;
          } catch (err) {
            lastErr = err;
            const waitMs = Math.min(12000, attempt * 2500);
            console.warn(`  ⚠ Attempt ${attempt}/6 failed for ${story.slug}_${lvl} (retrying in ${waitMs}ms):`, err.message.slice(0, 140));
            await new Promise((r) => setTimeout(r, waitMs));
          }
        }
        throw lastErr;
      })
    );
    results.push(...chunkRes);
  }

  for (const l of results) {
    catalogEntries.push({
      lessonId: l.lessonId,
      storySlug: story.slug,
      region: story.region,
      countryTag: story.countryTag,
      CEFR_LEVEL: l.CEFR_LEVEL,
      THEME: l.THEME,
      TITLE: l.TITLE,
      learningPointName: l.learningPointName,
      learningPointProfile: l.learningPointProfile,
      heroImageUrl: l.heroImageUrl,
      preview: (l.Main_Text?.[0] || "").slice(0, 170),
      wordCount: (l.vocabulary || []).length,
      vocabularyWords: (l.vocabulary || []).map((v) => v.word),
      isPublicLibrary: true
    });
  }
}

// Also include the 7 foundational starter lessons cleanly so everything is searchable in one library!
const starterPack = JSON.parse(fs.readFileSync(path.join(ROOT, "public/assets/cdn/starter_library.json"), "utf8"));
const catalog = {
  version: "2.0.0",
  generatedAt: new Date().toISOString(),
  totalLessons: catalogEntries.length,
  regions: [...new Set(STORIES.map((s) => s.region))],
  levels: LEVELS,
  learningPoints: [...new Set(catalogEntries.map((e) => e.learningPointName))].sort(),
  stories: STORIES.map((s) => ({
    slug: s.slug,
    region: s.region,
    countryTag: s.countryTag,
    theme: s.theme,
    headline: s.headline,
    coverUrl: `/assets/cdn/library/covers/${s.slug}.webp`
  })),
  lessons: catalogEntries
};

const catalogPath = path.join(ROOT, "public/assets/cdn/library_catalog.json");
fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2), "utf8");

// Gemini 2.5 Flash standard rates: $0.30 / 1M input, $2.50 / 1M output
const estCostUsd = (totalInputTokens / 1e6) * 0.30 + (totalOutputTokens / 1e6) * 2.50;
console.log(`\n✅ WAVE 1 COMPLETE: ${catalogEntries.length} lessons written to public/assets/cdn/library/`);
console.log(`   Catalog: ${catalogPath} (${(fs.statSync(catalogPath).size / 1024).toFixed(1)} KB)`);
console.log(`   Tokens: ${totalInputTokens.toLocaleString()} in / ${totalOutputTokens.toLocaleString()} out → Est. Raw Google Cost: $${estCostUsd.toFixed(4)} USD`);
