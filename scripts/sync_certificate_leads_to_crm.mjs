#!/usr/bin/env node
// scripts/sync_certificate_leads_to_crm.mjs
// Syncs web-app Firestore `certificateLeads` into the local Marketing Engine Contacts Database
// (zero duplicates by canonical email; preserves inviter attribution, CEFR level, and email-sent status).
//
// Usage:
//   node scripts/sync_certificate_leads_to_crm.mjs                 # syncs Staging (default) or --project=enduring-victor-460703-a2
//   node scripts/sync_certificate_leads_to_crm.mjs --project=ai-learning-staging-edu

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const args = process.argv.slice(2);
const projectArg = args.find((a) => a.startsWith("--project="))?.split("=")[1] || "enduring-victor-460703-a2";

const SERVICE_ACCOUNT_CANDIDATES = projectArg === "ai-learning-staging-edu"
  ? [
      path.resolve(".local-secrets/staging-service-account.json"),
      path.resolve(".local-secrets/ai-learning-staging-edu-firebase-adminsdk.json")
    ]
  : [
      path.resolve(".local-secrets/key.json"),
      path.resolve(".local-secrets/service-account.json"),
      path.resolve(".local-secrets/enduring-victor-460703-a2-firebase-adminsdk.json")
    ];

const saPath = SERVICE_ACCOUNT_CANDIDATES.find((p) => fs.existsSync(p));
if (!saPath) {
  console.error(`[sync-cert-leads] No service account JSON found for ${projectArg}. Checked: ${SERVICE_ACCOUNT_CANDIDATES.join(", ")}`);
  process.exit(1);
}

if (!getApps().length) {
  initializeApp({
    credential: cert(JSON.parse(fs.readFileSync(saPath, "utf8"))),
    projectId: projectArg
  });
}

const db = getFirestore();
const CRM_DB_MOD_PATH = "C:/Users/ACER/.gemini/antigravity/scratch/Marketing Engine/functions/crm/contactsDb.js";
const { loadContactsDb, saveContactsDb } = await import(pathToFileURL(CRM_DB_MOD_PATH).href);

const snap = await db.collection("certificateLeads").get();
const crmDb = loadContactsDb();

const byEmail = new Map();
for (const c of crmDb.contacts) {
  const em = String(c.email || "").trim().toLowerCase();
  if (em) byEmail.set(em, c);
}

let createdCount = 0;
let updatedCount = 0;

for (const docSnap of snap.docs) {
  const lead = docSnap.data() || {};
  const email = String(lead.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) continue;

  const band = lead.cefrProfile?.overall || "Unknown";
  const inviterLabel = lead.referredByName
    ? `${lead.referredByName} (${lead.referredBy || lead.referredByUid || ""})`
    : (lead.referredBy || lead.referredByUid || "Direct / Organic");
  const sentAtIso = lead.lastEmailSentAtIso || new Date().toISOString();
  const noteTag = `[CEFR Cert Lead · Band ${band} · Cert ${lead.certId || "—"} · Invited by: ${inviterLabel} · Cert Email Sent: ${lead.emailSent ? "YES" : "NO"} (${sentAtIso.slice(0, 10)})]`;

  const existing = byEmail.get(email);
  if (existing) {
    existing.invitedBy = lead.referredByName || lead.referredBy || existing.invitedBy || "";
    existing.referredByUid = lead.referredByUid || lead.referredBy || existing.referredByUid || "";
    existing.cefrLevel = band;
    if (lead.emailSent) {
      existing.emailsSentCount = Math.max(Number(existing.emailsSentCount || 0), Number(lead.emailCount || 1));
      existing.lastContactedAt = sentAtIso;
      if (existing.status === "new") existing.status = "contacted";
    }
    if (!String(existing.notes || "").includes(lead.certId || noteTag)) {
      existing.notes = [existing.notes, noteTag].filter(Boolean).join(" | ").slice(0, 1200);
    }
    existing.updatedAt = new Date().toISOString();
    updatedCount += 1;
  } else {
    const cid = `stud_cert_${docSnap.id.slice(0, 10)}`;
    const record = {
      contactId: cid,
      contactType: "student",
      name: String(lead.displayName || email.split("@")[0]).trim(),
      organization: "",
      email,
      socialIds: { facebook: "", whatsapp: "", line: "", linkedin: "", other: "" },
      physicalAddress: "",
      nationality: "",
      gender: "",
      classTitle: `CEFR ${band} Diagnostic`,
      notes: noteTag,
      status: lead.emailSent ? "contacted" : "new",
      suppressed: Boolean(lead.unsubscribedAt),
      emailsSentCount: lead.emailSent ? Math.max(1, Number(lead.emailCount || 1)) : 0,
      lastContactedAt: lead.emailSent ? sentAtIso : null,
      nextFollowUpAt: null,
      refCode: `ref_${cid}`,
      invitedBy: lead.referredByName || lead.referredBy || "",
      referredByUid: lead.referredByUid || lead.referredBy || "",
      cefrLevel: band,
      directRevenueUsd: 0,
      referralsCount: 0,
      referralRevenueUsd: 0,
      source: "cefr_certificate_lead",
      createdAt: sentAtIso,
      updatedAt: new Date().toISOString()
    };
    crmDb.contacts.push(record);
    byEmail.set(email, record);
    createdCount += 1;
  }
}

if (createdCount > 0 || updatedCount > 0) {
  saveContactsDb(crmDb);
}

console.log(JSON.stringify({
  ok: true,
  project: projectArg,
  firestoreLeadsScanned: snap.size,
  crmCreated: createdCount,
  crmUpdated: updatedCount,
  totalCrmContacts: crmDb.contacts.length
}, null, 2));
