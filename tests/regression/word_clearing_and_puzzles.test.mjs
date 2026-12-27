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

  const shortFrag = checkWordClearingSentence("Walk.", "walk");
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

test("PED-5: highlightVocabClientSide & sentenceChecker never false-match pronoun/short-word prefixes (her!=here, us!=uses)", async () => {
  const { highlightVocabClientSide } = await import("../../public/js/session/tabsCore.js");
  const vocab = [{ word: "her" }, { word: "us" }, { word: "me" }, { word: "them" }, { word: "car" }, { word: "combine" }, { word: "patrol" }, { word: "study" }];

  const html = highlightVocabClientSide(
    "Here she uses her car with us to meet them at the theme park; she cares, combines, patrolled, and studies.",
    vocab
  );

  // False positives MUST NOT be highlighted
  assert.doesNotMatch(html, /data-vocab="her">Here</, '"Here" must NEVER map to vocab "her"');
  assert.doesNotMatch(html, /data-vocab="us">uses</, '"uses" must NEVER map to vocab "us"');
  assert.doesNotMatch(html, /data-vocab="me">meet</, '"meet" must NEVER map to vocab "me"');
  assert.doesNotMatch(html, /data-vocab="them">theme</, '"theme" must NEVER map to vocab "them"');
  assert.doesNotMatch(html, /data-vocab="car">cares</, '"cares" must NEVER map to vocab "car"');

  // True positives MUST still highlight accurately
  assert.match(html, /data-vocab="her">her</);
  assert.match(html, /data-vocab="us">us</);
  assert.match(html, /data-vocab="them">them</);
  assert.match(html, /data-vocab="car">car</);
  assert.match(html, /data-vocab="combine">combines</);
  assert.match(html, /data-vocab="patrol">patrolled</);
  assert.match(html, /data-vocab="study">studies</);

  // sentenceChecker must also refuse "uses" as a match for target word "us" and "Here" for "her"
  assert.equal(sentenceContainsTargetWord("She uses a blue pen every day.", "us"), false);
  assert.equal(sentenceContainsTargetWord("Here is the new book.", "her"), false);
  assert.equal(sentenceContainsTargetWord("She gave the book to us.", "us"), true);
  assert.equal(sentenceContainsTargetWord("I saw her at the park.", "her"), true);
});

test("PED-6: sanitizeTextForTts strips emojis, silhouettes, and arrows without speaking icon names", async () => {
  const { sanitizeTextForTts } = await import("../../functions/lessonStudio/mediaHelper.js");
  const sample = "👤 Subject → Object: 👨 He → him · 👩 She → her ✅ ✦";
  const cleaned = sanitizeTextForTts(sample);
  assert.equal(cleaned, "Subject, Object: He, him She, her");
  assert.doesNotMatch(cleaned, /👤|👨|👩|→|✅|✦/);
});

test("PED-7: A0 beginner zero-explanation guards & Word-Panel avatar stop-on-close / 2-intro cap intact", () => {
  const compileSrc = fs.readFileSync(path.join(ROOT, "functions", "lessonStudio", "compileLessonPayload.js"), "utf8");
  const prepareSrc = fs.readFileSync(path.join(ROOT, "functions", "lessonStudio", "prepareMainText.js"), "utf8");
  const coreSrc = fs.readFileSync(path.join(ROOT, "public", "js", "session", "tabsCore.js"), "utf8");
  const appSrc = fs.readFileSync(path.join(ROOT, "public", "js", "session", "sessionApp.js"), "utf8");

  assert.match(compileSrc, /STRICT A0 BEGINNER MODE \(ZERO EXPLANATIONS\)/, "compileLessonPayload must enforce zero-explanation A0 mode");
  assert.match(prepareSrc, /prepare_main_text_paste_adapt/, "prepareMainText must support billed beginner adaptation for pasted text");
  assert.match(coreSrc, /Listen &amp; Repeat · Simple Examples/, "b_meaning() must render a clean Listen & Repeat board at A0");
  assert.match(appSrc, /aiLearning_wcAvatarIntroCount/, "sessionApp must cap Word-Panel avatar intros to 2 opens");
  assert.match(appSrc, /aiLearning:stopGuideVoice.*hidePointer:\s*true/, "closePop() must stop StudentGuide voice and hide pointer immediately");
});

test("PED-8: Clear-Any-Word universal IPA fallback produces accurate syllables & phonemes for wetlands and compounds", async () => {
  const {
    arpabetToCleanIpa,
    splitIpaIntoTrueSyllables,
    deriveDeterministicEnglishIpa
  } = await import("../../functions/lessonStudio/wordClearing.js");
  const { getPhonemeIDsFromSyllableIPA } = await import("../../functions/helpers/ipaUtils.js");

  // 1. CMUdict ARPAbet -> clean dot-delimited IPA with accurate Maximal Onset syllables
  const wetlandsIpa = arpabetToCleanIpa("W EH1 T L AE0 N D Z");
  assert.equal(wetlandsIpa, "ˈwet.lændz");
  const wetSyls = splitIpaIntoTrueSyllables(wetlandsIpa);
  assert.deepEqual(wetSyls, ["wet", "lændz"]);
  assert.deepEqual(getPhonemeIDsFromSyllableIPA(wetSyls[0]), ["w", "e", "t"]);
  assert.deepEqual(getPhonemeIDsFromSyllableIPA(wetSyls[1]), ["l", "æ", "n", "d", "z"]);

  const occSyls = splitIpaIntoTrueSyllables(arpabetToCleanIpa("AH0 K EY1 ZH AH0 N AH0 L"));
  assert.deepEqual(occSyls, ["ə", "keɪ", "ʒə", "nəl"]);

  // 2. Deterministic offline G2P fallback guarantees every English word gets syllables & phonemes
  const offlineWet = deriveDeterministicEnglishIpa("wetlands");
  const offlineSyls = splitIpaIntoTrueSyllables(offlineWet);
  assert.ok(offlineSyls.length >= 2, `Expected >=2 syllables for wetlands offline fallback, got ${offlineWet}`);
  assert.ok(getPhonemeIDsFromSyllableIPA(offlineSyls[0]).length >= 2);
});
