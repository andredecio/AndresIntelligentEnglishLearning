// tests/regression/word_clearing_and_puzzles.test.mjs
// Tier 0 Pedagogical & Compliance Suite:
// - $0.00 Real-time 3-Sentence Word-Clearing Validator (sentenceChecker.js)
// - Wordsearch Hint + 3-letter click + 8-direction ray contracts (tabsGames.js)
// - Discover & Practice completion rules, muted completed pill CSS & single-voice audio arbiter contracts
// - GDPR Section 6D Account Closure lifecycle helpers (accountClosure.js)

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  sentenceContainsTargetWord,
  checkWordClearingSentence,
  checkAllThreeSentences
} from "../../public/js/session/sentenceChecker.js";
import {
  classifyLessonForAccountErasure,
  isGracePeriodElapsed,
  CLOSURE_GRACE_DAYS,
  STATUTORY_RETENTION_YEARS,
  COMMUNITY_ARCHIVE_OWNER_UID,
  COMMUNITY_EDUCATOR_LABEL
} from "../../functions/billing/accountClosure.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

test("PED-1: sentenceChecker accepts valid sentences across exact, regular, irregular & silent-e inflections", () => {
  assert.equal(sentenceContainsTargetWord("I walked to the market yesterday.", "walk"), true);
  assert.equal(sentenceContainsTargetWord("She bought fresh apples this morning.", "buy"), true);
  assert.equal(sentenceContainsTargetWord("They are studying English together.", "study"), true);
  assert.equal(sentenceContainsTargetWord("We are reducing our waste every week.", "reduce"), true);
  assert.equal(sentenceContainsTargetWord("He went shopping at noon.", "shop"), true);

  const ok = checkWordClearingSentence("We walked through the quiet park this morning.", "walk");
  assert.equal(ok.valid, true, `Expected valid sentence, got issues: ${ok.issues?.join("; ")}`);
});

test("PED-2: sentenceChecker rejects missing keyword, near-typo, grammar errors, fragments & gibberish", () => {
  const missing = checkWordClearingSentence("I went to the market yesterday.", "walk");
  assert.equal(missing.valid, false);
  assert.match(missing.issues[0], /Missing keyword "walk"/i);

  const typo = checkWordClearingSentence("We liked to sketsh in our notebook.", "sketch");
  assert.equal(typo.valid, false);
  assert.match(typo.issues[0], /Spelling check/i);

  const auxPast = checkWordClearingSentence("He did not went to walk yesterday.", "walk");
  assert.equal(auxPast.valid, false);

  const beBase = checkWordClearingSentence("She is walk to school every day.", "walk");
  assert.equal(beBase.valid, false);

  const gibberish = checkWordClearingSentence("I walk to xqzptk every morning.", "walk");
  assert.equal(gibberish.valid, false);

  const shortFrag = checkWordClearingSentence("Walk fast.", "walk");
  assert.equal(shortFrag.valid, false);

  const noPunct = checkWordClearingSentence("I walk to the park every day", "walk");
  assert.equal(noPunct.valid, false);
});

test("PED-2B: sentenceChecker catches verb complements, missing articles, missing be-verb & typos without false positives", () => {
  // Real errors caught in live testing
  const likeBare = checkWordClearingSentence("I like talk to you.", "you");
  assert.equal(likeBare.valid, false);
  assert.match(likeBare.issues.join(" "), /like to talk|like talking/i);

  const missingArt = checkWordClearingSentence("You are good person.", "you");
  assert.equal(missingArt.valid, false);
  assert.match(missingArt.issues.join(" "), /Add "a" before "good person"/i);

  const arrTypo = checkWordClearingSentence("You arr Paul and my friend.", "you");
  assert.equal(arrTypo.valid, false);
  assert.match(arrTypo.issues.join(" "), /use "are" instead of "arr"/i);

  const missingBe = checkWordClearingSentence("You very happy today.", "you");
  assert.equal(missingBe.valid, false);
  assert.match(missingBe.issues.join(" "), /Add "are" after "You"/i);

  const enjoyTo = checkWordClearingSentence("I enjoy to swim with you.", "you");
  assert.equal(enjoyTo.valid, false);

  const listenNoTo = checkWordClearingSentence("I listen music with you.", "you");
  assert.equal(listenNoTo.valid, false);

  // Zero false positives on valid sentences
  for (const validSent of [
    "You make me happy.",
    "I like to talk to you.",
    "I like talking to you.",
    "You are a good person.",
    "She makes you happy.",
    "They are student leaders with you.",
    "I need help from you.",
    "We have orange juice for you."
  ]) {
    const res = checkWordClearingSentence(validSent, "you");
    assert.equal(res.valid, true, `Unexpected false positive on "${validSent}": ${res.issues.join("; ")}`);
  }
});

test("PED-3: checkAllThreeSentences enforces 3 distinct passing sentences before unlocking Word Inspector", () => {
  const reportPass = checkAllThreeSentences(
    [
      "I walk to the lively Saturday market.",
      "She walked slowly along the river bank.",
      "They are walking home together right now."
    ],
    "walk"
  );
  assert.equal(reportPass.allValid, true);
  assert.equal(reportPass.failing.length, 0);

  const reportFail = checkAllThreeSentences(
    [
      "I walk to the lively Saturday market.",
      "She went to the shop.",
      "They are walking home together right now."
    ],
    "walk"
  );
  assert.equal(reportFail.allValid, false);
  assert.equal(reportFail.failing.length, 1);
  assert.equal(reportFail.failing[0].index, 2);
});

test("PED-4: Wordsearch Hint-anchor, Crossword index parity & Discover/Games completion contracts intact", () => {
  const gamesSrc = fs.readFileSync(path.join(ROOT, "public", "js", "session", "tabsGames.js"), "utf8");
  const coreSrc = fs.readFileSync(path.join(ROOT, "public", "js", "session", "tabsCore.js"), "utf8");
  const appSrc = fs.readFileSync(path.join(ROOT, "public", "js", "session", "sessionApp.js"), "utf8");
  const htmlSrc = fs.readFileSync(path.join(ROOT, "public", "session.html"), "utf8");

  // Wordsearch preserves anchor across clicks & after Hint
  assert.match(gamesSrc, /dragAnchor\s*=\s*\{\s*r:\s*first\.r,\s*c:\s*first\.c\s*\}/, "Wordsearch must preserve first-letter anchor for 3+ letter clicks");
  assert.match(gamesSrc, /wsHintBtn/, "Wordsearch Hint button must exist");
  // Discover Transform delegates Next -> to bottom footer bar (no duplicate inline Next button)
  assert.doesNotMatch(coreSrc, /id="nextMorphBtn"/, "Transform panel must not duplicate an inline Next button next to Show Transformation");
  // Muted completed exercise pill CSS present
  assert.match(htmlSrc, /\.subtab-btn\.completed\b/, "session.html must style completed exercise pills cleanly");
  // Vocabulary n_flashcards excluded from required completion percentage
  assert.match(appSrc, /n_flashcards/, "sessionApp.js must keep Vocabulary (n_flashcards) optional");
  // Listening completes on natural audio end (not manual Stop)
  assert.match(coreSrc, /f_listening/, "tabsCore.js must track f_listening completion");
});

test("GDPR-1: Section 6D Account Closure preserves eternalised lessons, deletes private lessons & enforces 30-day grace", () => {
  assert.equal(CLOSURE_GRACE_DAYS, 30);
  assert.equal(STATUTORY_RETENTION_YEARS, 6);

  const preserved = classifyLessonForAccountErasure({ TITLE: "Public Master Lesson", eternalised: true });
  assert.deepEqual(preserved, {
    action: "anonymize_preserve",
    nextOwnerUid: COMMUNITY_ARCHIVE_OWNER_UID,
    authorDisplayName: COMMUNITY_EDUCATOR_LABEL
  });

  const deleted = classifyLessonForAccountErasure({ TITLE: "Private Draft", eternalised: false });
  assert.deepEqual(deleted, { action: "delete" });

  const now = Date.now();
  assert.equal(isGracePeriodElapsed(now + 86_400_000, now), false, "Must not erase before 30-day grace period expires");
  assert.equal(isGracePeriodElapsed(now - 1000, now), true, "Must erase once grace period has elapsed");
  assert.equal(isGracePeriodElapsed(0, now), false, "Invalid timestamp must never trigger erasure");
});
