/**
 * Node Mock-API Server + Headless Chrome CDP Visual Verification & Screenshot Runner
 * Zero external dependencies — uses Node built-ins (`node:http`, `node:fs`, `node:path`, `node:os`,
 * `node:child_process`, native `WebSocket` & `fetch`).
 *
 * Usage:
 *   node tests/acceptance/visual_cdp_harness.mjs           # Strict Gate 1 mode (all Wave 1 targets required)
 *   node tests/acceptance/visual_cdp_harness.mjs --smoke   # Pre-gate smoke mode (runs existing targets, reports pending)
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AI_ROOT = path.resolve(__dirname, "..", "..");
const SCRATCH_ROOT = "C:\\Users\\ACER\\.gemini\\antigravity\\scratch";
const MARKETING_ROOT = path.join(SCRATCH_ROOT, "Marketing Engine");
const PME_ROOT = path.join(SCRATCH_ROOT, "Problem Management Engine");

const SCREENSHOTS_DIR =
  "C:\\Users\\ACER\\.gemini\\antigravity\\scratch\\teamwork\\d2a633c3-46e6-470d-b13a-9ccfec9b1989\\.agents\\teamwork\\screenshots";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const SMOKE_MODE = process.argv.includes("--smoke");

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900, mobile: false, deviceScaleFactor: 1 },
  { name: "mobile_portrait", width: 390, height: 844, mobile: true, deviceScaleFactor: 2 },
  { name: "mobile_landscape", width: 844, height: 390, mobile: true, deviceScaleFactor: 2 }
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".md": "text/markdown; charset=utf-8"
};

// ============================================================================
// DETERMINISTIC MOCK LESSON PAYLOAD FIXTURES (NEVER TOUCHES PROD DATA OR AUTH)
// ============================================================================

function buildMockPayload(level) {
  const isA0 = level === "A0";
  const vocab = isA0
    ? [
        {
          word: "sun",
          pos: "noun",
          ipa: "sʌn",
          syllables: "sun",
          definition: "The bright star in the sky that gives light and warmth.",
          exampleSentence: "The _____ is warm today.",
          originLanguage: "Old English",
          etymologyNote: "From Old English sunne.",
          components: { prefix: null, root: "sun", infix: null, suffix: null },
          allMeanings: [
            { pos: "noun", definition: "The bright star in the daytime sky.", example: "The sun is bright.", isPrimary: true },
            { pos: "noun", definition: "Light and warmth from the sun.", example: "Sit in the sun." }
          ],
          imageUrl: "/assets/marble-streaky-gold.webp",
          audioUrl: null,
          syllableTree: [{ id: "sʌn", ipa: "sʌn", audioUrl: null, phonemes: [{ id: "s", symbol: "s" }, { id: "ʌ", symbol: "ʌ" }, { id: "n", symbol: "n" }] }]
        },
        {
          word: "book",
          pos: "noun",
          ipa: "bʊk",
          syllables: "book",
          definition: "Pages with words and pictures held together.",
          exampleSentence: "I read a _____ at home.",
          originLanguage: "Old English",
          etymologyNote: "From Old English bōc.",
          components: { prefix: null, root: "book", infix: null, suffix: null },
          allMeanings: [
            { pos: "noun", definition: "Printed pages you read.", example: "Open your book.", isPrimary: true },
            { pos: "verb", definition: "To reserve a seat or room.", example: "Book a table." }
          ],
          imageUrl: "/assets/marble-clean.webp",
          audioUrl: null,
          syllableTree: [{ id: "bʊk", ipa: "bʊk", audioUrl: null, phonemes: [{ id: "b", symbol: "b" }, { id: "ʊ", symbol: "ʊ" }, { id: "k", symbol: "k" }] }]
        },
        {
          word: "water",
          pos: "noun",
          ipa: "ˈwɔː.tər",
          syllables: "wa·ter",
          definition: "The clear liquid we drink every day.",
          exampleSentence: "Please drink some _____.",
          originLanguage: "Old English",
          etymologyNote: "From Old English wæter.",
          components: { prefix: null, root: "water", infix: null, suffix: null },
          allMeanings: [
            { pos: "noun", definition: "Clear liquid for drinking and washing.", example: "Cold water tastes good.", isPrimary: true },
            { pos: "verb", definition: "To pour water on plants.", example: "Water the flowers." }
          ],
          imageUrl: "/assets/marble-abyssal-teal-mist.webp",
          audioUrl: null,
          syllableTree: [{ id: "ˈwɔː", ipa: "wɔː", audioUrl: null, phonemes: [{ id: "w", symbol: "w" }, { id: "ɔː", symbol: "ɔː" }] }]
        }
      ]
    : [
        {
          word: "lantern",
          pos: "noun",
          ipa: "ˈlæn.tən",
          syllables: "lan·tern",
          definition: "A lamp inside a glass case that you can carry.",
          exampleSentence: "The warm _____ glowed along the harbour path.",
          originLanguage: "Latin",
          etymologyNote: "From Latin lanterna ('lamp, torch'), via Greek lamptēr.",
          components: { prefix: null, root: "lantern", infix: null, suffix: null },
          allMeanings: [
            { pos: "noun", definition: "A portable lamp with a protective glass frame.", example: "We hung a paper lantern by the door.", isPrimary: true },
            { pos: "noun", definition: "A windowed tower on top of a dome.", example: "Sunlight poured through the dome lantern." }
          ],
          imageUrl: "/assets/marble-streaky-gold.webp",
          audioUrl: null,
          syllableTree: [
            { id: "ˈlæn", ipa: "læn", audioUrl: null, phonemes: [{ id: "l", symbol: "l" }, { id: "æ", symbol: "æ" }, { id: "n", symbol: "n" }] },
            { id: "tən", ipa: "tən", audioUrl: null, phonemes: [{ id: "t", symbol: "t" }, { id: "ə", symbol: "ə" }, { id: "n", symbol: "n" }] }
          ]
        },
        {
          word: "resilient",
          pos: "adjective",
          ipa: "rɪˈzɪl.i.ənt",
          syllables: "re·sil·ient",
          definition: "Able to recover quickly after difficulty or change.",
          exampleSentence: "Local coastal communities proved remarkably _____.",
          originLanguage: "Latin",
          etymologyNote: "From Latin re- ('back') + salīre ('to jump, leap').",
          components: { prefix: "re-", root: "sili", infix: null, suffix: "-ent" },
          allMeanings: [
            { pos: "adjective", definition: "Able to bounce back emotionally or practically from hardship.", example: "She stayed resilient during exams.", isPrimary: true },
            { pos: "adjective", definition: "Springing back into shape after bending.", example: "The bamboo bridge is resilient." }
          ],
          imageUrl: "/assets/marble-electric-cobalt-veins.webp",
          audioUrl: null,
          syllableTree: [
            { id: "rɪ", ipa: "rɪ", audioUrl: null, phonemes: [{ id: "r", symbol: "r" }, { id: "ɪ", symbol: "ɪ" }] },
            { id: "ˈzɪl", ipa: "zɪl", audioUrl: null, phonemes: [{ id: "z", symbol: "z" }, { id: "ɪ", symbol: "ɪ" }, { id: "l", symbol: "l" }] }
          ]
        },
        {
          word: "horizon",
          pos: "noun",
          ipa: "həˈraɪ.zən",
          syllables: "ho·ri·zon",
          definition: "The distant line where the earth or sea meets the sky.",
          exampleSentence: "Golden ships appeared on the morning _____.",
          originLanguage: "Greek",
          etymologyNote: "From Greek horízōn (kyklos) ('bounding circle').",
          components: { prefix: null, root: "horiz", infix: null, suffix: "-on" },
          allMeanings: [
            { pos: "noun", definition: "The line where land or sea appears to meet the sky.", example: "Look toward the eastern horizon.", isPrimary: true },
            { pos: "noun", definition: "The limit of a person's knowledge or experience.", example: "Reading widens your horizons." }
          ],
          imageUrl: "/assets/marble-abyssal-teal-mist.webp",
          audioUrl: null,
          syllableTree: [{ id: "hə", ipa: "hə", audioUrl: null, phonemes: [{ id: "h", symbol: "h" }, { id: "ə", symbol: "ə" }] }]
        }
      ];

  return {
    lessonId: isA0 ? "mock_a0" : "mock_b1",
    TITLE: isA0 ? "Morning Sun & Water" : "Lanterns Across the Horizon",
    CEFR_LEVEL: level,
    THEME: isA0 ? "Everyday World" : "Travel & Discovery",
    learningPointName: isA0 ? "Simple Present: I see / I drink" : "Past Simple vs Present Perfect",
    learningPointProfile: "grammar_tense",
    sourceTitle: isA0 ? "AI Learning Starter Reader" : "Harbour Light Dispatch (Mock Source)",
    citations: isA0 ? [] : [{ title: "Harbour Light Dispatch", url: "https://example.org/harbour-dispatch" }],
    Main_Text: isA0
      ? "The sun is up. I see a blue book on my desk. I drink clean water."
      : "Every evening, a paper lantern guides travellers toward the horizon. Coastal towns have stayed resilient for centuries by sharing light and stories.",
    paragraphs: isA0
      ? ["The sun is up.", "I see a blue book on my desk.", "I drink clean water."]
      : [
          "Every evening, a paper lantern guides travellers toward the horizon.",
          "Coastal towns have stayed resilient for centuries by sharing light and stories."
        ],
    vocabulary: vocab,
    // Intentionally include a_form and d_prac_meaning in mock_a0 to test runtime filtering in sessionApp.js!
    enabledTabs: [
      "first", "a_form", "b_meaning", "transform",
      "c_prac_form", "d_prac_meaning", "e_reading", "f_listening",
      "g_comp", "k_gap_text", "l_true_false", "h_quiz", "i_gap_sent", "j_unscramble",
      "n_flashcards", "o_img_match", "p_wordsearch", "q_crossword", "r_cipher", "m_wheel"
    ],
    evocation: {
      studioBackdropUrl: "/assets/evocation-teachers-default.webp",
      presenterClipIndex: 0,
      welcomeAudioUrl: null,
      welcomeScript: isA0 ? "Hello! Look at the sun and water." : "Welcome to our studio journey across the horizon."
    },
    formSection: {
      profile: "grammar_tense",
      headline: isA0 ? "Subject + Verb" : "Past Simple vs Present Perfect",
      views: [
        {
          key: "affirmative",
          label: "Pattern",
          formula: isA0 ? "I + see / drink" : "have/has + past participle",
          chips: isA0
            ? [{ text: "I", role: "subject" }, { text: "see", role: "verb" }, { text: "the sun", role: "object" }]
            : [{ text: "Towns", role: "subject" }, { text: "have stayed", role: "auxiliary + participle" }, { text: "resilient", role: "adjective" }],
          examples: [{ word: vocab[0].word, ipa: vocab[0].ipa, cue: vocab[0].exampleSentence }]
        }
      ]
    },
    meaningSection: {
      profile: "grammar_tense",
      stops: [
        { label: "Earlier", tense: "Past", sentence: isA0 ? "The sun came up." : "Fishermen carried a lantern last night.", note: "Finished time." },
        { label: "Ongoing", tense: "Present", sentence: isA0 ? "I drink water now." : "Communities have stayed resilient for years.", note: "Connects to now." }
      ],
      registerVariants: [
        "Casual: Grab some water when you arrive.",
        "Neutral: Please drink water after your walk.",
        "Formal: Refreshments are provided upon arrival."
      ]
    },
    transforms: isA0
      ? [{ cue: "Add 'now'", before: ["I", "drink", "water"], after: ["I", "drink", "water", "now"], changed: [3] }]
      : [
          { cue: "Shift to Present Perfect", before: ["They", "built", "the", "lantern"], after: ["They", "have", "built", "the", "lantern"], changed: [1, 2] }
        ],
    practiceFormItems: [
      { before: "The ", answer: vocab[0].word, after: " shines brightly.", choices: [vocab[0].word, vocab[1].word, vocab[2].word], why: "Noun fits subject slot." }
    ],
    practiceMeaningCards: [
      { sentence: vocab[0].exampleSentence.replace("_____", vocab[0].word), zoneA: "Daily Life", zoneB: "Abstract Theory", answer: "A", why: "Concrete observation." }
    ],
    comprehensionItems: [
      {
        clip: 1,
        question: isA0 ? "What is in the sky?" : "What guides travellers every evening?",
        options: isA0 ? ["The sun", "A car", "Snow"] : ["A paper lantern", "A submarine", "A train", "A glacier"],
        correct: 0
      }
    ],
    gapFillPassage: {
      text: isA0 ? "The [1] is up. I drink [2]." : "A warm [1] guides travellers toward the [2].",
      answers: isA0 ? ["sun", "water"] : ["lantern", "horizon"],
      bank: isA0 ? ["sun", "water", "book"] : ["lantern", "horizon", "resilient"]
    },
    trueFalseItems: [
      { statement: isA0 ? "The text mentions clean water." : "Coastal towns stayed resilient.", answer: true, explain: "Stated directly in the passage." }
    ],
    quizItems: [
      { kind: "mcq", prompt: "Choose the matching word:", options: [vocab[0].word, vocab[1].word, vocab[2].word], correct: 0 }
    ],
    bridgeSteps: [
      { before: "Drink ", answer: vocab[2]?.word || "water", after: " every day.", choices: [vocab[0].word, vocab[1].word, vocab[2].word] }
    ],
    unscrambleItems: [
      { target: isA0 ? ["I", "drink", "water"] : ["The", "lantern", "glows", "brightly"], hint: "Subject + verb + object." }
    ],
    discussionQuestions: [
      isA0 ? "Do you like the sun?" : "What keeps a community resilient during change?",
      isA0 ? "What book do you like?" : "Where have you seen a memorable horizon?"
    ],
    starterPhrases: isA0 ? ["I like…", "I see…"] : ["From my perspective, …", "One example is …"],
    advancedAi: { enabled: false, acousticQuizEnabled: false, chatbotEnabled: false, wordClearingAiEnabled: false }
  };
}

// ============================================================================
// STATIC + MOCK API HTTP SERVER
// ============================================================================

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  });
  res.end(JSON.stringify(data));
}

function serveStaticFile(res, rootDir, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
  const full = path.join(rootDir, safePath);
  if (!full.startsWith(rootDir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    return false;
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Access-Control-Allow-Origin": "*"
  });
  fs.createReadStream(full).pipe(res);
  return true;
}

function startAppServer(name, handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ name, server, port: addr.port, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function createAiLearningServer() {
  const publicDir = path.join(AI_ROOT, "public");
  return startAppServer("ai-learning", (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization"
      });
      res.end();
      return;
    }
    const u = new URL(req.url, "http://127.0.0.1");
    const p = decodeURIComponent(u.pathname);

    if (p === "/api/lesson-payload/mock_a0") return sendJson(res, 200, buildMockPayload("A0"));
    if (p === "/api/lesson-payload/mock_b1") return sendJson(res, 200, buildMockPayload("B1"));
    if (p === "/api/beacon-lesson-progress" || p === "/api/wallet-action") {
      return sendJson(res, 200, { ok: true, mocked: true });
    }
    if (p.startsWith("/flags/")) {
      return sendJson(res, 200, {
        schemaVersion: "ops/v1",
        tenantId: "ai-learning",
        updatedAt: new Date().toISOString(),
        flags: { allowLessonGeneration: true, allowLiveAiGuide: true, allowClassroomSync: true }
      });
    }
    if (p === "/api/events" || p === "/api/ops/ingest" || p === "/api/ops/report") {
      return sendJson(res, 200, { ok: true, mocked: true });
    }

    // Rewrites & cleanUrls
    let rel = p === "/" ? "index.html" : p.replace(/^\/+/, "");
    if (p.startsWith("/session/")) rel = "session.html";
    else if (p === "/level-test") rel = "level-test.html";
    else if (p === "/starter-library") rel = "starter-library.html";
    else if (!path.extname(rel) && fs.existsSync(path.join(publicDir, `${rel}.html`))) {
      rel = `${rel}.html`;
    }

    if (serveStaticFile(res, publicDir, rel)) return;
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end(`Not found: ${p}`);
  });
}

function createMarketingServer() {
  const publicDir = path.join(MARKETING_ROOT, "public");
  return startAppServer("marketing-engine", (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" });
      res.end();
      return;
    }
    const u = new URL(req.url, "http://127.0.0.1");
    const p = decodeURIComponent(u.pathname);

    if (p === "/api/manifest" || p === "/api/manifests") {
      const mPath = path.join(MARKETING_ROOT, "manifests", "ai-learning.manifest.json");
      return sendJson(res, 200, fs.existsSync(mPath) ? JSON.parse(fs.readFileSync(mPath, "utf8")) : {});
    }
    if (p === "/api/creators") {
      const cPath = path.join(MARKETING_ROOT, "data", "creators-seed.json");
      const raw = fs.existsSync(cPath) ? JSON.parse(fs.readFileSync(cPath, "utf8")) : [];
      return sendJson(res, 200, { ok: true, creators: Array.isArray(raw) ? raw : raw.creators || [] });
    }
    if (p === "/api/queue" || p.startsWith("/api/creative-queue")) {
      return sendJson(res, 200, {
        ok: true,
        items: [
          {
            itemId: "cq_001",
            tenantId: "ai-learning",
            language: "en",
            channel: "facebook",
            status: "pending",
            title: "Sunday Evening Freedom",
            body: "Stop spending Sunday night formatting slides. Discover what your level really is first."
          }
        ]
      });
    }
    if (p === "/api/attribution" || p === "/api/funnels" || p === "/api/metrics") {
      return sendJson(res, 200, {
        ok: true,
        funnel: { placed: 412, signedUp: 118, activated: 76, firstTopup: 29, netRevenueUsd: 580 },
        twinHooks: { whatsMyLevelPct: 64, highMasterCreatorPct: 36 }
      });
    }
    if (p.startsWith("/api/events") || p.startsWith("/api/")) {
      return sendJson(res, 200, { ok: true, mocked: true });
    }

    let rel = p === "/" ? "index.html" : p.replace(/^\/+/, "");
    if (!path.extname(rel) && fs.existsSync(path.join(publicDir, `${rel}.html`))) rel = `${rel}.html`;
    if (serveStaticFile(res, publicDir, rel)) return;
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end(`Not found: ${p}`);
  });
}

function createPmeServer() {
  const publicDir = path.join(PME_ROOT, "public");
  return startAppServer("problem-management-engine", (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" });
      res.end();
      return;
    }
    const u = new URL(req.url, "http://127.0.0.1");
    const p = decodeURIComponent(u.pathname);

    if (p === "/api/ops/problems" || p === "/api/problems") {
      return sendJson(res, 200, {
        ok: true,
        problems: [
          {
            problemId: "PRB-001",
            tenantId: "ai-learning",
            title: "Mock P1 Classroom token refresh retry spike",
            damageScore: 78,
            severity: "P1",
            status: "Diagnosed",
            occurrenceCount: 14,
            isSharedCore: true,
            regressionSignOff: null
          },
          {
            problemId: "PRB-002",
            tenantId: "ai-learning",
            title: "Mock P2 Safari audio pre-warm notice",
            damageScore: 34,
            severity: "P2",
            status: "Workaround Active",
            occurrenceCount: 5,
            isSharedCore: false,
            regressionSignOff: null
          }
        ]
      });
    }
    if (p === "/api/ops/overview" || p === "/api/overview") {
      return sendJson(res, 200, {
        ok: true,
        mttrMinutes: 18,
        mtbfHours: 312,
        backupStatus: "verified",
        lastBackupAt: new Date().toISOString(),
        costWatchdogStatus: "healthy"
      });
    }
    if (p === "/api/ops/flags" || p.startsWith("/flags/")) {
      return sendJson(res, 200, {
        schemaVersion: "ops/v1",
        tenantId: "ai-learning",
        updatedAt: new Date().toISOString(),
        flags: { allowLessonGeneration: true, allowLiveAiGuide: true, allowClassroomSync: true }
      });
    }
    if (p.startsWith("/api/")) {
      return sendJson(res, 200, { ok: true, mocked: true });
    }

    let rel = p === "/" ? "index.html" : p.replace(/^\/+/, "");
    if (p === "/docs") rel = "docs.html";
    else if (!path.extname(rel) && fs.existsSync(path.join(publicDir, `${rel}.html`))) rel = `${rel}.html`;
    if (serveStaticFile(res, publicDir, rel)) return;
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end(`Not found: ${p}`);
  });
}

// ============================================================================
// HEADLESS CHROME CDP DRIVER (NATIVE WEBSOCKET)
// ============================================================================

async function launchChromeCdp() {
  assert.ok(fs.existsSync(CHROME_PATH), `Chrome executable not found at ${CHROME_PATH}`);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "pme-cdp-"));

  const proc = spawn(
    CHROME_PATH,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "--mute-audio",
      "--autoplay-policy=no-user-gesture-required",
      "about:blank"
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  const debugBase = await new Promise((resolve, reject) => {
    let buf = "";
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for Chrome DevTools port")), 15000);
    proc.stderr.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      const m = /DevTools listening on ws:\/\/(127\.0\.0\.1:\d+)\//.exec(buf);
      if (m) {
        clearTimeout(timeout);
        resolve(`http://${m[1]}`);
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Chrome exited prematurely with code ${code}: ${buf}`));
    });
  });

  const targetsRes = await fetch(`${debugBase}/json/list`);
  const targets = await targetsRes.json();
  let pageTarget = targets.find((t) => t.type === "page");
  if (!pageTarget) {
    const newRes = await fetch(`${debugBase}/json/new?about:blank`, { method: "PUT" });
    pageTarget = await newRes.json();
  }
  assert.ok(pageTarget?.webSocketDebuggerUrl, "Failed to obtain Chrome page WebSocket URL");

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", (e) => reject(new Error(`CDP WebSocket error: ${e.message || e}`)), { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const events = [];

  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
      else resolve(msg.result);
    } else if (msg.method) {
      events.push(msg);
    }
  });

  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP command timed out: ${method}`));
      }, 30000);
      pending.set(id, {
        resolve: (r) => { clearTimeout(timer); resolve(r); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression, { awaitPromise = false } = {}) {
    const res = await send("Runtime.evaluate", {
      expression,
      awaitPromise,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error(`Page eval exception: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");

  return {
    send,
    evaluate,
    clearEvents: () => { events.length = 0; },
    getErrors: () => {
      const errs = [];
      for (const e of events) {
        if (e.method === "Runtime.exceptionThrown") {
          const d = e.params?.exceptionDetails;
          errs.push(`RuntimeException: ${d?.exception?.description || d?.text || "unknown"}`);
        } else if (e.method === "Runtime.consoleAPICalled" && e.params?.type === "error") {
          const args = (e.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
          errs.push(`ConsoleError: ${args}`);
        } else if (e.method === "Log.entryAdded" && e.params?.entry?.level === "error") {
          errs.push(`LogError: ${e.params.entry.text} (${e.params.entry.url || ""})`);
        }
      }
      return errs;
    },
    async close() {
      try { ws.close(); } catch (_) {}
      try { proc.kill("SIGKILL"); } catch (_) {}
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
    }
  };
}

// ============================================================================
// MAIN VERIFICATION RUNNER
// ============================================================================

async function waitForSelector(cdp, selector, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = await cdp.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (found) return true;
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

async function waitForLoad(cdp, url) {
  cdp.clearEvents();
  await cdp.send("Page.navigate", { url });
  const start = Date.now();
  while (Date.now() - start < 15000) {
    const ready = await cdp.evaluate(`document.readyState === "complete"`);
    if (ready) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => setTimeout(r, 900));
}

async function captureAndVerify(cdp, { id, vp, url, waitSelector = null, setupSteps = null, verifyScript = null }) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: vp.width,
    height: vp.height,
    deviceScaleFactor: vp.deviceScaleFactor,
    mobile: vp.mobile
  });

  await waitForLoad(cdp, url);
  if (waitSelector) {
    const ok = await waitForSelector(cdp, waitSelector, 15000);
    assert.ok(ok, `${id} [${vp.name}]: Timed out waiting for selector ${waitSelector}`);
  }
  if (Array.isArray(setupSteps) && setupSteps.length) {
    for (const stepExpr of setupSteps) {
      await cdp.evaluate(stepExpr);
      await new Promise((r) => setTimeout(r, 250));
    }
    await new Promise((r) => setTimeout(r, 350));
  }

  const metrics = await cdp.evaluate(`(() => {
    const de = document.documentElement;
    return {
      scrollWidth: de.scrollWidth,
      innerWidth: window.innerWidth,
      scrollHeight: de.scrollHeight,
      title: document.title
    };
  })()`);

  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 2,
    `${id} [${vp.name}]: Horizontal overflow detected! scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
  );

  if (verifyScript) {
    const check = await cdp.evaluate(verifyScript);
    if (check && check.ok === false) {
      if (SMOKE_MODE && check.wave1Pending) {
        console.log(`⚠️  [smoke] ${id} [${vp.name}] awaiting Wave 1 fix: ${check.reason}`);
      } else {
        assert.fail(`${id} [${vp.name}] failed DOM assertion: ${check.reason}`);
      }
    }
  }

  const errs = cdp.getErrors();
  assert.deepEqual(errs, [], `${id} [${vp.name}] produced page/console errors:\n${errs.join("\n")}`);

  const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
  const outPath = path.join(SCREENSHOTS_DIR, `${id}__${vp.name}.png`);
  fs.writeFileSync(outPath, Buffer.from(shot.data, "base64"));

  return { id, viewport: vp.name, screenshot: outPath, metrics };
}

async function main() {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

  const aiSrv = await createAiLearningServer();
  const mktSrv = await createMarketingServer();
  const pmeSrv = await createPmeServer();
  const cdp = await launchChromeCdp();

  const targets = [
    {
      id: "ai_session_b1_welcome",
      exists: fs.existsSync(path.join(AI_ROOT, "public", "session.html")),
      url: `${aiSrv.baseUrl}/session/mock_b1`,
      waitSelector: "#stageBar .stage-btn",
      setupSteps: null,
      verifyScript: `(() => {
        const stages = [...document.querySelectorAll("#stageBar .stage-btn")];
        if (stages.length < 3) return { ok: false, reason: "Expected >= 3 stage buttons in #stageBar" };
        const hasBackdrop = [...document.querySelectorAll("*")].some((el) => {
          const cs = getComputedStyle(el);
          const bf = cs.backdropFilter || cs.webkitBackdropFilter || "none";
          return bf !== "none" && bf !== "";
        });
        if (hasBackdrop) return { ok: false, wave1Pending: true, reason: "Computed backdrop-filter still present on Layer 3 element" };
        return { ok: true };
      })()`
    },
    {
      id: "ai_session_b1_meaning",
      exists: fs.existsSync(path.join(AI_ROOT, "public", "session.html")),
      url: `${aiSrv.baseUrl}/session/mock_b1`,
      waitSelector: "#stageBar .stage-btn",
      setupSteps: [
        `document.querySelector('#stageBar button[data-stage="intake"]')?.click()`,
        `document.querySelector('#subtabBar button[data-tab="b_meaning"]')?.click()`
      ],
      verifyScript: `(() => {
        if (document.querySelector("#tlSlider") || document.querySelector("#regSlider") || document.querySelector("#timelineCanvas")) {
          return { ok: false, wave1Pending: true, reason: "Legacy timeline slider/canvas still rendered in Meaning tab" };
        }
        return { ok: true };
      })()`
    },
    {
      id: "ai_session_b1_consolidation_tabs",
      exists: fs.existsSync(path.join(AI_ROOT, "public", "session.html")),
      url: `${aiSrv.baseUrl}/session/mock_b1`,
      waitSelector: "#stageBar .stage-btn",
      setupSteps: [
        `document.querySelector('#stageBar button[data-stage="consolidation"]')?.click()`,
        `document.querySelector('#subtabBar button[data-tab="e_reading"]')?.click()`,
        `document.querySelector('.pre-highlighted-vocab, .vocab-hit')?.click()`
      ],
      verifyScript: `(() => {
        const tabs = [...document.querySelectorAll('#subtabBar button[data-tab]')].map((b) => b.dataset.tab);
        const iG = tabs.indexOf("g_comp");
        const iK = tabs.indexOf("k_gap_text");
        const iL = tabs.indexOf("l_true_false");
        if (iG === -1 || iK !== iG + 1 || iL !== iK + 1) {
          return { ok: false, wave1Pending: true, reason: "Expected adjacent tab order g_comp -> k_gap_text -> l_true_false, got: " + tabs.join(", ") };
        }
        const pop = document.getElementById("wordPopover");
        if (!pop || pop.classList.contains("hidden")) {
          return { ok: false, reason: "Word Inspector (#wordPopover) did not open when clicking highlighted vocab" };
        }
        return { ok: true };
      })()`
    },
    {
      id: "ai_session_b1_cipher",
      exists: fs.existsSync(path.join(AI_ROOT, "public", "session.html")),
      url: `${aiSrv.baseUrl}/session/mock_b1`,
      waitSelector: "#stageBar .stage-btn",
      setupSteps: [
        `document.querySelector('#stageBar button[data-stage="consolidation"]')?.click()`,
        `document.querySelector('#subtabBar button[data-tab="r_cipher"]')?.click()`
      ],
      verifyScript: `(() => {
        const txt = document.getElementById("tabStage")?.textContent || "";
        if (!/lantern|resilient|horizon/i.test(txt)) {
          return { ok: false, wave1Pending: true, reason: "Splash Cipher missing lesson vocab word bank" };
        }
        return { ok: true };
      })()`
    },
    {
      id: "ai_session_a0",
      exists: fs.existsSync(path.join(AI_ROOT, "public", "session.html")),
      url: `${aiSrv.baseUrl}/session/mock_a0`,
      waitSelector: "#stageBar .stage-btn",
      setupSteps: [
        `document.querySelector('#stageBar button[data-stage="intake"]')?.click()`,
        `window.__a0IntakeTabs = [...document.querySelectorAll('#subtabBar button[data-tab]')].map((b) => b.dataset.tab)`,
        `document.querySelector('#stageBar button[data-stage="consolidation"]')?.click()`,
        `window.__a0ConsTabs = [...document.querySelectorAll('#subtabBar button[data-tab]')].map((b) => b.dataset.tab)`
      ],
      verifyScript: `(() => {
        const all = [...(window.__a0IntakeTabs || []), ...(window.__a0ConsTabs || [])];
        if (all.includes("a_form") || all.includes("d_prac_meaning")) {
          return { ok: false, wave1Pending: true, reason: "A0 must exclude a_form and d_prac_meaning, got: " + all.join(", ") };
        }
        return { ok: true };
      })()`
    },
    {
      id: "ai_guide",
      exists: fs.existsSync(path.join(AI_ROOT, "public", "guide.html")),
      url: `${aiSrv.baseUrl}/guide.html`
    },
    {
      id: "ai_terms",
      exists: fs.existsSync(path.join(AI_ROOT, "public", "terms.html")),
      url: `${aiSrv.baseUrl}/terms.html`,
      verifyScript: `(() => {
        const txt = document.body?.innerText || "";
        if (!/6D/i.test(txt)) return { ok: false, reason: "terms.html missing Section 6D text" };
        return { ok: true };
      })()`
    },
    {
      id: "ai_privacy",
      exists: fs.existsSync(path.join(AI_ROOT, "public", "privacy.html")),
      url: `${aiSrv.baseUrl}/privacy.html`,
      verifyScript: `(() => {
        const txt = document.body?.innerText || "";
        if (!/6D/i.test(txt)) return { ok: false, reason: "privacy.html missing Section 6D text" };
        return { ok: true };
      })()`
    },
    {
      id: "ai_level_test",
      exists: fs.existsSync(path.join(AI_ROOT, "public", "level-test.html")),
      url: `${aiSrv.baseUrl}/level-test.html`
    },
    {
      id: "ai_starter_library",
      exists: fs.existsSync(path.join(AI_ROOT, "public", "starter-library.html")),
      url: `${aiSrv.baseUrl}/starter-library.html`
    },
    {
      id: "marketing_console",
      exists: fs.existsSync(path.join(MARKETING_ROOT, "public", "index.html")),
      url: `${mktSrv.baseUrl}/index.html`
    },
    {
      id: "pme_console",
      exists: fs.existsSync(path.join(PME_ROOT, "public", "index.html")),
      url: `${pmeSrv.baseUrl}/index.html`
    },
    {
      id: "pme_docs",
      exists: fs.existsSync(path.join(PME_ROOT, "public", "docs.html")),
      url: `${pmeSrv.baseUrl}/docs.html`
    }
  ];

  const results = [];
  const pendingTargets = [];
  const failures = [];

  try {
    for (const target of targets) {
      if (!target.exists) {
        if (SMOKE_MODE) {
          pendingTargets.push(target.id);
          continue;
        } else {
          failures.push(`Missing required Wave 1 UI target: ${target.id} (${target.url})`);
          continue;
        }
      }

      for (const vp of VIEWPORTS) {
        try {
          const r = await captureAndVerify(cdp, { ...target, vp });
          results.push(r);
          console.log(`✅ ${target.id} [${vp.name}] -> ${path.basename(r.screenshot)} (${r.metrics.scrollWidth}/${r.metrics.innerWidth})`);
        } catch (err) {
          failures.push(`${target.id} [${vp.name}]: ${err.message}`);
          console.error(`❌ ${target.id} [${vp.name}]: ${err.message}`);
        }
      }
    }
  } finally {
    await cdp.close();
    aiSrv.server.close();
    mktSrv.server.close();
    pmeSrv.server.close();
  }

  const report = {
    mode: SMOKE_MODE ? "smoke" : "strict",
    timestamp: new Date().toISOString(),
    screenshotsDir: SCREENSHOTS_DIR,
    passedCount: results.length,
    pendingTargets,
    failures,
    results
  };
  fs.writeFileSync(path.join(SCREENSHOTS_DIR, "visual_cdp_report.json"), JSON.stringify(report, null, 2));

  if (pendingTargets.length) {
    console.log(`ℹ️ Pending Wave 1 targets (skipped in --smoke mode): ${pendingTargets.join(", ")}`);
  }
  if (failures.length) {
    console.error(`\n❌ Visual CDP Verification failed (${failures.length} issues)`);
    process.exit(1);
  }
  console.log(`\n🎉 Visual CDP Verification passed (${results.length} viewport checks, 0 errors, 0 horizontal overflow).`);
}

main().catch((err) => {
  console.error("Fatal CDP harness error:", err);
  process.exit(1);
});
