import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const repoRoot = process.cwd();

function getFiles() {
  try {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: repoRoot, encoding: 'utf8' });
    return out.split('\0').filter(Boolean);
  } catch {
    const results = [];
    function walk(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else results.push(path.relative(repoRoot, full).replace(/\\/g, '/'));
      }
    }
    walk(repoRoot);
    return results;
  }
}

const files = getFiles();
const errors = [];

// 1. Forbidden sensitive paths must NEVER be tracked
const FORBIDDEN_TRACKED_PATHS = [
  /(^|\/)\.env(\..+)?$/i,
  /(^|\/)\.local-secrets\//i,
  /\.key\.json$/i,
  /firebase-adminsdk-.*\.json$/i,
  /ALL THE STUDENTS MASTER\.json$/i,
  /(^|\/)data\/pii\//i
];

for (const rel of files) {
  for (const rx of FORBIDDEN_TRACKED_PATHS) {
    if (rx.test(rel)) {
      errors.push(`Forbidden sensitive file is tracked: ${rel}`);
    }
  }
}

// 2. Secret pattern scanning across tracked text files
const BINARY_EXT = /\.(png|jpe?g|webp|gif|ico|mp4|webm|mp3|wav|ogg|woff2?|ttf|eot|pdf|pptx|zip|jar)$/i;
const SELF_ALLOW = /^\.github\/(scripts\/secret-guard-and-syntax\.mjs|workflows\/secret-guard-and-syntax\.yml)$/;

const SECRET_RULES = [
  { name: 'Stripe secret/restricted key', regex: /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{10,}/g },
  { name: 'Stripe webhook secret', regex: /\bwhsec_[0-9A-Za-z]{10,}/g },
  { name: 'Resend API key', regex: /\bre_[0-9A-Za-z]{20,}\b/g },
  { name: 'Private key block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'Hardcoded CLASSROOM_TOKEN_SECRET', regex: /CLASSROOM_TOKEN_SECRET\s*[:=]\s*['"][A-Za-z0-9+/=_-]{12,}['"]/g },
  { name: 'Hardcoded GEMINI_API_KEY', regex: /GEMINI_API_KEY\s*[:=]\s*['"]?AIza[0-9A-Za-z_-]{20,}/g },
  { name: 'Google/Gemini API key (AIza...)', regex: /AIza[0-9A-Za-z_-]{25,}/g, allowPublicFirebaseClientConfig: true }
];

for (const rel of files) {
  if (BINARY_EXT.test(rel) || SELF_ALLOW.test(rel)) continue;
  const full = path.join(repoRoot, rel);
  if (!fs.existsSync(full)) continue;
  const text = fs.readFileSync(full, 'utf8');

  for (const rule of SECRET_RULES) {
    const matches = text.match(rule.regex);
    if (!matches) continue;
    if (rule.allowPublicFirebaseClientConfig) {
      const isPublicClientConfig =
        rel === 'public/firebase-services.js' ||
        rel === 'IOS/IOSApps/GoogleService-Info.plist';
      if (isPublicClientConfig) continue;
    }
    errors.push(`Secret pattern [${rule.name}] detected in ${rel}`);
  }
}

// 3. JavaScript (.js / .mjs) syntax check via `node --check` (public/, functions/, tests/, .github/)
let jsChecked = 0;
for (const rel of files) {
  if (rel.includes('node_modules/')) continue;
  if (!/\.(js|mjs)$/i.test(rel)) continue;
  const full = path.join(repoRoot, rel);
  if (!fs.existsSync(full)) continue;
  jsChecked++;
  try {
    execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
  } catch (err) {
    errors.push(`JS syntax error in ${rel}: ${err.stderr?.toString().trim() || err.message}`);
  }
}

// 4. JSON syntax check (excluding legacy NDJSON under GOOGLE SHEETS EXTRACTOR/)
let jsonChecked = 0;
for (const rel of files) {
  if (rel.includes('node_modules/') || rel.startsWith('GOOGLE SHEETS EXTRACTOR/')) continue;
  if (!/\.json$/i.test(rel)) continue;
  const full = path.join(repoRoot, rel);
  if (!fs.existsSync(full)) continue;
  jsonChecked++;
  try {
    JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (err) {
    errors.push(`JSON parse error in ${rel}: ${err.message}`);
  }
}

if (errors.length > 0) {
  console.error('❌ Secret Guard & Syntax Check FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(`✅ Secret Guard & Syntax Check PASSED (${files.length} files scanned, ${jsChecked} JS/MJS checked, ${jsonChecked} JSON checked).`);
