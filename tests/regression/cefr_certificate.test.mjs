// tests/regression/cefr_certificate.test.mjs
// Verifies the $0.00 Official CEFR Certificate renderer, embossed AI Learning Education seal,
// ISO/IEC 18004 QR code generator parity, accent-neutral wording, and bold CEFR Library badges.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

import { encodeQrMatrix, renderQrSvg } from "../../public/js/qrSvg.js";
import {
  buildCertificateData,
  buildOfficialSealSvg,
  buildCertificateHtml,
  computeCertificateId
} from "../../public/js/cefrCertificate.js";

const require = createRequire(import.meta.url);
const QRCodeRef = require("../../functions/node_modules/qrcode");

test("CERT-1: Self-hosted QR encoder produces valid ISO/IEC 18004 matrices matching reference qrcode dimensions & finder patterns", () => {
  const urls = [
    "https://ailearningeducation.com/level-test",
    "https://ailearningeducation.com/level-test?ref=master_creator_uid_42"
  ];
  for (const url of urls) {
    const ours = encodeQrMatrix(url);
    const ref = QRCodeRef.create(url, { errorCorrectionLevel: "M" });
    assert.equal(ours.size, ref.modules.size, `QR matrix size mismatch for ${url}`);
    // Verify top-left, top-right, bottom-left 7x7 finder patterns match reference bit-for-bit
    const checkFinder = (r0, c0) => {
      for (let dr = 0; dr < 7; dr++) {
        for (let dc = 0; dc < 7; dc++) {
          assert.equal(
            ours.modules[r0 + dr][c0 + dc],
            ref.modules.get(r0 + dr, c0 + dc),
            `Finder mismatch at (${r0 + dr},${c0 + dc})`
          );
        }
      }
    };
    checkFinder(0, 0);
    checkFinder(0, ours.size - 7);
    checkFinder(ours.size - 7, 0);

    const svg = renderQrSvg(url, { sizePx: 96 });
    assert.match(svg, /^<svg\b/);
    assert.match(svg, /<path d="M/);
  }
});

test("CERT-2: Official CEFR Certificate generates deterministic ID, embossed AI Learning Education seal, and referral QR", () => {
  const issuedAt = new Date("2026-12-27T10:00:00Z");
  const d1 = buildCertificateData({
    recipientName: "Nadia Al-Mansour",
    profile: { overall: "B2", vocab: "B2", grammar: "C1", readingListening: "B2" },
    questionsAnswered: 12,
    referrerId: "teacher_abc123",
    issuedAt
  });
  const d2 = buildCertificateData({
    recipientName: "Nadia Al-Mansour",
    profile: { overall: "B2", vocab: "B2", grammar: "C1", readingListening: "B2" },
    questionsAnswered: 12,
    referrerId: "teacher_abc123",
    issuedAt
  });

  assert.equal(d1.certId, d2.certId, "Certificate ID must be deterministic");
  assert.match(d1.certId, /^ALE-CEFR-2026-B2-[A-Z0-9]{6}$/);
  assert.equal(d1.qrUrl, "https://ailearningeducation.com/level-test?ref=teacher_abc123");

  const seal = buildOfficialSealSvg(d1);
  assert.match(seal, /AI LEARNING EDUCATION/);
  assert.match(seal, /CEFR B2/);
  assert.match(seal, new RegExp(d1.sealChecksum));

  const html = buildCertificateHtml(d1);
  assert.match(html, /Certificate of English Proficiency Level/);
  assert.match(html, /Nadia Al-Mansour/);
  assert.match(html, /AI Learning Education Ltd/);
  assert.match(html, /Council of Europe CEFR descriptors/);
  assert.doesNotMatch(html, /Sample Preview/, "Real completed certificate must NOT display Sample Preview");
  assert.doesNotMatch(html, /\bBritish\b/i, "Certificate wording must stay accent-neutral globally");
});

test("CERT-3: Starter Library displays prominent CEFR level badges and accent-neutral studio English audio wording", () => {
  const libHtml = fs.readFileSync(path.resolve("public/starter-library.html"), "utf8");
  assert.match(libHtml, /CEFR \$\{esc\(lvl\)\}/);
  assert.match(libHtml, /cm\.label/);
  assert.match(libHtml, /natural studio English audio/i);
  assert.doesNotMatch(libHtml, /British <abbr/i, "Starter Library must stay accent-neutral");
});
