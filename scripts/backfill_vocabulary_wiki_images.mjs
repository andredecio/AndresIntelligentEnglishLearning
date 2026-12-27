#!/usr/bin/env node
// scripts/backfill_vocabulary_wiki_images.mjs
// Polite, resumable $0.00 Wikimedia/Wikipedia secondary image backfill for Firestore `vocabulary` collection.
//
// DUAL-IMAGE PRIORITY GUARANTEE:
//   - Writes ONLY `wikiImageUrl`, `wikiImagePageUrl`, `wikiImageTitle`, `wikiImageCheckedAt`
//   - NEVER overwrites primary Vertex/Gemini `imageUrl` or `IMAGEURL`
//   - Whenever a teacher adds a word to a lesson, `compileLessonPayload` still generates bespoke AI art into `imageUrl`,
//     which automatically takes display priority (`imageUrl || wikiImageUrl`)!
//
// Usage:
//   node scripts/backfill_vocabulary_wiki_images.mjs --project=ai-learning-staging-edu --limit=200
//   node scripts/backfill_vocabulary_wiki_images.mjs --project=enduring-victor-460703-a2 --limit=16000
//   node scripts/backfill_vocabulary_wiki_images.mjs --project=ai-learning-staging-edu --dry-run --limit=50

import fs from "node:fs";
import path from "node:path";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { fetchSafeWikipediaImage, normalizeWordClearingToken } from "../functions/lessonStudio/wordClearing.js";

const args = process.argv.slice(2);
const projectId = args.find((a) => a.startsWith("--project="))?.split("=")[1] || "ai-learning-staging-edu";
const limitArg = Number(args.find((a) => a.startsWith("--limit="))?.split("=")[1] || 0); // 0 = all remaining
const concurrency = Math.max(1, Math.min(8, Number(args.find((a) => a.startsWith("--concurrency="))?.split("=")[1] || 5)));
const dryRun = args.includes("--dry-run");
const forceRecheck = args.includes("--force");

const SA_CANDIDATES = projectId === "ai-learning-staging-edu"
  ? [
      path.resolve(".local-secrets/staging-service-account.json"),
      path.resolve(".local-secrets/ai-learning-staging-edu-firebase-adminsdk.json")
    ]
  : [
      path.resolve(".local-secrets/key.json"),
      path.resolve(".local-secrets/service-account.json"),
      path.resolve(".local-secrets/enduring-victor-460703-a2-firebase-adminsdk.json")
    ];

const saPath = SA_CANDIDATES.find((p) => fs.existsSync(p));
if (!saPath) {
  console.error(`[wiki-backfill] Service account missing for ${projectId}. Checked: ${SA_CANDIDATES.join(", ")}`);
  process.exit(1);
}

if (!getApps().length) {
  initializeApp({
    credential: cert(JSON.parse(fs.readFileSync(saPath, "utf8"))),
    projectId
  });
}

const db = getFirestore();
const progressFile = path.resolve(`.local-secrets/wiki-backfill-${projectId}.json`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Deduplicate Wikimedia lookups in-memory across `{word}-{pos}` rows that share the same English base word!
const wikiResultMemo = new Map();

async function resolveWikiForBaseWord(baseWord) {
  if (wikiResultMemo.has(baseWord)) return wikiResultMemo.get(baseWord);
  const res = await fetchSafeWikipediaImage(baseWord);
  wikiResultMemo.set(baseWord, res);
  await sleep(110); // Polite Wikimedia pacing (~5-8 req/sec across workers)
  return res;
}

async function run() {
  const startedAt = Date.now();
  let lastDocId = null;
  let totalScanned = 0;
  let skippedAlreadyChecked = 0;
  let matchedImages = 0;
  let noImageFound = 0;
  let writtenDocs = 0;

  if (!forceRecheck && fs.existsSync(progressFile)) {
    try {
      const saved = JSON.parse(fs.readFileSync(progressFile, "utf8"));
      if (saved.lastDocId && !saved.completed) {
        lastDocId = saved.lastDocId;
        console.log(`[wiki-backfill] Resuming ${projectId} after doc "${lastDocId}"...`);
      }
    } catch (_) {}
  }

  const PAGE_SIZE = 400;
  let reachedLimit = false;

  while (!reachedLimit) {
    let q = db.collection("vocabulary").orderBy("__name__").limit(PAGE_SIZE);
    if (lastDocId) q = q.startAfter(lastDocId);
    const snap = await q.get();
    if (snap.empty) break;

    const todo = [];
    for (const docSnap of snap.docs) {
      totalScanned += 1;
      lastDocId = docSnap.id;
      const d = docSnap.data() || {};
      if (!forceRecheck && (d.wikiImageUrl || d.wikiImageCheckedAt)) {
        skippedAlreadyChecked += 1;
        continue;
      }
      // Extract clean base word from `word`, `TITLE`, or doc ID (`electricity` or `electricity-noun`)
      const rawWord = String(d.word || d.TITLE || docSnap.id.split("-")[0] || "").trim();
      const baseWord = normalizeWordClearingToken(rawWord);
      todo.push({ ref: docSnap.ref, id: docSnap.id, baseWord });
      if (limitArg > 0 && (matchedImages + noImageFound + todo.length) >= limitArg) {
        reachedLimit = true;
        break;
      }
    }

    // Resolve Wikipedia thumbnails in polite concurrent chunks
    const batchWrites = [];
    for (let i = 0; i < todo.length; i += concurrency) {
      const slice = todo.slice(i, i + concurrency);
      const resolved = await Promise.all(
        slice.map(async (item) => {
          const wiki = item.baseWord ? await resolveWikiForBaseWord(item.baseWord) : null;
          return { ...item, wiki };
        })
      );
      for (const r of resolved) {
        if (r.wiki) {
          matchedImages += 1;
          batchWrites.push({
            ref: r.ref,
            patch: {
              wikiImageUrl: r.wiki.wikiImageUrl,
              wikiImagePageUrl: r.wiki.wikiImagePageUrl,
              wikiImageTitle: r.wiki.wikiImageTitle,
              wikiImageCheckedAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp()
            }
          });
        } else {
          noImageFound += 1;
          batchWrites.push({
            ref: r.ref,
            patch: {
              wikiImageCheckedAt: FieldValue.serverTimestamp()
            }
          });
        }
      }
    }

    if (!dryRun && batchWrites.length > 0) {
      const batch = db.batch();
      for (const w of batchWrites) {
        batch.set(w.ref, w.patch, { merge: true });
      }
      await batch.commit();
      writtenDocs += batchWrites.length;
    }

    // Persist checkpoint after every page
    if (!dryRun) {
      fs.mkdirSync(path.dirname(progressFile), { recursive: true });
      fs.writeFileSync(progressFile, JSON.stringify({
        projectId,
        lastDocId,
        totalScanned,
        skippedAlreadyChecked,
        matchedImages,
        noImageFound,
        writtenDocs,
        completed: snap.size < PAGE_SIZE && !reachedLimit,
        updatedAt: new Date().toISOString()
      }, null, 2));
    }

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`[wiki-backfill] ${projectId} | scanned=${totalScanned} skipped=${skippedAlreadyChecked} matched=${matchedImages} noImg=${noImageFound} written=${writtenDocs} (${elapsedSec}s)`);

    if (snap.size < PAGE_SIZE) break;
  }

  console.log(JSON.stringify({
    ok: true,
    projectId,
    dryRun,
    totalScanned,
    skippedAlreadyChecked,
    matchedImages,
    noImageFound,
    writtenDocs,
    uniqueBaseWordsQueried: wikiResultMemo.size,
    elapsedSec: Number(((Date.now() - startedAt) / 1000).toFixed(1))
  }, null, 2));
}

run().catch((err) => {
  console.error("[wiki-backfill] Fatal error:", err);
  process.exit(1);
});
