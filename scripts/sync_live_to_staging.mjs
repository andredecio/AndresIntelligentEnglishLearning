#!/usr/bin/env node
// scripts/sync_live_to_staging.mjs
// Strictly ONE-WAY, sanitized, selective Firestore snapshot tool:
//   SOURCE (READ-ONLY): enduring-victor-460703-a2 (Live Production)
//   TARGET (WRITE):     ai-learning-staging-edu   (Isolated Staging DB)
//
// Usage:
//   node scripts/sync_live_to_staging.mjs --collections=pricing,themes,courses,lessons,vocabulary,phonology,ownerProfile --vocab-limit=250 --lessons-limit=50 [--reset]

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SOURCE_PROJECT = "enduring-victor-460703-a2";
const TARGET_PROJECT = "ai-learning-staging-edu";
const FS_BASE = "https://firestore.googleapis.com/v1";

// Hard safety guard — NEVER allow writing to Live Production
if (TARGET_PROJECT === SOURCE_PROJECT || TARGET_PROJECT === "enduring-victor-460703-a2") {
  console.error("FATAL: Refusing to write to production project.");
  process.exit(1);
}

const OWNER_UIDS = [
  "vaS3QK3RjHSOYKbq7mCfMNYYlLl1", // andredecio100@gmail.com
  "WxGARaxfYcQCrR7YXBn6jcmf8Ix2"  // andredecio@yahoo.com
];

function parseArgs(argv) {
  const opts = {
    collections: ["pricing", "themes", "courses", "lessons", "vocabulary", "phonology", "ownerProfile"],
    lessonsLimit: 50,
    coursesLimit: 50,
    vocabLimit: 250,
    phonologyLimit: 250,
    reset: false
  };
  for (const arg of argv.slice(2)) {
    if (arg === "--reset") {
      opts.reset = true;
    } else if (arg.startsWith("--collections=")) {
      const raw = arg.slice("--collections=".length).trim();
      opts.collections = raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [];
    } else if (arg.startsWith("--lessons-limit=")) {
      const v = arg.slice("--lessons-limit=".length).trim();
      opts.lessonsLimit = v === "all" ? 0 : Math.max(1, Number(v) || 50);
    } else if (arg.startsWith("--courses-limit=")) {
      const v = arg.slice("--courses-limit=".length).trim();
      opts.coursesLimit = v === "all" ? 0 : Math.max(1, Number(v) || 50);
    } else if (arg.startsWith("--vocab-limit=")) {
      const v = arg.slice("--vocab-limit=".length).trim();
      opts.vocabLimit = v === "all" ? 0 : Math.max(1, Number(v) || 250);
    } else if (arg.startsWith("--phonology-limit=")) {
      const v = arg.slice("--phonology-limit=".length).trim();
      opts.phonologyLimit = v === "all" ? 0 : Math.max(1, Number(v) || 250);
    }
  }
  return opts;
}

function getFirebaseAccessToken() {
  const cfgPath = path.join(os.homedir(), ".config", "configstore", "firebase-tools.json");
  const readTok = () => {
    if (!fs.existsSync(cfgPath)) return null;
    const data = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    return data?.tokens || null;
  };
  let tok = readTok();
  const expired = !tok?.access_token || Number(tok.expires_at || 0) <= Date.now() + 60_000;
  if (expired) {
    console.log("[sync] Refreshing Firebase CLI OAuth token...");
    const fbBin = process.platform === "win32" ? "firebase.cmd" : "firebase";
    execFileSync(fbBin, ["projects:list", "--non-interactive"], { stdio: "ignore", shell: process.platform === "win32" });
    tok = readTok();
  }
  if (!tok?.access_token) {
    throw new Error("Firebase CLI is not authenticated. Run `firebase login` first.");
  }
  return tok.access_token;
}

async function fsFetch(url, token, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers || {})
    }
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Firestore REST ${res.status} on ${url}: ${txt.slice(0, 260)}`);
  }
  return res.json();
}

async function listDocs(projectId, collectionId, token, maxDocs = 0) {
  const docs = [];
  let pageToken = "";
  const pageSize = maxDocs > 0 ? Math.min(100, maxDocs) : 100;
  while (true) {
    const qs = new URLSearchParams({ pageSize: String(pageSize) });
    if (pageToken) qs.set("pageToken", pageToken);
    const url = `${FS_BASE}/projects/${projectId}/databases/(default)/documents/${encodeURIComponent(collectionId)}?${qs}`;
    const data = await fsFetch(url, token);
    const batch = Array.isArray(data.documents) ? data.documents : [];
    for (const d of batch) {
      docs.push(d);
      if (maxDocs > 0 && docs.length >= maxDocs) return docs;
    }
    if (!data.nextPageToken || batch.length === 0) break;
    pageToken = data.nextPageToken;
  }
  return docs;
}

async function commitWrites(targetProject, writes, token) {
  if (!writes.length) return;
  const CHUNK = 80;
  for (let i = 0; i < writes.length; i += CHUNK) {
    const slice = writes.slice(i, i + CHUNK);
    await fsFetch(`${FS_BASE}/projects/${targetProject}/databases/(default)/documents:commit`, token, {
      method: "POST",
      body: JSON.stringify({ writes: slice })
    });
  }
}

async function clearTargetCollection(collectionId, token) {
  const existing = await listDocs(TARGET_PROJECT, collectionId, token, 0);
  if (!existing.length) return 0;
  const deletes = existing.map((d) => ({ delete: d.name }));
  await commitWrites(TARGET_PROJECT, deletes, token);
  return existing.length;
}

function remapDocName(sourceDocName) {
  const prefix = `projects/${SOURCE_PROJECT}/databases/(default)/documents/`;
  if (!sourceDocName.startsWith(prefix)) {
    throw new Error(`Unexpected source document path: ${sourceDocName}`);
  }
  const rel = sourceDocName.slice(prefix.length);
  return `projects/${TARGET_PROJECT}/databases/(default)/documents/${rel}`;
}

async function syncCollection(collectionId, token, { maxDocs = 0, reset = false } = {}) {
  if (reset) {
    const wiped = await clearTargetCollection(collectionId, token);
    if (wiped > 0) console.log(`  [reset] Cleared ${wiped} existing doc(s) from staging/${collectionId}`);
  }
  const docs = await listDocs(SOURCE_PROJECT, collectionId, token, maxDocs);
  if (!docs.length) {
    console.log(`  [skip] ${collectionId}: 0 docs found in live`);
    return 0;
  }
  const writes = docs.map((d) => ({
    update: {
      name: remapDocName(d.name),
      fields: d.fields || {}
    }
  }));
  await commitWrites(TARGET_PROJECT, writes, token);
  console.log(`  [ok]   ${collectionId}: synced ${docs.length} doc(s) -> ${TARGET_PROJECT}`);
  return docs.length;
}

async function syncSanitizedOwnerProfiles(token) {
  let count = 0;
  const writes = [];
  for (const uid of OWNER_UIDS) {
    const url = `${FS_BASE}/projects/${SOURCE_PROJECT}/databases/(default)/documents/users/${uid}`;
    let srcDoc = null;
    try {
      srcDoc = await fsFetch(url, token);
    } catch (_) {
      continue;
    }
    const f = { ...(srcDoc.fields || {}) };
    // Sanitize: strip live Stripe customer IDs & give a clean $100 staging test balance
    delete f.stripeCustomerId;
    delete f.stripeAccountId;
    f.walletBalanceUsd = { doubleValue: 100.0 };
    f.isStagingTestWallet = { booleanValue: true };
    writes.push({
      update: {
        name: `projects/${TARGET_PROJECT}/databases/(default)/documents/users/${uid}`,
        fields: f
      }
    });
    count++;
  }
  if (writes.length) {
    await commitWrites(TARGET_PROJECT, writes, token);
  }
  console.log(`  [ok]   users (owner-only sanitized): synced ${count} founder profile(s) with $100.00 staging test wallet`);
  return count;
}

async function main() {
  const opts = parseArgs(process.argv);
  const startedAt = Date.now();
  console.log("================================================================");
  console.log(`LIVE -> STAGING SELECTIVE DB SYNC (ONE-WAY, SANITIZED)`);
  console.log(`  Source (Read-Only): ${SOURCE_PROJECT}`);
  console.log(`  Target (Write):     ${TARGET_PROJECT}`);
  console.log(`  Groups selected:    ${opts.collections.join(", ") || "(none)"}`);
  console.log(`  Reset target first: ${opts.reset ? "YES" : "NO (merge/overwrite)"}`);
  console.log("================================================================");

  if (!opts.collections.length) {
    console.log("No collections selected. Nothing to do.");
    return;
  }

  const token = getFirebaseAccessToken();
  let totalSynced = 0;

  const selected = new Set(opts.collections);

  if (selected.has("pricing")) {
    totalSynced += await syncCollection("Pricing", token, { maxDocs: 0, reset: opts.reset });
  }
  if (selected.has("themes")) {
    totalSynced += await syncCollection("Themes", token, { maxDocs: 0, reset: opts.reset });
    totalSynced += await syncCollection("learning_points", token, { maxDocs: 0, reset: opts.reset });
  }
  if (selected.has("courses")) {
    totalSynced += await syncCollection("COURSE", token, { maxDocs: opts.coursesLimit, reset: opts.reset });
  }
  if (selected.has("lessons")) {
    totalSynced += await syncCollection("LESSON", token, { maxDocs: opts.lessonsLimit, reset: opts.reset });
  }
  if (selected.has("vocabulary")) {
    totalSynced += await syncCollection("vocabulary", token, { maxDocs: opts.vocabLimit, reset: opts.reset });
  }
  if (selected.has("phonology")) {
    totalSynced += await syncCollection("syllables", token, { maxDocs: opts.phonologyLimit, reset: opts.reset });
    totalSynced += await syncCollection("phonemes", token, { maxDocs: opts.phonologyLimit, reset: opts.reset });
  }
  if (selected.has("ownerProfile")) {
    totalSynced += await syncSanitizedOwnerProfiles(token);
  }

  const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log("================================================================");
  console.log(`SYNC COMPLETE: ${totalSynced} document(s) written to ${TARGET_PROJECT} in ${secs}s.`);
  console.log(`Live production (${SOURCE_PROJECT}) was strictly READ-ONLY and untouched.`);
  console.log("================================================================");
}

main().catch((err) => {
  console.error("[sync] FAILED:", err.message);
  process.exit(1);
});
