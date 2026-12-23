// tests/regression/youtube_transcript_sync.test.mjs
// Verifies global YouTube caption XML parsing (Format 3 manual + ASR + Format 1),
// content-aware transcript snapping, and strict video-duration clamping.

import test from "node:test";
import assert from "node:assert/strict";
import { parseYouTubeCaptionXml, normalizeSupadataSegments, evaluateSupadataOpsAlert } from "../../functions/lessonStudio/mediaHelper.js";
import { snapVideoClipsToTranscriptBoundaries, normalizeContiguousTimedLines, sanitizeVideoClips } from "../../functions/lessonStudio/prepareMainText.js";
import { computeUsageCost, DEFAULT_USD_PRICING } from "../../functions/helpers/billingService.js";

test("YT-1: parseYouTubeCaptionXml parses Format 3 manual + ASR <s> word tags, decodes entities, strips [Music], and clamps overlaps", () => {
  const xml = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>
    <p t="1500" d="2000">[Music]</p>
    <p t="4000" d="3500">Hello &amp; welcome to &quot;AI Learning&quot;.</p>
    <p t="7000" d="2400"><s ac="0">Let&#39;s</s><s t="200"> check</s><s t="500"> this</s><s t="800"> clip.</s></p>
    <p t="9500" d="1000">
</p>
  </body></timedtext>`;

  const segs = parseYouTubeCaptionXml(xml);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].startSec, 4);
  assert.equal(segs[0].endSec, 7); // clamped to next cue's startSec (7.0) instead of overlapping at 7.5
  assert.equal(segs[0].text, 'Hello & welcome to "AI Learning".');
  assert.equal(segs[1].startSec, 7);
  assert.equal(segs[1].endSec, 9.4);
  assert.equal(segs[1].text, "Let's check this clip.");
});

test("YT-2: parseYouTubeCaptionXml falls back cleanly to legacy Format 1 <text> XML", () => {
  const xml = `<transcript><text start="12.5" dur="3.0">Good morning, class.</text><text start="16.0" dur="2.5">Open your books.</text></transcript>`;
  const segs = parseYouTubeCaptionXml(xml);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].startSec, 12.5);
  assert.equal(segs[0].endSec, 15.5);
  assert.equal(segs[1].text, "Open your books.");
});

test("YT-3: snapVideoClipsToTranscriptBoundaries recovers from multi-second timestamp drift using content-aware word anchor", () => {
  const segs = [
    { startSec: 10.0, endSec: 13.5, text: "Welcome to our studio lesson." },
    { startSec: 14.2, endSec: 18.0, text: "First, let us check contradiction versus argument." },
    { startSec: 18.1, endSec: 22.0, text: "An argument is a connected series of statements." },
    { startSec: 23.0, endSec: 26.5, text: "Contradiction is just the automatic gainsaying." }
  ];

  // Simulate Gemini drifting by +8 seconds on startSec while quoting the line at 14.2s
  const snapped = snapVideoClipsToTranscriptBoundaries(
    [{ id: 1, startSec: 22, endSec: 32, title: "Contradiction", transcript: "First, let us check contradiction versus argument." }],
    segs
  );

  assert.equal(snapped[0].startSec, 14.2);
  assert.equal(snapped[0].snappedToSentence, true);
  assert.equal(snapped[0].captionGrounded, true);
  assert.ok(Array.isArray(snapped[0].timedLines) && snapped[0].timedLines.length >= 2);
  assert.equal(snapped[0].timedLines[0].s, 14.2);
});

test("YT-4: normalizeContiguousTimedLines & sanitizeVideoClips clamp stretched lines and drop 40s silent jumps so clips keep crisp stop points", () => {
  const dirtyClip = {
    id: 2,
    startSec: 51,
    endSec: 113,
    title: "Entering the Wrong Room",
    timedLines: [
      { s: 51, e: 52, t: "What do you want?" },
      { s: 53, e: 54, t: "Well, I was told outside..." },
      { s: 54, e: 58, t: "Don't give me that, you snotty-faced heap of parrot droppings!" },
      { s: 58, e: 59, t: "What?" },
      { s: 59, e: 108, t: "Shut your festering gob, you tit! Your type makes me puke, you vacuous, toffee-nosed, malodorous pervert!" },
      { s: 109, e: 111, t: "What? I came in here for an argument!" },
      { s: 111, e: 113, t: "Oh, I'm sorry, this is abuse." }
    ],
    paraIdx: 1
  };
  const norm = normalizeContiguousTimedLines(dirtyClip.timedLines, 370);
  assert.equal(norm.length, 5);
  assert.ok(norm[4].e <= 69, `expected clamped line end <= 69s, got ${norm[4].e}`);
  const sanitized = sanitizeVideoClips([dirtyClip], 4, 370);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].startSec, 51);
  assert.ok(sanitized[0].endSec <= 70, `expected crisp clip stop <= 70s, got ${sanitized[0].endSec}`);
});

test("YT-5: normalizeSupadataSegments converts millisecond offsets, strips [Music], decodes entities, and clamps overlaps", () => {
  const segs = normalizeSupadataSegments([
    { text: "[Music]", offset: 0, duration: 2000, lang: "en" },
    { text: "Gibbons are the &quot;fastest&quot; tree-swinging apes.", offset: 4120, duration: 4000, lang: "en" },
    { text: "They move at 35 miles per hour!", offset: 7800, duration: 2400, lang: "en" }
  ]);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].startSec, 4.12);
  assert.equal(segs[0].endSec, 7.8); // clamped cleanly to next segment's startSec
  assert.equal(segs[0].text, 'Gibbons are the "fastest" tree-swinging apes.');
  assert.equal(segs[1].startSec, 7.8);
  assert.equal(segs[1].endSec, 10.2);
});

test("YT-6: billingService bills uncached Supadata transcriptLookups with guaranteed positive overhead margin", () => {
  const billed = computeUsageCost(
    {
      aiCalls: [{ model: "gemini-2.5-flash", usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 800 } }],
      transcriptLookups: 1
    },
    DEFAULT_USD_PRICING
  );
  const cached = computeUsageCost(
    {
      aiCalls: [{ model: "gemini-2.5-flash", usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 800 } }],
      transcriptLookups: 0
    },
    DEFAULT_USD_PRICING
  );
  assert.equal(billed.breakdown.transcriptLookups, 1);
  assert.equal(cached.breakdown.transcriptLookups, 0);
  assert.ok(billed.rawGoogleCostUsd > cached.rawGoogleCostUsd);
  assert.ok(billed.customerChargeUsd > billed.rawGoogleCostUsd);
});

test("YT-7: evaluateSupadataOpsAlert triggers P2 warning at 80% monthly quota (once) and P1 on HTTP 402/429/401", () => {
  // Below 80% -> no alert
  assert.equal(evaluateSupadataOpsAlert({ outcome: "api_hit", apiCreditsUsed: 79, monthlyLimit: 100, warnPct: 80 }), null);
  // At 80% -> P2 warning
  const warn = evaluateSupadataOpsAlert({ outcome: "api_hit", apiCreditsUsed: 80, monthlyLimit: 100, warnPct: 80, warned80Sent: false, plan: "free" });
  assert.equal(warn?.severityHint, "P2");
  assert.equal(warn?.category, "transcript_quota_warning");
  // Already warned once this month -> suppressed
  assert.equal(evaluateSupadataOpsAlert({ outcome: "api_hit", apiCreditsUsed: 85, monthlyLimit: 100, warnPct: 80, warned80Sent: true }), null);
  // HTTP 402 / 429 -> immediate P1 exhaustion alert
  const exhausted = evaluateSupadataOpsAlert({ outcome: "quota_exceeded", httpStatus: 429, apiCreditsUsed: 100, monthlyLimit: 100, plan: "pro" });
  assert.equal(exhausted?.severityHint, "P1");
  assert.equal(exhausted?.category, "transcript_quota_exhausted");
  // HTTP 401 -> immediate P1 auth alert
  const authErr = evaluateSupadataOpsAlert({ outcome: "api_error", httpStatus: 401, videoId: "nrgB9Rb-0b8" });
  assert.equal(authErr?.severityHint, "P1");
  assert.equal(authErr?.category, "transcript_auth_error");
});
