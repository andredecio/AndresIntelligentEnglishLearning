// public/js/session/sentenceChecker.js
// Pure $0.00 real-time keyword + English grammar validator for the 3-Sentence Word-Clearing Mastery Box.

const IRREGULAR_FORMS = {
  be: ["am", "is", "are", "was", "were", "been", "being"],
  have: ["has", "had", "having"],
  do: ["does", "did", "done", "doing"],
  go: ["goes", "went", "gone", "going"],
  buy: ["buys", "buying", "bought"],
  read: ["reads", "reading"],
  write: ["writes", "wrote", "written", "writing"],
  eat: ["eats", "ate", "eaten", "eating"],
  drink: ["drinks", "drank", "drunk", "drinking"],
  run: ["runs", "ran", "running"],
  see: ["sees", "saw", "seen", "seeing"],
  take: ["takes", "took", "taken", "taking"],
  make: ["makes", "made", "making"],
  come: ["comes", "came", "coming"],
  give: ["gives", "gave", "given", "giving"],
  think: ["thinks", "thought", "thinking"],
  know: ["knows", "knew", "known", "knowing"],
  get: ["gets", "got", "gotten", "getting"],
  find: ["finds", "found", "finding"],
  tell: ["tells", "told", "telling"],
  feel: ["feels", "felt", "feeling"],
  leave: ["leaves", "left", "leaving"],
  bring: ["brings", "brought", "bringing"],
  keep: ["keeps", "kept", "keeping"],
  begin: ["begins", "began", "begun", "beginning"],
  speak: ["speaks", "spoke", "spoken", "speaking"],
  teach: ["teaches", "taught", "teaching"],
  catch: ["catches", "caught", "catching"],
  sleep: ["sleeps", "slept", "sleeping"],
  wear: ["wears", "wore", "worn", "wearing"],
  win: ["wins", "won", "winning"],
  sit: ["sits", "sat", "sitting"],
  stand: ["stands", "stood", "standing"],
  hear: ["hears", "heard", "hearing"],
  pay: ["pays", "paid", "paying"],
  say: ["says", "said", "saying"],
  meet: ["meets", "met", "meeting"],
  spend: ["spends", "spent", "spending"],
  build: ["builds", "built", "building"],
  send: ["sends", "sent", "sending"],
  break: ["breaks", "broke", "broken", "breaking"],
  choose: ["chooses", "chose", "chosen", "choosing"],
  drive: ["drives", "drove", "driven", "driving"],
  fly: ["flies", "flew", "flown", "flying"],
  grow: ["grows", "grew", "grown", "growing"],
  swim: ["swims", "swam", "swum", "swimming"],
  sing: ["sings", "sang", "sung", "singing"],
  child: ["children"],
  person: ["people"],
  man: ["men"],
  woman: ["women"],
  foot: ["feet"],
  tooth: ["teeth"]
};

const A_VOWEL_EXCEPTIONS = /^(uni[a-z]*|user|use[a-z]*|euro[a-z]*|one|once|utensil|ukulele|ubiquit[a-z]*)$/i;
const AN_CONSONANT_EXCEPTIONS = /^(hour[a-z]*|honest[a-z]*|honou?r[a-z]*|heir[a-z]*|herb[a-z]*)$/i;
const AUX_BEFORE_SUBJECT = /\b(?:can|could|will|would|shall|should|may|might|must|does|doesn't|did|didn't|to)\s+$/i;

function escRx(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function sentenceContainsTargetWord(sentence, targetWord) {
  const s = String(sentence || "").trim();
  const w = String(targetWord || "").trim().toLowerCase();
  if (!s || !w) return false;

  // Multi-word phrase check
  if (w.includes(" ")) {
    return new RegExp(`\\b${escRx(w)}\\b`, "i").test(s);
  }

  // Exact word or regular inflection (walk -> walks/walked/walking)
  if (new RegExp(`\\b${escRx(w)}(?:s|es|ed|d|ing|er|est|ly)?\\b`, "i").test(s)) return true;

  // Irregular verb/noun forms (buy -> bought, child -> children)
  const irreg = IRREGULAR_FORMS[w];
  if (irreg && irreg.some((form) => new RegExp(`\\b${escRx(form)}\\b`, "i").test(s))) return true;

  // Silent-e drop stem (reduce -> reducing/reduced, make -> making)
  if (w.length >= 4 && w.endsWith("e")) {
    const stem = w.slice(0, -1);
    if (new RegExp(`\\b${escRx(stem)}(?:ing|ed|er|est)\\b`, "i").test(s)) return true;
  }

  // Consonant + y -> ies/ied (study -> studies/studied)
  if (w.length >= 4 && w.endsWith("y")) {
    const stem = w.slice(0, -1);
    if (new RegExp(`\\b${escRx(stem)}(?:ies|ied|ier|iest)\\b`, "i").test(s)) return true;
  }

  // Short CVC doubled consonant (shop -> shopped/shopping, run -> running)
  if (/^[a-z]*[bcdfghjklmnpqrstvwxyz][aeiou][bcdfgklmnprstz]$/.test(w)) {
    const doubled = w + w[w.length - 1];
    if (new RegExp(`\\b${escRx(doubled)}(?:ed|ing|er|est)\\b`, "i").test(s)) return true;
  }

  return false;
}

export function checkWordClearingSentence(sentence, targetWord) {
  const raw = String(sentence || "").trim();
  const w = String(targetWord || "").trim();
  const issues = [];

  if (!raw) {
    return { valid: false, empty: true, missingKeyword: true, issues: [`Write a sentence using "${w}".`] };
  }

  const hasKeyword = sentenceContainsTargetWord(raw, w);
  if (!hasKeyword) {
    issues.push(`Missing keyword "${w}" — include "${w}" in this sentence.`);
  }

  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length < 4) {
    issues.push("Write a complete sentence (at least 4 words).");
  }

  if (!/^[A-Z"“‘'(]/.test(raw) || (/^["“‘'(]/.test(raw) && !/^["“‘'(][A-Z]/.test(raw))) {
    issues.push("Start with a capital letter.");
  }

  if (!/[.!?]["”’')]*$/.test(raw)) {
    issues.push("End with a full stop (.), question mark (?), or exclamation mark (!).");
  }

  if (/\bi\b/.test(raw)) {
    issues.push('Capitalize the pronoun "I".');
  }

  const dupWord = raw.match(/\b([a-z]{2,})\s+\1\b/i);
  if (dupWord) {
    issues.push(`Remove repeated word "${dupWord[1]} ${dupWord[1]}".`);
  }

  if (/(.)\1{3,}/.test(raw)) {
    issues.push("Check spelling — repeated letters look like a typo.");
  }

  // Article check: "a" + vowel sound vs "an" + consonant sound
  const aVowel = raw.match(/\ba\s+([aeiou][a-z]{1,})\b/i);
  if (aVowel && !A_VOWEL_EXCEPTIONS.test(aVowel[1])) {
    issues.push(`Use "an ${aVowel[1]}" instead of "a ${aVowel[1]}".`);
  }
  const anCons = raw.match(/\ban\s+([bcdfgjklmnpqrstvwxyz][a-z]{1,})\b/i);
  if (anCons && !AN_CONSONANT_EXCEPTIONS.test(anCons[1])) {
    issues.push(`Use "a ${anCons[1]}" instead of "an ${anCons[1]}".`);
  }

  // Core ESL subject-verb agreement checks
  if (/\bI\s+(is|are|has|does)\b/.test(raw)) {
    issues.push('Check subject-verb agreement: use "I am / I have / I do".');
  }
  if (/\b(?:you|we|they)\s+(is|am|was|has|does)\b/i.test(raw)) {
    issues.push('Check subject-verb agreement with "you / we / they" (use "are / were / have / do").');
  }
  const heSheBase = raw.match(/\b(he|she|it)\s+(am|are|have|do|don't|go|walk|read|buy|eat|drink|play|work|like|want|need|make|take|see|come|live|speak|write|sit|run|sleep)\b/i);
  if (heSheBase) {
    const before = raw.slice(0, heSheBase.index);
    if (!AUX_BEFORE_SUBJECT.test(before) && !/^(does|did|can|could|will|would|should|may|might|must)\s+/i.test(before.trim())) {
      issues.push(`Check verb agreement after "${heSheBase[1]}" (e.g. "${heSheBase[1]} ${heSheBase[2]}s" or "${heSheBase[1]} has/does").`);
    }
  }

  return {
    valid: issues.length === 0,
    empty: false,
    missingKeyword: !hasKeyword,
    issues
  };
}

export function checkAllThreeSentences(sentences, targetWord) {
  const list = [0, 1, 2].map((i) => String(sentences?.[i] || "").trim());
  const results = list.map((txt, idx) => ({
    index: idx + 1,
    text: txt,
    ...checkWordClearingSentence(txt, targetWord)
  }));

  // Detect duplicate sentences across the 3 boxes
  const seenNorm = new Map();
  for (const r of results) {
    if (!r.text) continue;
    const norm = r.text.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
    if (norm && seenNorm.has(norm)) {
      r.valid = false;
      r.issues.push(`Same as Sentence ${seenNorm.get(norm)} — write 3 different sentences.`);
    } else if (norm) {
      seenNorm.set(norm, r.index);
    }
  }

  const allValid = results.every((r) => r.valid);
  const failing = results.filter((r) => !r.valid);
  return { allValid, results, failing };
}
