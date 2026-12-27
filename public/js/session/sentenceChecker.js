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

const COMMON_ENGLISH_VERBS = new Set([
  "am", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "having", "do", "does", "did", "done", "doing",
  "can", "could", "will", "would", "shall", "should", "may", "might", "must",
  "go", "goes", "went", "gone", "going", "walk", "walks", "walked", "walking",
  "buy", "buys", "bought", "buying", "read", "reads", "reading",
  "write", "writes", "wrote", "written", "writing", "eat", "eats", "ate", "eaten", "eating",
  "drink", "drinks", "drank", "drunk", "drinking", "run", "runs", "ran", "running",
  "see", "sees", "saw", "seen", "seeing", "look", "looks", "looked", "looking",
  "watch", "watches", "watched", "watching", "listen", "listens", "listened", "listening",
  "hear", "hears", "heard", "hearing", "speak", "speaks", "spoke", "spoken", "speaking",
  "talk", "talks", "talked", "talking", "say", "says", "said", "saying",
  "tell", "tells", "told", "telling", "ask", "asks", "asked", "asking",
  "answer", "answers", "answered", "take", "takes", "took", "taken", "taking",
  "make", "makes", "made", "making", "come", "comes", "came", "coming",
  "give", "gives", "gave", "given", "giving", "get", "gets", "got", "gotten", "getting",
  "find", "finds", "found", "finding", "think", "thinks", "thought", "thinking",
  "know", "knows", "knew", "known", "knowing", "feel", "feels", "felt", "feeling",
  "want", "wants", "wanted", "need", "needs", "needed", "like", "likes", "liked",
  "love", "loves", "loved", "hate", "hates", "hated", "enjoy", "enjoys", "enjoyed",
  "prefer", "prefers", "preferred", "work", "works", "worked", "working",
  "study", "studies", "studied", "studying", "learn", "learns", "learned", "learnt", "learning",
  "teach", "teaches", "taught", "teaching", "play", "plays", "played", "playing",
  "live", "lives", "lived", "living", "stay", "stays", "stayed", "staying",
  "sleep", "sleeps", "slept", "sleeping", "wake", "wakes", "woke", "woken", "waking",
  "sit", "sits", "sat", "sitting", "stand", "stands", "stood", "standing",
  "leave", "leaves", "left", "leaving", "arrive", "arrives", "arrived", "arriving",
  "visit", "visits", "visited", "visiting", "meet", "meets", "met", "meeting",
  "help", "helps", "helped", "helping", "use", "uses", "used", "using",
  "try", "tries", "tried", "trying", "start", "starts", "started", "starting",
  "begin", "begins", "began", "begun", "beginning", "finish", "finishes", "finished",
  "stop", "stops", "stopped", "open", "opens", "opened", "close", "closes", "closed",
  "pay", "pays", "paid", "paying", "sell", "sells", "sold", "selling",
  "spend", "spends", "spent", "spending", "keep", "keeps", "kept", "keeping",
  "bring", "brings", "brought", "bringing", "carry", "carries", "carried",
  "send", "sends", "sent", "sending", "receive", "receives", "received",
  "build", "builds", "built", "building", "create", "creates", "created",
  "cook", "cooks", "cooked", "cooking", "clean", "cleans", "cleaned", "cleaning",
  "wash", "washes", "washed", "wear", "wears", "wore", "worn", "wearing",
  "drive", "drives", "drove", "driven", "driving", "ride", "rides", "rode", "ridden", "riding",
  "fly", "flies", "flew", "flown", "flying", "swim", "swims", "swam", "swum", "swimming",
  "sing", "sings", "sang", "sung", "singing", "dance", "dances", "danced", "dancing",
  "draw", "draws", "drew", "drawn", "wait", "waits", "waiting", "waited",
  "call", "calls", "called", "check", "checks", "checked", "choose", "chooses", "chose", "chosen",
  "win", "wins", "won", "lose", "loses", "lost", "grow", "grows", "grew", "grown",
  "break", "breaks", "broke", "broken", "catch", "catches", "caught", "hold", "holds", "held",
  "turn", "turns", "turned", "move", "moves", "moved", "show", "shows", "showed", "shown",
  "remember", "remembers", "remembered", "forget", "forgets", "forgot", "forgotten",
  "understand", "understands", "understood", "believe", "believes", "believed",
  "hope", "hopes", "hoped", "wish", "wishes", "wished", "plan", "plans", "planned",
  "decide", "decides", "decided", "agree", "agrees", "agreed", "enjoy", "smile", "smiles", "smiled",
  "laugh", "laughs", "laughed", "cry", "cries", "cried", "rain", "rains", "rained", "snow", "snows", "snowed"
]);

const VALID_CLUSTER_EXCEPTIONS = /(?:strength|lengths|rhythm|twelfth|eighth|warmth|sch|tch|dge|ght|nch|lch|rch|mpts|ndth)/i;

const COMMON_TYPOS = {
  arr: "are",
  teh: "the",
  hte: "the",
  taht: "that",
  waht: "what",
  hwat: "what",
  becuase: "because",
  becouse: "because",
  freind: "friend",
  freinds: "friends",
  peopel: "people",
  studnet: "student",
  studnets: "students",
  definately: "definitely",
  recieve: "receive",
  seperate: "separate",
  untill: "until",
  tommorow: "tomorrow",
  diffrent: "different",
  beautifull: "beautiful",
  thier: "their",
  woudl: "would",
  shoudl: "should",
  coudl: "could",
  liek: "like",
  jsut: "just",
  knwo: "know",
  writting: "writing",
  comming: "coming",
  runing: "running",
  stoped: "stopped",
  helpeds: "helped",
  gooder: "better",
  badder: "worse"
};

const CATENATIVE_BARE_VERB_RX = /\b(like|likes|liked|love|loves|loved|hate|hates|hated|want|wants|wanted|need|needs|needed|try|tries|tried|plan|plans|planned|hope|hopes|hoped|decide|decides|decided|prefer|prefers|preferred|learn|learns|learned|learnt|promise|promises|promised|refuse|refuses|refused|agree|agrees|agreed|offer|offers|offered|begin|begins|began|start|starts|started|continue|continues|continued)\s+(go|eat|drink|speak|listen|write|read|buy|sell|make|take|give|get|come|see|hear|know|think|feel|find|tell|ask|say|leave|arrive|live|stay|sit|stand|wake|wear|carry|send|build|create|cook|clean|wash|drive|swim|sing|draw|wait|choose|win|lose|grow|break|catch|hold|move|remember|forget|understand|believe|decide|agree|learn|teach|travel|visit|meet|begin|finish|become|happen|follow|open|close|bring|keep|spend|pay|explain|describe|discuss|enjoy|prefer|improve|talk)\b(?!\s+(?:show|radio)\b)/i;

const CATENATIVE_AMBIG_VERB_RX = /\b(like|likes|liked|love|loves|loved|hate|hates|hated|want|wants|wanted|need|needs|needed|try|tries|tried|prefer|prefers|preferred)\s+(work|help|play|walk|run|watch|look|call|sleep|dance|smile|laugh|cry|study)\s+(to|with|about|at|in|on|for|out|up|down|away|home|here|there|hard|fast|well|now|today|every|me|you|him|her|us|them|it|my|your|his|her|our|their|the|a|an)\b/i;

const GERUND_ONLY_TO_RX = /\b(enjoy|enjoys|enjoyed|finish|finishes|finished|avoid|avoids|avoided|suggest|suggests|suggested|mind|minds|minded|practice|practise|practiced|practised|keep|keeps|kept|miss|misses|missed|imagine|imagines|imagined)\s+to\s+([a-z]{2,})\b/i;

const MISSING_ARTICLE_RX = /\b(am|is|are|was|were|be|become|became|have|has|had|see|saw|buy|bought|want|wants|wanted|need|needs|needed|meet|met|find|found|get|got|make|made|write|wrote|read)\s+(?:(very|really|so|quite|pretty|super|truly|extremely)\s+)?(?:(good|bad|great|nice|kind|happy|sad|big|small|large|little|tall|short|long|new|old|young|smart|clever|funny|friendly|helpful|quiet|loud|fast|slow|hot|cold|warm|cool|clean|dirty|rich|poor|busy|free|easy|hard|simple|strong|weak|brave|honest|polite|rude|lovely|wonderful|amazing|awesome|terrible|horrible|beautiful|pretty|handsome|interesting|boring|important|special|real|true|famous|popular|favorite|favourite|different|similar|perfect|bright|dark|red|blue|green|yellow|white|black|brown|pink|purple|sweet|fresh|healthy|heavy|light|expensive|cheap|safe|dangerous|modern|ancient|local|global|angry|tired|excited)\s+)?(person|student|teacher|doctor|nurse|friend|boy|girl|man|woman|child|baby|parent|brother|sister|father|mother|husband|wife|neighbour|neighbor|driver|writer|artist|singer|player|worker|manager|leader|king|queen|hero|guest|customer|visitor|book|car|bus|train|plane|bike|bicycle|boat|ship|house|flat|apartment|building|office|shop|store|market|park|garden|beach|forest|river|lake|mountain|island|city|village|country|planet|world|dog|cat|bird|horse|cow|lion|tiger|bear|rabbit|elephant|monkey|apple|banana|sandwich|burger|cup|bottle|plate|bowl|spoon|fork|knife|table|chair|desk|sofa|door|window|wall|floor|lamp|clock|phone|computer|laptop|camera|watch|bag|box|key|pen|pencil|notebook|letter|word|sentence|story|poem|song|film|movie|show|game|sport|team|club|party|meeting|lesson|course|test|exam|question|answer|problem|solution|idea|plan|dream|goal|wish|mistake|reason|example|rule|fact|secret|gift|present|prize|ticket|map|photo|picture|painting|flower|tree|star|cloud|job|career|trip|journey|holiday|vacation|day|week|month|year|hour|minute|moment|place|seat|corner|street|road|bridge|station|airport|hotel|restaurant|cafe|library|museum|theatre|theater|cinema|shirt|coat|jacket|dress|hat|shoe|ring)(?=$|[.!?,;:]|\s+(?:in|on|at|for|to|with|from|of|about|who|that|which|because|and|but|or|so|today|now|here|there|too|as|than|when|where|if|since|while|yesterday|tomorrow)\b)/i;

const MISSING_BE_ADJ_RX = /(?:^|[,;]\s*|\b(?:and|but|because|so|that|when|if)\s+)(I|you|we|they|he|she|it)\s+(?:(very|really|so|quite|too|always|never)\s+)?(happy|sad|tired|hungry|thirsty|angry|busy|ready|sorry|late|early|sick|ill|bored|excited|scared|afraid|worried|nervous|proud|glad|sure|kind|nice|polite|friendly|tall|short|young|old|rich|poor|smart|clever|funny|beautiful|pretty|handsome|cold|warm|hot|great|good|bad|wrong|right|fine|okay|ok|alone|awake|asleep|alive|famous|popular|important|careful|helpful|honest|brave|strong|weak)(?=$|[.!?,;:]|\s+(?:today|now|here|there|too|at|in|on|with|about|because|and|but|so|to|for)\b)/i;

const HAVE_PAST_SIMPLE_RX = /\b(have|has|had|'ve|'s)\s+(went|ate|saw|came|wrote|ran|did|took|gave|spoke|broke|chose|drove|flew|grew|knew|sang|swam|wore|woke|forgot|forgave|fell|stole|threw)\b/i;

const UNCOUNTABLE_PLURAL_RX = /\b(informations|advices|furnitures|equipments|homeworks|luggages|baggages|knowledges|peoples|childrens|mans|womans|foots|tooths|sheeps|mouses)\b/i;

function pickArticle(nextWord) {
  const w = String(nextWord || "").trim();
  if (/^[aeiou]/i.test(w) && !A_VOWEL_EXCEPTIONS.test(w)) return "an";
  if (AN_CONSONANT_EXCEPTIONS.test(w)) return "an";
  return "a";
}

function looksLikeGibberishToken(tok) {
  const clean = String(tok || "").replace(/[^a-z]/gi, "").toLowerCase();
  if (clean.length < 3) return false;
  if (!/[aeiouy]/.test(clean) && !/^(mr|mrs|ms|dr|st|tv|uk|us|pm|am|ok|cd|dj|id|hr|km|cm|kg|lb|th|rd|nd|gps|sms|pdf|gym|cry|fly|try|sky|dry|shy|fry|why|my|by)$/.test(clean)) {
    return true;
  }
  if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(clean) && !VALID_CLUSTER_EXCEPTIONS.test(clean)) {
    return true;
  }
  return false;
}

function hasLikelyEnglishVerb(raw, targetWord) {
  if (/\b[a-z]+(?:'m|'s|'re|'ve|'ll|'d|n't)\b/i.test(raw)) return true;
  const tokens = raw.toLowerCase().replace(/[^a-z\s'-]/g, " ").split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    if (COMMON_ENGLISH_VERBS.has(tok)) return true;
    if (tok.length >= 5 && /(?:ed|ing|ize|ise|ify|ate)$/.test(tok)) return true;
  }
  // If the target word itself appears in the sentence and is a known/likely verb stem (e.g. a lesson verb not in the static set)
  const wLow = String(targetWord || "").trim().toLowerCase();
  if (wLow && COMMON_ENGLISH_VERBS.has(wLow)) return true;
  return false;
}

function escRx(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function levenshtein(a, b) {
  const s = String(a || ""), t = String(b || "");
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  const dp = Array.from({ length: s.length + 1 }, (_, i) => i);
  for (let j = 1; j <= t.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= s.length; i++) {
      const tmp = dp[i];
      dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + (s[i - 1] === t[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[s.length];
}

function findNearTargetWordTypo(sentence, targetWord) {
  const w = String(targetWord || "").trim().toLowerCase();
  if (!w || w.includes(" ") || w.length < 4) return null;
  const maxDist = w.length >= 6 ? 2 : 1;
  const tokens = String(sentence || "").match(/[A-Za-z]+/g) || [];
  for (const rawTok of tokens) {
    const low = rawTok.toLowerCase();
    if (low === w) return null;
    if (Math.abs(low.length - w.length) <= maxDist && levenshtein(low, w) <= maxDist) {
      return rawTok;
    }
  }
  return null;
}

export function sentenceContainsTargetWord(sentence, targetWord) {
  const s = String(sentence || "").trim();
  const w = String(targetWord || "").trim().toLowerCase();
  if (!s || !w) return false;

  // Multi-word phrase, short <=2-letter word, or closed-class pronoun/function word: exact match only
  // (prevents "us" matching "uses", "her" matching "here", "me" matching "meet", etc.)
  const EXACT_ONLY_WORDS = new Set([
    "a", "an", "the", "i", "me", "my", "mine", "you", "your", "yours",
    "he", "him", "his", "she", "her", "hers", "it", "its",
    "we", "us", "our", "ours", "they", "them", "their", "theirs",
    "this", "that", "these", "those", "here", "there", "who", "whom", "whose"
  ]);
  if (w.includes(" ") || w.length <= 2 || EXACT_ONLY_WORDS.has(w)) {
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
  let typoMatch = null;
  if (!hasKeyword) {
    typoMatch = findNearTargetWordTypo(raw, w);
    if (typoMatch) {
      issues.push(`Spelling check: you wrote "${typoMatch}" — spell the target word "${w}".`);
    } else {
      issues.push(`Missing keyword "${w}" — include "${w}" in this sentence.`);
    }
  }

  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length < 2) {
    issues.push("Write a complete sentence (at least 2 words).");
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

  // Gibberish / keyboard-mash & common typo detection ($0.00)
  const badTok = words.find((tok) => looksLikeGibberishToken(tok));
  if (badTok) {
    issues.push(`Check spelling of "${badTok.replace(/[^a-zA-Z'-]/g, "")}" — it doesn't look like an English word.`);
  }
  for (const rawTok of words) {
    const cleanTok = rawTok.replace(/[^a-zA-Z]/g, "").toLowerCase();
    if (cleanTok && Object.prototype.hasOwnProperty.call(COMMON_TYPOS, cleanTok)) {
      issues.push(`Spelling check: use "${COMMON_TYPOS[cleanTok]}" instead of "${rawTok.replace(/[^a-zA-Z'-]/g, "")}".`);
      break;
    }
  }

  // Punctuation spacing check
  if (/[,;:][A-Za-z]/.test(raw)) {
    issues.push("Add a space after commas or semicolons.");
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
  // Singular noun-phrase + bare present verb (e.g. "my friend like" -> "my friend likes")
  const singNounBase = raw.match(/\b((?:my|your|his|her|our|their|the|a|an)\s+(?:friend|brother|sister|mother|father|parent|teacher|student|dog|cat|son|daughter|boss|doctor|man|woman|boy|girl|child|person|car|house|book|class|team|family|partner|colleague))\s+(like|love|hate|want|need|have|do|don't|go|work|play|live|eat|drink|read|write|speak|make|take|know|think|see|help|run|walk|look|come|give|say|tell|use|try|start|stop|open|close|watch|study|teach)\b/i);
  if (singNounBase) {
    const before = raw.slice(0, singNounBase.index);
    if (!AUX_BEFORE_SUBJECT.test(before) && !/^(does|did|can|could|will|would|should|may|might|must|let|make|help|watch|see|hear)\s+/i.test(before.trim())) {
      const verb = singNounBase[2].toLowerCase();
      const fix = verb === "have" ? "has" : verb === "do" ? "does" : verb === "don't" ? "doesn't" : verb === "go" ? "goes" : verb === "study" ? "studies" : verb === "try" ? "tries" : `${verb}s`;
      issues.push(`Check verb agreement: after "${singNounBase[1]}", use "${fix}" instead of "${singNounBase[2]}".`);
    }
  }

  // ESL syntax & tense-auxiliary checks ($0.00)
  const beBase = raw.match(/\b(am|is|are|was|were)\s+(go|walk|buy|eat|drink|play|work|study|sleep|run|write|speak|live|come|make|take|see|watch|listen)\b/i);
  if (beBase) {
    issues.push(`Check verb form after "${beBase[1]}" — use "${beBase[1]} ${beBase[2]}ing" or remove "${beBase[1]}".`);
  }
  const auxInflected = raw.match(/\b(did|didn't|does|doesn't|don't|can|cannot|can't|will|won't|would|should|could|must)(?:\s+not)?\s+(went|bought|ate|drank|wrote|saw|came|took|made|gave|ran|slept|spoke|walked|played|worked|studied|walks|buys|reads|goes|eats|plays|works|likes|wants|has)\b/i);
  if (auxInflected) {
    issues.push(`Use the base verb after "${auxInflected[1]}" (instead of "${auxInflected[2]}").`);
  }
  const toIng = raw.match(/\b(want|wants|wanted|need|needs|needed|like|likes|try|tries|tried|plan|plans|hope|hopes|going|decide|decided)\s+to\s+([a-z]{3,}ing)\b/i);
  if (toIng) {
    issues.push(`Use "to" + base verb after "${toIng[1]}" (instead of "to ${toIng[2]}").`);
  }
  const dblComp = raw.match(/\b(more\s+(?:better|worse|bigger|smaller|faster|slower|easier|harder|cheaper|older|younger|nicer|happier)|most\s+(?:best|worst|biggest|smallest|fastest|easiest))\b/i);
  if (dblComp) {
    issues.push(`Avoid double comparative "${dblComp[1]}".`);
  }

  // Verb complement checks: "I like talk to you." -> "like to talk" / "like talking"
  const catBare = raw.match(CATENATIVE_BARE_VERB_RX) || raw.match(CATENATIVE_AMBIG_VERB_RX);
  if (catBare) {
    const v1 = catBare[1];
    const v2 = catBare[2];
    const canGerund = /^(like|love|hate|prefer|start|begin|continue|try)/i.test(v1);
    const v2Ing = v2.endsWith("e") && v2.length > 2 ? `${v2.slice(0, -1)}ing` : `${v2}ing`;
    issues.push(
      canGerund
        ? `Grammar check: use "${v1} to ${v2}" or "${v1} ${v2Ing}" instead of "${v1} ${v2}".`
        : `Grammar check: use "${v1} to ${v2}" instead of "${v1} ${v2}".`
    );
  }

  // Gerund-only verbs: "I enjoy to swim." -> "enjoy swimming"
  const gerundOnly = raw.match(GERUND_ONLY_TO_RX);
  if (gerundOnly) {
    issues.push(`Grammar check: use the "-ing" form after "${gerundOnly[1]}" instead of "to ${gerundOnly[2]}".`);
  }

  // Missing indefinite article before singular countable noun: "You are good person." -> "a good person"
  const missArt = raw.match(MISSING_ARTICLE_RX);
  if (missArt) {
    const adv = missArt[2] || "";
    const adj = missArt[3] || "";
    const noun = missArt[4];
    const phrase = [adv, adj, noun].filter(Boolean).join(" ");
    const art = pickArticle(adv || adj || noun);
    issues.push(`Add "${art}" before "${phrase}" (e.g., "${art} ${phrase}").`);
  }

  // Missing "be" verb between subject pronoun and adjective: "You very happy." -> "You are very happy."
  const missBe = raw.match(MISSING_BE_ADJ_RX);
  if (missBe) {
    const subj = missBe[1];
    const beForm = /^i$/i.test(subj) ? "am" : /^(he|she|it)$/i.test(subj) ? "is" : "are";
    issues.push(`Add "${beForm}" after "${subj}" (e.g., "${subj} ${beForm} ${[missBe[2], missBe[3]].filter(Boolean).join(" ")}").`);
  }

  // Wrong past participle after have/has/had ("I have went" -> "have gone")
  const havePast = raw.match(HAVE_PAST_SIMPLE_RX);
  if (havePast) {
    issues.push(`Use the past participle after "${havePast[1]}" instead of "${havePast[2]}".`);
  }

  // Uncountable / irregular plural errors ("informations", "peoples", "childrens")
  const uncountPl = raw.match(UNCOUNTABLE_PLURAL_RX);
  if (uncountPl) {
    issues.push(`Check plural form "${uncountPl[1]}" (e.g. "information", "advice", "children", "people").`);
  }

  // Missing preposition / common preposition collocation errors
  const listenNoTo = raw.match(/\b(listen|listens|listened|listening)\s+(music|radio|me|you|him|her|us|them|the|my|your|his|our|their)\b/i);
  if (listenNoTo) {
    issues.push(`Use "${listenNoTo[1]} to ${listenNoTo[2]}" (don't omit "to").`);
  }
  if (/\bmarried\s+with\b/i.test(raw)) {
    issues.push('Use "married to" instead of "married with".');
  }
  if (/\bdepend(?:s|ed|ing)?\s+of\b/i.test(raw)) {
    issues.push('Use "depend on" instead of "depend of".');
  }
  if (/\bdiscuss(?:es|ed|ing)?\s+about\b/i.test(raw)) {
    issues.push('Use "discuss" directly without "about".');
  }
  const muchPlural = raw.match(/\bmuch\s+(people|friends|books|students|teachers|cars|things|questions|ideas|days|years|times|apples|dogs|cats)\b/i);
  if (muchPlural) {
    issues.push(`Use "many ${muchPlural[1]}" instead of "much ${muchPlural[1]}".`);
  }

  // Grammar check: bare target noun dropped immediately after an object pronoun ("I love you argument.")
  if (hasKeyword && w && !w.includes(" ") && !COMMON_ENGLISH_VERBS.has(w.toLowerCase())) {
    const objPronBare = raw.match(new RegExp(`\\b(me|you|him|her|us|them)\\s+(${escRx(w)})\\b`, "i"));
    if (objPronBare) {
      issues.push(`Grammar check: "${objPronBare[1]} ${objPronBare[2]}" needs a connector or article (e.g. "about an ${w}" or "had an ${w}").`);
    }
  }

  // Clause completeness: ensure a real English verb / action is present (reject verbless fragments)
  if (words.length >= 4 && !hasLikelyEnglishVerb(raw, w)) {
    issues.push("Include a clear action or verb so this forms a complete English sentence.");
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
