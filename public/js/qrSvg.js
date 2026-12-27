// public/js/qrSvg.js
// Self-hosted ISO/IEC 18004 QR Code generator (Byte mode, Versions 1-8, EC Level M).
// Zero external dependencies, $0.00 runtime cost, produces crisp scannable SVGs for certificates & posters.

// Version metadata for EC Level M: [totalCodewords, ecPerBlock, numBlocksGroup1, dataPerBlockG1, numBlocksG2, dataPerBlockG2, alignCoords]
const VERSION_M = {
  1: [26, 10, 1, 16, 0, 0, []],
  2: [44, 16, 1, 28, 0, 0, [6, 18]],
  3: [70, 26, 1, 44, 0, 0, [6, 22]],
  4: [100, 18, 2, 32, 0, 0, [6, 26]],
  5: [134, 24, 2, 43, 0, 0, [6, 30]],
  6: [172, 16, 4, 27, 0, 0, [6, 34]],
  7: [196, 18, 4, 31, 0, 0, [6, 22, 38]],
  8: [242, 22, 2, 38, 2, 39, [6, 24, 42]]
};

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) rem[j] = rem[j + 1];
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return Array.from(rem);
}

function pickVersion(byteLen) {
  for (let v = 1; v <= 8; v++) {
    const [, , b1, d1, b2, d2] = VERSION_M[v];
    const capacityBytes = b1 * d1 + b2 * d2;
    // Mode (4 bits) + CharCount (8 bits for V1-9) = 12 bits; plus up to 4 bits terminator
    const neededBits = 4 + 8 + byteLen * 8;
    if (neededBits <= capacityBytes * 8) return v;
  }
  return 8;
}

function buildCodewords(bytes, version) {
  const [, ecPerBlock, b1, d1, b2, d2] = VERSION_M[version];
  const totalData = b1 * d1 + b2 * d2;
  const maxBytes = Math.min(bytes.length, totalData - 2);
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(maxBytes, 8);
  for (let i = 0; i < maxBytes; i++) pushBits(bytes[i], 8);
  const totalDataBits = totalData * 8;
  const termLen = Math.min(4, totalDataBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);
  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataBytes.push(b);
  }
  const padBytes = [0xec, 0x11];
  let pi = 0;
  while (dataBytes.length < totalData) {
    dataBytes.push(padBytes[pi % 2]);
    pi += 1;
  }

  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < b1; i++) {
    const blk = dataBytes.slice(offset, offset + d1);
    offset += d1;
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeRemainder(blk, ecPerBlock));
  }
  for (let i = 0; i < b2; i++) {
    const blk = dataBytes.slice(offset, offset + d2);
    offset += d2;
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeRemainder(blk, ecPerBlock));
  }

  const interleaved = [];
  const maxDataLen = Math.max(d1, d2);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) interleaved.push(blk[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const blk of ecBlocks) {
      interleaved.push(blk[i]);
    }
  }
  return interleaved;
}

function bchFormatBits(ecLevelBits, maskPattern) {
  const data = (ecLevelBits << 3) | maskPattern;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function bchVersionBits(version) {
  let rem = version << 12;
  const poly = 0b1111100100101;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 12);
  }
  return (version << 12) | rem;
}

function createEmptyGrid(size) {
  return {
    modules: Array.from({ length: size }, () => new Uint8Array(size)),
    isFunc: Array.from({ length: size }, () => new Uint8Array(size))
  };
}

function setFunc(grid, r, c, dark) {
  const n = grid.modules.length;
  if (r < 0 || c < 0 || r >= n || c >= n) return;
  grid.modules[r][c] = dark ? 1 : 0;
  grid.isFunc[r][c] = 1;
}

function drawFinder(grid, top, left) {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr;
      const c = left + dc;
      const dark =
        dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
        (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
      setFunc(grid, r, c, dark);
    }
  }
}

function drawAlignment(grid, centerR, centerC) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setFunc(grid, centerR + dr, centerC + dc, dark);
    }
  }
}

function drawFormatInfo(grid, maskPattern) {
  const n = grid.modules.length;
  // EC Level M = 0b00
  const bits = bchFormatBits(0b00, maskPattern);
  for (let i = 0; i <= 5; i++) setFunc(grid, 8, i, (bits >>> (14 - i)) & 1);
  setFunc(grid, 8, 7, (bits >>> 8) & 1);
  setFunc(grid, 8, 8, (bits >>> 7) & 1);
  setFunc(grid, 7, 8, (bits >>> 6) & 1);
  for (let i = 9; i <= 14; i++) setFunc(grid, 14 - i, 8, (bits >>> (14 - i)) & 1);

  for (let i = 0; i <= 7; i++) setFunc(grid, n - 1 - i, 8, (bits >>> (14 - i)) & 1);
  for (let i = 8; i <= 14; i++) setFunc(grid, 8, n - 15 + i, (bits >>> (14 - i)) & 1);
}

function drawVersionInfo(grid, version) {
  if (version < 7) return;
  const n = grid.modules.length;
  const bits = bchVersionBits(version);
  for (let i = 0; i < 18; i++) {
    const dark = (bits >>> i) & 1;
    const a = n - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setFunc(grid, a, b, dark);
    setFunc(grid, b, a, dark);
  }
}

function applyMaskBit(maskPattern, r, c) {
  switch (maskPattern) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function penaltyScore(modules) {
  const n = modules.length;
  let score = 0;
  // Rule 1: adjacent runs >= 5
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (modules[r][c] === modules[r][c - 1]) run += 1;
      else { if (run >= 5) score += 3 + (run - 5); run = 1; }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (modules[r][c] === modules[r - 1][c]) run += 1;
      else { if (run >= 5) score += 3 + (run - 5); run = 1; }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) score += 3;
    }
  }
  // Rule 4: dark ratio balance
  let dark = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) dark += modules[r][c];
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function encodeQrMatrix(text) {
  const bytes = Array.from(new TextEncoder().encode(String(text || "")));
  const version = pickVersion(bytes.length);
  const size = version * 4 + 17;
  const codewords = buildCodewords(bytes, version);

  const base = createEmptyGrid(size);
  drawFinder(base, 0, 0);
  drawFinder(base, 0, size - 7);
  drawFinder(base, size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    setFunc(base, 6, i, i % 2 === 0);
    setFunc(base, i, 6, i % 2 === 0);
  }

  const align = VERSION_M[version][6];
  for (const ar of align) {
    for (const ac of align) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
      drawAlignment(base, ar, ac);
    }
  }

  // Dark module + reserve format areas
  setFunc(base, 4 * version + 9, 8, 1);
  drawFormatInfo(base, 0);
  drawVersionInfo(base, version);

  // Place data bits in standard upward/downward zigzag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (base.isFunc[r][c]) continue;
        let dark = 0;
        if (bitIdx < totalBits) {
          dark = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
        base.modules[r][c] = dark;
      }
    }
  }

  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = null;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = {
      modules: base.modules.map((row) => new Uint8Array(row)),
      isFunc: base.isFunc
    };
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!candidate.isFunc[r][c] && applyMaskBit(mask, r, c)) {
          candidate.modules[r][c] ^= 1;
        }
      }
    }
    drawFormatInfo(candidate, mask);
    const sc = penaltyScore(candidate.modules);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestModules = candidate.modules;
    }
  }

  return { size, version, mask: bestMask, modules: bestModules };
}

export function renderQrSvg(text, { sizePx = 104, darkColor = "#0f172a", lightColor = "#ffffff", quietZone = 2 } = {}) {
  const { size, modules } = encodeQrMatrix(text);
  const full = size + quietZone * 2;
  let pathData = "";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        pathData += `M${c + quietZone},${r + quietZone}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${full}" height="${full}" fill="${lightColor}"/><path d="${pathData}" fill="${darkColor}"/></svg>`;
}
