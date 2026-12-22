// public/js/profileOnboarding.js
// Captures optional learner/educator placement & profile metadata and calls savePlacementProfile

import { functions, auth } from "../firebase-services.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";

const PENDING_KEY = "aiLearning_pendingPlacement";

export function storePendingPlacement(data = {}) {
  try {
    const existing = getPendingPlacement() || {};
    const merged = {
      ...existing,
      ...data,
      updatedAtMs: Date.now()
    };
    localStorage.setItem(PENDING_KEY, JSON.stringify(merged));
    return merged;
  } catch (_) {
    return data;
  }
}

export function getPendingPlacement() {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export function clearPendingPlacement() {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch (_) {}
}

export async function savePlacementProfileToServer(fields = {}) {
  if (!auth.currentUser) {
    storePendingPlacement(fields);
    return { savedLocally: true };
  }
  const fn = httpsCallable(functions, "savePlacementProfile");
  const payload = {
    country: fields.country || undefined,
    nativeLanguage: fields.nativeLanguage || undefined,
    role: fields.role || undefined,
    learnerGroup: fields.learnerGroup || undefined,
    usesGoogleClassroom: typeof fields.usesGoogleClassroom === "boolean" ? fields.usesGoogleClassroom : undefined,
    marketingConsent: typeof fields.marketingConsent === "boolean" ? fields.marketingConsent : undefined,
    cefrProfile: fields.cefrProfile || undefined,
    referredBy: fields.referredBy || undefined
  };
  const res = await fn(payload);
  clearPendingPlacement();
  return res?.data || { ok: true };
}

export async function flushPendingPlacementIfSignedIn() {
  if (!auth.currentUser) return null;
  const pending = getPendingPlacement();
  if (!pending) return null;
  try {
    return await savePlacementProfileToServer(pending);
  } catch (_) {
    return null;
  }
}

export function mountProfileOnboardingModal({ onSaved } = {}) {
  const existing = document.getElementById("aiProfileOnboardingModal");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "aiProfileOnboardingModal";
  overlay.className = "fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4";
  overlay.innerHTML = `
    <div class="w-full max-w-lg rounded-3xl border border-white/15 bg-slate-900 p-6 shadow-2xl text-slate-100">
      <div class="flex items-start justify-between gap-3">
        <div>
          <div class="text-xs font-bold uppercase tracking-wider text-teal-300">Personalise Your Studio</div>
          <h3 class="text-xl font-semibold text-white mt-0.5">Learning Profile</h3>
        </div>
        <button type="button" id="poCloseBtn" class="rounded-full border border-white/15 px-3 py-1 text-xs text-slate-300 hover:bg-white/10">✕</button>
      </div>
      <form id="poForm" class="mt-4 space-y-3 text-sm">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs text-slate-300 mb-1">Role</label>
            <select id="poRole" class="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-white">
              <option value="material_creator">Material Creator / Teacher</option>
              <option value="student">Student / Learner</option>
              <option value="both">Both Creator &amp; Learner</option>
            </select>
          </div>
          <div>
            <label class="block text-xs text-slate-300 mb-1">Learner Group</label>
            <select id="poGroup" class="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-white">
              <option value="teacher" selected>Teacher</option>
              <option value="tutor">Tutor</option>
              <option value="adult">Adult Learner</option>
              <option value="young_learner">Young Learner</option>
            </select>
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs text-slate-300 mb-1">Country / Region</label>
            <input id="poCountry" type="text" maxlength="60" placeholder="e.g. UK, Thailand, Japan"
              class="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-white" />
          </div>
          <div>
            <label class="block text-xs text-slate-300 mb-1">Native Language (L1)</label>
            <input id="poL1" type="text" maxlength="40" placeholder="e.g. Thai, Spanish, Arabic"
              class="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-white" />
          </div>
        </div>
        <label class="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
          <input id="poClassroom" type="checkbox" class="h-4 w-4 rounded border-white/25 bg-slate-950" />
          <span>I use Google Classroom for classes or assignments</span>
        </label>
        <label class="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input id="poMarketing" type="checkbox" class="h-4 w-4 rounded border-white/25 bg-slate-950" />
          <span>Send optional lesson tips and new feature updates</span>
        </label>
        <div class="pt-3 flex items-center justify-end gap-2">
          <button type="button" id="poSkipBtn" class="rounded-full border border-white/15 px-4 py-2 text-xs text-slate-300 hover:bg-white/5">Maybe Later</button>
          <button type="submit" id="poSaveBtn" class="rounded-full bg-gradient-to-r from-sky-400 to-teal-400 px-5 py-2 text-xs font-bold text-slate-950">Save Profile</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  document.getElementById("poCloseBtn").onclick = close;
  document.getElementById("poSkipBtn").onclick = close;
  document.getElementById("poForm").onsubmit = async (e) => {
    e.preventDefault();
    const saveBtn = document.getElementById("poSaveBtn");
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving…";
    try {
      const pending = getPendingPlacement() || {};
      const res = await savePlacementProfileToServer({
        ...pending,
        role: document.getElementById("poRole").value,
        learnerGroup: document.getElementById("poGroup").value,
        country: document.getElementById("poCountry").value.trim(),
        nativeLanguage: document.getElementById("poL1").value.trim(),
        usesGoogleClassroom: document.getElementById("poClassroom").checked,
        marketingConsent: document.getElementById("poMarketing").checked
      });
      if (typeof onSaved === "function") onSaved(res);
      close();
    } catch (err) {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save Profile";
    }
  };
}
