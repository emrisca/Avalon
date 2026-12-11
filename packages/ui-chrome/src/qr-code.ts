/**
 * Clean-room ISO/IEC 18004 QR Code encoder (Byte mode, Error Correction Level L, Versions 1–6).
 * Supports payloads up to 134 UTF-8 bytes (LAN URLs + session tokens are ~40–60 bytes).
 * Zero external dependencies.
 */

// Version 1..6 ECC-L tables: [totalCodewords, dataCodewords, ecCodewordsPerBlock, numBlocks, alignmentCenter]
const VERSION_TABLE: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0, 0, 0, 0, 0], // dummy index 0
  [26, 19, 7, 1, 0], // V1 (21x21): up to 17 bytes
  [44, 34, 10, 1, 18], // V2 (25x25): up to 32 bytes
  [70, 55, 15, 1, 22], // V3 (29x29): up to 53 bytes
  [100, 80, 20, 1, 26], // V4 (33x33): up to 78 bytes
  [134, 108, 26, 1, 30], // V5 (37x37): up to 106 bytes
  [172, 136, 18, 2, 34], // V6 (41x41): up to 134 bytes (2 blocks of 68 data + 18 EC)
];

// GF(256) log/exp tables with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

// Precomputed 15-bit format strings for ECC-L (01) and masks 0..7 (with XOR mask 0x5412)
const FORMAT_BITS_L: readonly number[] = [
  0x77c4, // mask 0
  0x72f3, // mask 1
  0x7daa, // mask 2
  0x789d, // mask 3
  0x662f, // mask 4
  0x6318, // mask 5
  0x6c41, // mask 6
  0x6976, // mask 7
];

function maskFn(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

export interface QrMatrix {
  size: number;
  modules: Uint8Array; // 1 = dark, 0 = light, row-major
}

export function encodeQrMatrix(text: string): QrMatrix {
  const utf8 = new TextEncoder().encode(text);
  let version = 1;
  while (version <= 6 && utf8.length + 2 > VERSION_TABLE[version][1]) {
    version++;
  }
  if (version > 6) {
    throw new Error("QR payload exceeds supported Version 6 length (134 bytes)");
  }

  const [, dataCw, ecPerBlock, numBlocks, alignCenter] = VERSION_TABLE[version];
  const size = 17 + version * 4;

  // 1. Build bit stream: Byte mode (0100), 8-bit length, payload, terminator, pad bytes
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(utf8.length, 8);
  for (let i = 0; i < utf8.length; i++) pushBits(utf8[i], 8);
  const maxBits = dataCw * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(dataCw);
  for (let i = 0; i < bits.length / 8; i++) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | bits[i * 8 + k];
    dataBytes[i] = b;
  }
  const padSeq = [0xec, 0x11];
  let padIdx = 0;
  for (let i = bits.length / 8; i < dataCw; i++) {
    dataBytes[i] = padSeq[padIdx++ & 1];
  }

  // 2. Split into blocks, compute Reed-Solomon EC, and interleave
  const blockDataLen = Math.floor(dataCw / numBlocks);
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < numBlocks; b++) {
    const slice = dataBytes.slice(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, ecPerBlock));
  }
  const finalBytes: number[] = [];
  for (let i = 0; i < blockDataLen; i++) {
    for (let b = 0; b < numBlocks; b++) finalBytes.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < numBlocks; b++) finalBytes.push(ecBlocks[b][i]);
  }

  // 3. Place function patterns into base matrix
  const base = new Uint8Array(size * size);
  const isFunc = new Uint8Array(size * size);
  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    base[r * size + c] = dark ? 1 : 0;
    isFunc[r * size + c] = 1;
  };

  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        const inFinder = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        setFunc(r, c, inFinder && (inBorder || inCore));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment pattern (Versions 2..6 have single center at (alignCenter, alignCenter))
  if (alignCenter > 0) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const d = Math.max(Math.abs(dr), Math.abs(dc));
        setFunc(alignCenter + dr, alignCenter + dc, d === 2 || d === 0);
      }
    }
  }

  // Reserve format info strips + dark module
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true); // Dark module

  // 4. Place data bits in upward/downward 2-column zig-zag
  let bitIdx = 0;
  const totalBits = finalBytes.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r * size + c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((finalBytes[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        base[r * size + c] = dark ? 1 : 0;
      }
    }
    upward = !upward;
  }

  // 5. Evaluate masks 0..7 and select lowest penalty
  const applyFormat = (mat: Uint8Array, mask: number) => {
    const fmt = FORMAT_BITS_L[mask];
    for (let i = 0; i <= 5; i++) mat[8 * size + i] = (fmt >>> (14 - i)) & 1;
    mat[8 * size + 7] = (fmt >>> 8) & 1;
    mat[8 * size + 8] = (fmt >>> 7) & 1;
    mat[7 * size + 8] = (fmt >>> 6) & 1;
    for (let i = 9; i < 15; i++) mat[(14 - i) * size + 8] = (fmt >>> (14 - i)) & 1;

    for (let i = 0; i < 8; i++) mat[8 * size + (size - 1 - i)] = (fmt >>> i) & 1;
    for (let i = 0; i < 7; i++) mat[(size - 1 - i) * size + 8] = (fmt >>> (14 - i)) & 1;
  };

  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = base;

  for (let m = 0; m < 8; m++) {
    const cand = new Uint8Array(base);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r * size + c] && maskFn(m, r, c)) {
          cand[r * size + c] ^= 1;
        }
      }
    }
    applyFormat(cand, m);

    // Simplified balance + run-length penalty
    let darkCount = 0;
    let penalty = 0;
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 0; c < size; c++) {
        const v = cand[r * size + c];
        darkCount += v;
        if (c > 0) {
          if (v === cand[r * size + c - 1]) run++;
          else {
            if (run >= 5) penalty += 3 + (run - 5);
            run = 1;
          }
        }
      }
      if (run >= 5) penalty += 3 + (run - 5);
    }
    const pct = Math.abs((darkCount * 100) / (size * size) - 50);
    penalty += Math.floor(pct / 5) * 10;

    if (penalty < bestScore) {
      bestScore = penalty;
      bestMask = m;
      bestModules = cand;
    }
  }
  void bestMask;

  return { size, modules: bestModules };
}

export function qrMatrixToSvgPath(matrix: QrMatrix): string {
  const { size, modules } = matrix;
  const parts: string[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r * size + c]) {
        parts.push(`M${c},${r}h1v1h-1z`);
      }
    }
  }
  return parts.join("");
}
