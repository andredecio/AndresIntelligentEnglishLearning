// functions/lessonStudio/getLessonPayloadCdn.js
// Edge-cached HTTP delivery of sanitized student-safe lesson JSON.
// Behind Firebase Hosting rewrite: /api/lesson-payload/**
// Students #2 through #10,000 hit Firebase Hosting's global CDN edge with ZERO Firestore reads!

import { getApps, initializeApp } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import { getFirestore } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

export const getLessonPayloadCdn = regionalFunctions.https.onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") {
    res.status(204).send("");
    return;
  }
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  // Extract lessonId from /api/lesson-payload/<lessonId> or ?lessonId=...
  const pathParts = (req.path || "").split("/").filter(Boolean);
  const lastPart = pathParts[pathParts.length - 1];
  const lessonId =
    (req.query?.lessonId && String(req.query.lessonId).trim()) ||
    (lastPart && lastPart !== "lesson-payload" ? lastPart.trim() : "");

  if (!lessonId || !/^[a-zA-Z0-9_-]{3,128}$/.test(lessonId)) {
    res.status(400).json({ error: "Invalid or missing lessonId." });
    return;
  }

  const versionParam = req.query?.v ? Number(req.query.v) : null;
  const isVersioned = Number.isInteger(versionParam) && versionParam > 0;
  const storagePath = isVersioned
    ? `lesson_cdn/${lessonId}/v${versionParam}.json`
    : `lesson_cdn/${lessonId}/latest.json`;

  try {
    const bucket = getStorage().bucket();
    const file = bucket.file(storagePath);
    const [exists] = await file.exists();

    if (exists) {
      const [contents] = await file.download();
      res.set("Content-Type", "application/json; charset=utf-8");
      res.set(
        "Cache-Control",
        isVersioned
          ? "public, max-age=86400, s-maxage=31536000, immutable"
          : "public, max-age=300, s-maxage=3600"
      );
      res.status(200).send(contents);
      return;
    }

    // Fallback: if a legacy LESSON exists in Firestore without a CDN file yet, build sanitized response once
    const snap = await db.collection("LESSON").doc(lessonId).get();
    if (!snap.exists) {
      res.status(404).json({ error: "Lesson not found." });
      return;
    }

    const d = snap.data() || {};
    const payload = typeof d.compiled_json_payload === "string"
      ? JSON.parse(d.compiled_json_payload)
      : (d.compiled_json_payload || {
          lessonId,
          TITLE: d.TITLE || "Lesson",
          CEFR_LEVEL: d.CEFR_LEVEL || "B1",
          THEME: d.THEME || "",
          learningPointName: d.learningPointName || "",
          Main_Text: String(d.Main_Text || "").split(/\n{2,}/).filter(Boolean),
          vocabulary: [],
          enabledTabs: d.enabledTabs || ["first", "e_reading"]
        });

    delete payload.ownerUid;
    delete payload.billing;
    delete payload.googleClassroomTokens;

    res.set("Content-Type", "application/json; charset=utf-8");
    res.set("Cache-Control", "public, max-age=300, s-maxage=3600");
    res.status(200).json(payload);
  } catch (err) {
    functions.logger.error(`getLessonPayloadCdn error for ${lessonId}:`, err);
    res.status(500).json({ error: "Failed to load lesson payload." });
  }
});
