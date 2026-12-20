// keychainPreview2d.js
// Zero-dependency 2D Canvas renderer for Hebrew Name Keychains (Offset Name Tags)
// Renders raised text + exact rounded outward offset + fused washer with hole cutout,
// including the exact --min-bridge / --min-join / --min-gap letter-tightening pass
// from make_name_keychain.py so names like "ליבי" and "יניב" never show false gaps.

const EDT_INF = 1e9;

export const DEFAULT_PREVIEW_OPTIONS = {
  capHeight: 20.0,
  offset: 3.0,
  washerOd: 11.0,
  washerId: 5.1,
  anchorGap: 4.0,
  anchorMode: 'ink', // 'ink' | 'advance'
  baseHeight: 1.6,
  textHeight: 1.4,
  minBridge: 15.0, // Required bridge (mm) between neighbouring letters (matches make_name_keychain.py)
  minJoin: 6.0,    // Required bridge (mm) across space or next to punctuation
  minGap: 1.0,     // Never move raised letter ink closer than this (mm)
  fontFamily: 'KeychainFont',
  maxCssHeight: 124,
  // Customizable colors (wired to landing-page filament color pickers)
  baseColor: '#0f766e',
  textColor: '#fcfaf5',
  // Optional overrides (auto-derived from baseColor if omitted):
  // baseRimColor: '#0b615b',
  // baseSideColor: '#084440',
  // textShadowColor: 'rgba(6, 48, 44, 0.45)',
  dropShadowColor: 'rgba(15, 23, 42, 0.24)',
};

const metricsCacheByFamily = new Map();
const layoutCache = new Map();
const loadedFaces = new Map();

/**
 * Load a font URL into document.fonts under `fontFamily` and invalidate cached metrics & layouts.
 */
export async function loadKeychainFont(fontUrl, fontFamily = 'KeychainFont') {
  metricsCacheByFamily.delete(fontFamily);
  layoutCache.clear();
  if (typeof window === 'undefined' || !window.FontFace || !document.fonts) return;

  const ff = new FontFace(fontFamily, `url("${fontUrl}")`);
  const loaded = await ff.load();
  const prev = loadedFaces.get(fontFamily);
  if (prev) document.fonts.delete(prev);
  document.fonts.add(loaded);
  loadedFaces.set(fontFamily, loaded);
  metricsCacheByFamily.delete(fontFamily);
  layoutCache.clear();
}

export function clearFontMetricsCache(fontFamily) {
  if (fontFamily) metricsCacheByFamily.delete(fontFamily);
  else metricsCacheByFamily.clear();
  layoutCache.clear();
}

// ---- Color helpers (for auto-shading any user-chosen base color) ----
function parseHexRgb(hex, fallback = [15, 118, 110]) {
  if (typeof hex !== 'string') return fallback;
  const h = hex.trim().replace(/^#/, '');
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  if (h.length === 6) {
    const n = parseInt(h, 16);
    if (Number.isFinite(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return fallback;
}

function shadeRgb([r, g, b], factor) {
  return [
    Math.max(0, Math.min(255, Math.round(r * factor))),
    Math.max(0, Math.min(255, Math.round(g * factor))),
    Math.max(0, Math.min(255, Math.round(b * factor))),
  ];
}

// ---- Exact O(W*H) 2D Euclidean Distance Transform (Felzenszwalb & Huttenlocher) ----
function edt1d(f, d, v, z, n) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    while (true) {
      const r = v[k];
      s = ((f[q] + q * q) - (f[r] + r * r)) / (2 * (q - r));
      if (s <= z[k]) {
        k--;
      } else {
        break;
      }
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    d[q] = dx * dx + f[v[k]];
  }
}

function computeEdt2dRoi(alphaData, fullW, x0, y0, roiW, roiH) {
  const grid = new Float32Array(roiW * roiH);
  for (let y = 0; y < roiH; y++) {
    const srcRow = (y0 + y) * fullW + x0;
    const dstRow = y * roiW;
    for (let x = 0; x < roiW; x++) {
      grid[dstRow + x] = alphaData[(srcRow + x) * 4 + 3] >= 128 ? 0 : EDT_INF;
    }
  }
  const maxDim = Math.max(roiW, roiH);
  const f = new Float32Array(maxDim);
  const d = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);

  for (let x = 0; x < roiW; x++) {
    for (let y = 0; y < roiH; y++) f[y] = grid[y * roiW + x];
    edt1d(f, d, v, z, roiH);
    for (let y = 0; y < roiH; y++) grid[y * roiW + x] = d[y];
  }
  for (let y = 0; y < roiH; y++) {
    const rowOff = y * roiW;
    for (let x = 0; x < roiW; x++) f[x] = grid[rowOff + x];
    edt1d(f, d, v, z, roiW);
    for (let x = 0; x < roiW; x++) grid[rowOff + x] = d[x];
  }
  return grid;
}

function computeEdt2dMask(mask, w, h) {
  const grid = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    grid[i] = mask[i] ? 0 : EDT_INF;
  }
  const maxDim = Math.max(w, h);
  const f = new Float32Array(maxDim);
  const d = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);

  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, d, v, z, h);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) f[x] = grid[rowOff + x];
    edt1d(f, d, v, z, w);
    for (let x = 0; x < w; x++) grid[rowOff + x] = Math.sqrt(d[x]);
  }
  return grid;
}

// ---- Visual ordering helper (matches visual_order() in make_name_keychain.py) ----
function isHebrewLetter(c) {
  return c >= '\u05d0' && c <= '\u05ea';
}

function isLatinOrDigit(c) {
  return /[A-Za-z0-9]/.test(c);
}

function isLetterChar(c) {
  return isHebrewLetter(c) || /[A-Za-z]/.test(c);
}

/**
 * Converts logical text into visual left-to-right character array.
 * For RTL Hebrew text, reverses character order while keeping contiguous LTR runs readable.
 */
function toVisualChars(text) {
  const chars = Array.from(text);
  const hasHebrew = chars.some(isHebrewLetter);
  if (!hasHebrew) return chars;

  // Group contiguous LTR (Latin/digit) runs so mixed strings stay readable, then reverse runs
  const runs = [];
  let i = 0;
  while (i < chars.length) {
    if (isLatinOrDigit(chars[i])) {
      let j = i + 1;
      while (j < chars.length && isLatinOrDigit(chars[j])) j++;
      runs.push(chars.slice(i, j));
      i = j;
    } else {
      runs.push([chars[i]]);
      i++;
    }
  }
  runs.reverse();
  return runs.flat();
}

// ---- Font cap-height calibration (matches make_name_keychain.py) ----
function measureFontMetrics(fontFamily) {
  const cached = metricsCacheByFamily.get(fontFamily);
  if (cached) return cached;

  const probeSize = 100;
  const w = 160;
  const h = 160;
  const baseY = 120;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  function scanGlyph(ch) {
    ctx.clearRect(0, 0, w, h);
    ctx.font = `${probeSize}px "${fontFamily}", Arial, sans-serif`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#000';
    ctx.fillText(ch, w / 2, baseY);
    const data = ctx.getImageData(0, 0, w, h).data;
    let minY = h;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] >= 64) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxY < minY) return null;
    return {
      capRatio: (maxY - minY + 1) / probeSize,
      midAboveBaseRatio: (baseY - (minY + maxY) / 2) / probeSize,
    };
  }

  const metrics = scanGlyph('H') || scanGlyph('ב') || { capRatio: 0.72, midAboveBaseRatio: 0.36 };
  metricsCacheByFamily.set(fontFamily, metrics);
  return metrics;
}

/**
 * Exact 2D port of make_name_keychain.py's bridge-tightening pass (lines 270-333).
 * Computes physical mm X positions for every visual glyph so weak/disconnected pairs
 * (like י-ב in "ליבי" or "יניב") tighten cleanly to reach --min-bridge while keeping >= --min-gap.
 *
 * Results are cached by (name, fontFamily, geometry) so color changes & resizes cost 0 ms.
 */
function computeTightenedGlyphLayout(name, fontFamily, metrics, capH, offsetMm, minBridge, minJoin, minGap) {
  const cacheKey = `${name}|${fontFamily}|${capH}|${offsetMm}|${minBridge}|${minJoin}|${minGap}`;
  const cached = layoutCache.get(cacheKey);
  if (cached) return cached;

  const vis = toVisualChars(name);
  const ppm = 4.0; // 4 px/mm analysis resolution (0.25 mm steps, ~1-3 ms per new name)
  const fontSize = (capH * ppm) / metrics.capRatio;

  const probe = document.createElement('canvas');
  const pctx = probe.getContext('2d');
  pctx.font = `${fontSize}px "${fontFamily}", Arial, sans-serif`;

  const advPx = vis.map((ch) => pctx.measureText(ch).width);
  const totalAdvPx = advPx.reduce((a, b) => a + b, 0);

  const pad = Math.ceil((offsetMm + 6) * ppm);
  const W = Math.min(1800, Math.max(64, Math.ceil(totalAdvPx + pad * 2 + capH * ppm)));
  const H = Math.min(500, Math.max(64, Math.ceil(capH * 2.25 * ppm + pad * 2)));
  const baselineY = Math.round(H * 0.5 + metrics.midAboveBaseRatio * fontSize);

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  // Rasterize each non-space glyph individually at its natural LTR visual X
  const glyphs = [];
  let cursorPx = pad;
  for (let idx = 0; idx < vis.length; idx++) {
    const ch = vis[idx];
    const wAdv = advPx[idx];
    if (!/\s/.test(ch)) {
      ctx.clearRect(0, 0, W, H);
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = `${fontSize}px "${fontFamily}", Arial, sans-serif`;
      ctx.fillStyle = '#000';
      ctx.fillText(ch, cursorPx, baselineY);
      const data = ctx.getImageData(0, 0, W, H).data;
      const mask = new Uint8Array(W * H);
      let hasInk = false;
      let minX = W;
      let maxX = -1;
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          if (data[(row + x) * 4 + 3] >= 128) {
            mask[row + x] = 1;
            hasInk = true;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
      }
      if (hasInk) {
        glyphs.push({
          visIdx: idx,
          ch,
          natXMm: (cursorPx - pad) / ppm,
          advMm: wAdv / ppm,
          mask,
          minX,
          maxX,
        });
      }
    }
    cursorPx += wAdv;
  }

  const totalAdvMm = totalAdvPx / ppm;
  if (glyphs.length <= 1 || (minBridge <= 0 && minJoin <= 0)) {
    const simple = {
      glyphs: glyphs.map((g) => ({ ch: g.ch, xMm: g.natXMm })),
      totalAdvMm,
      totalShiftMm: 0,
    };
    layoutCache.set(cacheKey, simple);
    return simple;
  }

  // Precompute unshifted suffix ink masks & ink bounds
  const n = glyphs.length;
  const suffixMasks = new Array(n);
  const suffixMinX = new Int32Array(n);
  const suffixMaxX = new Int32Array(n);
  let accMask = new Uint8Array(W * H);
  let accMinX = W;
  let accMaxX = -1;
  for (let i = n - 1; i >= 0; i--) {
    const gm = glyphs[i].mask;
    const nextMask = new Uint8Array(accMask);
    for (let p = 0; p < W * H; p++) {
      if (gm[p]) nextMask[p] = 1;
    }
    if (glyphs[i].minX < accMinX) accMinX = glyphs[i].minX;
    if (glyphs[i].maxX > accMaxX) accMaxX = glyphs[i].maxX;
    suffixMasks[i] = nextMask;
    suffixMinX[i] = accMinX;
    suffixMaxX[i] = accMaxX;
    accMask = nextMask;
  }

  const offsetPx = offsetMm * ppm;
  const crossTol = 1.15;

  // Measure (inkGapMm, bridgeWidthMm) when suffix is shifted left by shiftPx
  function measurePair(distLeft, leftMaxX, rightMask, distRight, rMinX, rMaxX, totalShiftPx) {
    const xStart = Math.max(0, rMinX - totalShiftPx);
    const xEnd = Math.min(W - 1, rMaxX - totalShiftPx);
    if (xEnd < xStart) return [1e6, 0];

    // 1. Exact minimum ink distance between left_ink and shifted right_ink
    let minGapPx = 1e9;
    const inkScanEnd = Math.min(xEnd, Math.max(xStart + 40, leftMaxX + Math.ceil(offsetPx * 4) + 120));
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = xStart; x <= inkScanEnd; x++) {
        if (rightMask[row + x + totalShiftPx]) {
          const d = distLeft[row + x];
          if (d < minGapPx) minGapPx = d;
        }
      }
    }
    const gapMm = minGapPx / ppm;

    // 2. Exact bridge width across widest single connected contact (matches bridge() in make_name_keychain.py)
    const ovX0 = Math.max(0, Math.floor(rMinX - totalShiftPx - offsetPx - 2));
    const ovX1 = Math.min(W - 1, Math.ceil(leftMaxX + offsetPx + 2));
    if (ovX1 < ovX0) return [gapMm, 0];

    const ovW = ovX1 - ovX0 + 1;
    const ovMask = new Uint8Array(ovW * H);
    const crossMask = new Uint8Array(ovW * H);
    let hasOv = false;

    for (let y = 0; y < H; y++) {
      const row = y * W;
      const oRow = y * ovW;
      for (let x = ovX0; x <= ovX1; x++) {
        const rx = x + totalShiftPx;
        if (rx < 0 || rx >= W) continue;
        const dl = distLeft[row + x];
        if (dl > offsetPx + crossTol) continue;
        const dr = distRight[row + rx];
        if (dr > offsetPx + crossTol) continue;

        if (dl <= offsetPx && dr <= offsetPx) {
          ovMask[oRow + (x - ovX0)] = 1;
          hasOv = true;
        }
        if (Math.abs(dl - offsetPx) <= crossTol && Math.abs(dr - offsetPx) <= crossTol) {
          crossMask[oRow + (x - ovX0)] = 1;
        }
      }
    }

    if (!hasOv) return [gapMm, 0];

    // Group overlap into connected components so two separate tiny contacts aren't merged into one wide span
    const visited = new Uint8Array(ovW * H);
    const queue = new Int32Array(ovW * H);
    let maxBridgePx2 = 0;

    for (let sy = 0; sy < H; sy++) {
      for (let sx = 0; sx < ovW; sx++) {
        const startIdx = sy * ovW + sx;
        if (!ovMask[startIdx] || visited[startIdx]) continue;

        let qHead = 0;
        let qTail = 0;
        queue[qTail++] = startIdx;
        visited[startIdx] = 1;

        const compCrossX = [];
        const compCrossY = [];
        const compAllX = [];
        const compAllY = [];

        while (qHead < qTail) {
          const cur = queue[qHead++];
          const cy = Math.floor(cur / ovW);
          const cx = cur - cy * ovW;
          compAllX.push(cx);
          compAllY.push(cy);
          if (crossMask[cur]) {
            compCrossX.push(cx);
            compCrossY.push(cy);
          }

          if (cx > 0 && ovMask[cur - 1] && !visited[cur - 1]) {
            visited[cur - 1] = 1;
            queue[qTail++] = cur - 1;
          }
          if (cx + 1 < ovW && ovMask[cur + 1] && !visited[cur + 1]) {
            visited[cur + 1] = 1;
            queue[qTail++] = cur + 1;
          }
          if (cy > 0 && ovMask[cur - ovW] && !visited[cur - ovW]) {
            visited[cur - ovW] = 1;
            queue[qTail++] = cur - ovW;
          }
          if (cy + 1 < H && ovMask[cur + ovW] && !visited[cur + ovW]) {
            visited[cur + ovW] = 1;
            queue[qTail++] = cur + ovW;
          }
        }

        const ptsX = compCrossX.length >= 2 ? compCrossX : compAllX;
        const ptsY = compCrossX.length >= 2 ? compCrossY : compAllY;
        const count = ptsX.length;
        if (count < 2) continue;

        let indices = null;
        if (count > 48) {
          const extSet = new Set();
          for (let a = 0; a < 12; a++) {
            const rad = (a * Math.PI) / 12;
            const ca = Math.cos(rad);
            const sa = Math.sin(rad);
            let minP = Infinity;
            let maxP = -Infinity;
            let minI = 0;
            let maxI = 0;
            for (let k = 0; k < count; k++) {
              const proj = ptsX[k] * ca + ptsY[k] * sa;
              if (proj < minP) { minP = proj; minI = k; }
              if (proj > maxP) { maxP = proj; maxI = k; }
            }
            extSet.add(minI);
            extSet.add(maxI);
          }
          indices = Array.from(extSet);
        }

        const len = indices ? indices.length : count;
        for (let i = 0; i < len; i++) {
          const ia = indices ? indices[i] : i;
          const ax = ptsX[ia];
          const ay = ptsY[ia];
          for (let j = i + 1; j < len; j++) {
            const ib = indices ? indices[j] : j;
            const dx = ax - ptsX[ib];
            const dy = ay - ptsY[ib];
            const d2 = dx * dx + dy * dy;
            if (d2 > maxBridgePx2) maxBridgePx2 = d2;
          }
        }
      }
    }

    return [gapMm, Math.sqrt(maxBridgePx2) / ppm];
  }

  let shiftPx = 0;
  const leftMask = new Uint8Array(W * H);
  let leftMaxX = -1;
  const shiftsPx = new Int32Array(n);

  for (let i = 0; i < n - 1; i++) {
    const ga = glyphs[i];
    const gb = glyphs[i + 1];

    // Add ga shifted left by current shiftPx into leftMask
    const gm = ga.mask;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = ga.minX; x <= ga.maxX; x++) {
        if (gm[row + x]) {
          const dstX = x - shiftPx;
          if (dstX >= 0 && dstX < W) {
            leftMask[row + dstX] = 1;
            if (dstX > leftMaxX) leftMaxX = dstX;
          }
        }
      }
    }

    let spaced = false;
    for (let k = ga.visIdx + 1; k < gb.visIdx; k++) {
      if (/\s/.test(vis[k])) {
        spaced = true;
        break;
      }
    }
    const isLetterPair = isLetterChar(ga.ch) && isLetterChar(gb.ch) && !spaced;
    const target = isLetterPair ? minBridge : minJoin;

    const distLeft = computeEdt2dMask(leftMask, W, H);
    const rightMask = suffixMasks[i + 1];
    const distRight = computeEdt2dMask(rightMask, W, H);

    const [gap0, w0] = measurePair(
      distLeft,
      leftMaxX,
      rightMask,
      distRight,
      suffixMinX[i + 1],
      suffixMaxX[i + 1],
      shiftPx
    );

    let movedPx = 0;
    if (target > 0 && w0 < target) {
      const scan = [{ mPx: 0, w: w0 }];
      const maxMPx = Math.max(0, Math.floor((gap0 - minGap) * ppm) + 1);
      for (let mPx = 1; mPx <= maxMPx; mPx++) {
        const [g, w] = measurePair(
          distLeft,
          leftMaxX,
          rightMask,
          distRight,
          suffixMinX[i + 1],
          suffixMaxX[i + 1],
          shiftPx + mPx
        );
        if (g < minGap) break;
        scan.push({ mPx, w });
        if (w >= target) break;
      }

      const hit = scan.find((s) => s.w >= target);
      if (hit) {
        movedPx = hit.mPx;
      } else {
        let bestW = -1;
        for (const s of scan) if (s.w > bestW) bestW = s.w;
        const bestHit = scan.find((s) => s.w >= bestW - 1.0);
        movedPx = bestHit ? bestHit.mPx : 0;
      }
    }

    shiftPx += movedPx;
    shiftsPx[i + 1] = shiftPx;
  }

  const result = {
    glyphs: glyphs.map((g, idx) => ({
      ch: g.ch,
      xMm: g.natXMm - shiftsPx[idx] / ppm,
    })),
    totalAdvMm: Math.max(1, totalAdvMm - shiftPx / ppm),
    totalShiftMm: shiftPx / ppm,
  };

  if (layoutCache.size > 120) {
    const oldestKey = layoutCache.keys().next().value;
    layoutCache.delete(oldestKey);
  }
  layoutCache.set(cacheKey, result);
  return result;
}

/**
 * Render a 2D keychain preview (raised text + rounded offset base + washer) onto `canvas`.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {string} rawName
 * @param {Partial<typeof DEFAULT_PREVIEW_OPTIONS>} [userOpts]
 * @param {number} [maxCssWidth] - Available container width in CSS px (auto-detected from parent if omitted)
 * @returns {boolean} true if rendered, false if name had no visible ink
 */
export function render2dKeychainPreview(canvas, rawName, userOpts = {}, maxCssWidth) {
  const name = (rawName || '').trim();
  if (!canvas || !name) return false;

  const opts = { ...DEFAULT_PREVIEW_OPTIONS, ...userOpts };
  const fontFamily = opts.fontFamily || 'KeychainFont';
  const metrics = measureFontMetrics(fontFamily);

  const capH = Math.max(5, Number(opts.capHeight) || 20);
  const offsetMm = Math.max(0, Number.isFinite(Number(opts.offset)) ? Number(opts.offset) : 3);
  const washerOd = Math.max(0, Number.isFinite(Number(opts.washerOd)) ? Number(opts.washerOd) : 11);
  const washerId = Math.max(0, Number.isFinite(Number(opts.washerId)) ? Number(opts.washerId) : 5.1);
  const anchorGap = Math.max(0, Number.isFinite(Number(opts.anchorGap)) ? Number(opts.anchorGap) : 4);
  const anchorMode = opts.anchorMode || 'ink';
  const baseH = Math.max(0.2, Number(opts.baseHeight) || 1.6);
  const textH = Math.max(0.2, Number(opts.textHeight) || 1.4);
  const minBridge = Number.isFinite(Number(opts.minBridge)) ? Number(opts.minBridge) : 15.0;
  const minJoin = Number.isFinite(Number(opts.minJoin)) ? Number(opts.minJoin) : 6.0;
  const minGap = Number.isFinite(Number(opts.minGap)) ? Number(opts.minGap) : 1.0;
  const maxCssH = Math.max(40, Number(opts.maxCssHeight) || 124);

  // Compute exact tightened glyph positions (cached — 0 ms on color switch / resize)
  const layout = computeTightenedGlyphLayout(
    name,
    fontFamily,
    metrics,
    capH,
    offsetMm,
    minBridge,
    minJoin,
    minGap
  );
  if (layout.glyphs.length === 0) return false;

  const parentW = canvas.parentElement ? canvas.parentElement.clientWidth - 32 : 420;
  const availCssW = Math.max(72, maxCssWidth || parentW || 420);
  const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 2), 3);

  // Target ~40px cap height at default 20mm, scaling down cleanly for wide names
  let cssPxPerMm = Math.min(2.8, Math.max(1.2, 40 / capH));
  const estTotalWmm = layout.totalAdvMm + offsetMm + anchorGap + washerOd / 2 + 6;
  const estTotalHmm = Math.max(capH * 1.45, washerOd) + offsetMm * 2 + 6;

  if (estTotalWmm * cssPxPerMm > availCssW) {
    cssPxPerMm = Math.max(0.4, availCssW / estTotalWmm);
  }
  if (estTotalHmm * cssPxPerMm > maxCssH) {
    cssPxPerMm = Math.min(cssPxPerMm, Math.max(0.4, maxCssH / estTotalHmm));
  }

  let pxPerMm = cssPxPerMm * dpr;
  if ((estTotalWmm + capH) * pxPerMm > 2000) {
    pxPerMm = 2000 / Math.max(1, estTotalWmm + capH);
    cssPxPerMm = pxPerMm / dpr;
  }

  const capPx = capH * pxPerMm;
  const fontSize = capPx / metrics.capRatio;
  const offsetPx = offsetMm * pxPerMm;
  const washerOuterR = (washerOd / 2) * pxPerMm;
  const washerInnerR = (washerId / 2) * pxPerMm;
  const anchorGapPx = anchorGap * pxPerMm;
  const totalAdvPx = Math.ceil(layout.totalAdvMm * pxPerMm);

  const pad = Math.ceil(Math.max(offsetPx, washerOuterR) + 12 * dpr);
  const originX = pad + Math.ceil(capPx * 0.35);
  const advanceRightX = originX + totalAdvPx;
  const rightSpace = Math.ceil(Math.max(offsetPx, anchorGapPx + washerOuterR) + pad + capPx * 0.4);
  const workW = Math.min(2200, Math.max(64, advanceRightX + rightSpace));
  const workH = Math.min(900, Math.max(64, Math.ceil(Math.max(capPx * 2.25, washerOuterR * 2) + 2 * pad)));
  const baselineY = Math.round(workH * 0.5 + metrics.midAboveBaseRatio * fontSize);

  // 1. Rasterize tightened glyphs one-by-one at their exact mm positions
  const textCanvas = document.createElement('canvas');
  textCanvas.width = workW;
  textCanvas.height = workH;
  const tctx = textCanvas.getContext('2d');
  tctx.direction = 'ltr';
  tctx.textAlign = 'left';
  tctx.textBaseline = 'alphabetic';
  tctx.font = `${fontSize}px "${fontFamily}", Arial, sans-serif`;
  tctx.fillStyle = '#000000';
  for (const g of layout.glyphs) {
    tctx.fillText(g.ch, originX + g.xMm * pxPerMm, baselineY);
  }

  const textData = tctx.getImageData(0, 0, workW, workH).data;
  let inkMinX = workW;
  let inkMaxX = -1;
  let inkMinY = workH;
  let inkMaxY = -1;
  for (let y = 0; y < workH; y++) {
    const row = y * workW;
    for (let x = 0; x < workW; x++) {
      if (textData[(row + x) * 4 + 3] >= 64) {
        if (x < inkMinX) inkMinX = x;
        if (x > inkMaxX) inkMaxX = x;
        if (y < inkMinY) inkMinY = y;
        if (y > inkMaxY) inkMaxY = y;
      }
    }
  }
  if (inkMaxX < inkMinX) return false;

  // 2. Washer center matching make_name_keychain.py
  const washerCx = (anchorMode === 'advance' ? advanceRightX : inkMaxX) + anchorGapPx;
  const washerCy = baselineY - metrics.midAboveBaseRatio * fontSize;

  // 3. Exact 2D EDT inside tight ROI around letter ink
  const roiMargin = Math.ceil(offsetPx + 4);
  const roiX0 = Math.max(0, inkMinX - roiMargin);
  const roiY0 = Math.max(0, inkMinY - roiMargin);
  const roiX1 = Math.min(workW - 1, inkMaxX + roiMargin);
  const roiY1 = Math.min(workH - 1, inkMaxY + roiMargin);
  const roiW = roiX1 - roiX0 + 1;
  const roiH = roiY1 - roiY0 + 1;
  const dist2 = computeEdt2dRoi(textData, workW, roiX0, roiY0, roiW, roiH);

  // 4. Tight output bounding box
  const bx0 = Math.floor(Math.min(inkMinX - offsetPx, washerCx - washerOuterR)) - 2;
  const by0 = Math.floor(Math.min(inkMinY - offsetPx, washerCy - washerOuterR)) - 2;
  const bx1 = Math.ceil(Math.max(inkMaxX + offsetPx, washerCx + washerOuterR)) + 2;
  const by1 = Math.ceil(Math.max(inkMaxY + offsetPx, washerCy + washerOuterR)) + 2;

  const baseShiftY = Math.max(1.5, Math.min(4.0, baseH * 1.15)) * dpr;
  const textShiftY = Math.max(0.8, Math.min(2.5, textH * 0.85)) * dpr;
  const marginX = Math.ceil(8 * dpr);
  const marginTop = Math.ceil(6 * dpr);
  const marginBot = Math.ceil(10 * dpr + baseShiftY);

  const outW = Math.max(1, (bx1 - bx0 + 1) + marginX * 2);
  const outH = Math.max(1, (by1 - by0 + 1) + marginTop + marginBot);

  const baseRgb = parseHexRgb(opts.baseColor, [15, 118, 110]);
  const rimRgb = opts.baseRimColor ? parseHexRgb(opts.baseRimColor) : shadeRgb(baseRgb, 0.82);
  const sideRgb = opts.baseSideColor ? parseHexRgb(opts.baseSideColor) : shadeRgb(baseRgb, 0.58);
  const textShadowColor =
    opts.textShadowColor ||
    `rgba(${Math.round(sideRgb[0] * 0.7)}, ${Math.round(sideRgb[1] * 0.7)}, ${Math.round(sideRgb[2] * 0.7)}, 0.45)`;

  const baseTopCanvas = document.createElement('canvas');
  baseTopCanvas.width = outW;
  baseTopCanvas.height = outH;
  const btCtx = baseTopCanvas.getContext('2d');
  const btImg = btCtx.createImageData(outW, outH);
  const btBuf = btImg.data;

  const baseSideCanvas = document.createElement('canvas');
  baseSideCanvas.width = outW;
  baseSideCanvas.height = outH;
  const bsCtx = baseSideCanvas.getContext('2d');
  const bsImg = bsCtx.createImageData(outW, outH);
  const bsBuf = bsImg.data;

  const rimEdge = 1.1 * dpr;
  for (let oy = 0; oy < outH; oy++) {
    const wy = oy - marginTop + by0;
    const inRoiY = wy >= roiY0 && wy <= roiY1;
    const roiRow = inRoiY ? (wy - roiY0) * roiW : 0;
    const dyW = wy - washerCy;
    const dyW2 = dyW * dyW;
    for (let ox = 0; ox < outW; ox++) {
      const wx = ox - marginX + bx0;
      let dText = 1e6;
      if (inRoiY && wx >= roiX0 && wx <= roiX1) {
        dText = Math.sqrt(dist2[roiRow + (wx - roiX0)]);
      }
      const sdRim = dText - offsetPx;
      const dxW = wx - washerCx;
      const dWash = Math.sqrt(dxW * dxW + dyW2);
      const sdWash = dWash - washerOuterR;
      const sdUnion = sdRim < sdWash ? sdRim : sdWash;
      const sdHole = washerInnerR - dWash;
      const sdBase = sdUnion > sdHole ? sdUnion : sdHole;

      const cov = 0.5 - sdBase;
      if (cov > 0) {
        const a = cov >= 1 ? 255 : Math.round(cov * 255);
        const idx = (oy * outW + ox) * 4;
        const isRim = sdBase > -rimEdge;
        btBuf[idx] = isRim ? rimRgb[0] : baseRgb[0];
        btBuf[idx + 1] = isRim ? rimRgb[1] : baseRgb[1];
        btBuf[idx + 2] = isRim ? rimRgb[2] : baseRgb[2];
        btBuf[idx + 3] = a;

        bsBuf[idx] = sideRgb[0];
        bsBuf[idx + 1] = sideRgb[1];
        bsBuf[idx + 2] = sideRgb[2];
        bsBuf[idx + 3] = a;
      }
    }
  }
  btCtx.putImageData(btImg, 0, 0);
  bsCtx.putImageData(bsImg, 0, 0);

  // 5. Composite final HiDPI canvas
  canvas.width = outW;
  canvas.height = outH;
  canvas.style.width = `${(outW / dpr).toFixed(1)}px`;
  canvas.style.height = `${(outH / dpr).toFixed(1)}px`;

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, outW, outH);

  // Soft shadow + extruded base plate underside
  ctx.save();
  ctx.shadowColor = opts.dropShadowColor;
  ctx.shadowBlur = 5.5 * dpr;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2.5 * dpr;
  ctx.drawImage(baseSideCanvas, 0, baseShiftY);
  ctx.restore();

  // Base plate top face (rounded offset + washer - hole)
  ctx.drawImage(baseTopCanvas, 0, 0);

  // Raised letters on top at exact tightened positions
  const drawBaseX = originX - bx0 + marginX;
  const textDrawY = baselineY - by0 + marginTop;
  ctx.save();
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `${fontSize}px "${fontFamily}", Arial, sans-serif`;

  ctx.fillStyle = textShadowColor;
  for (const g of layout.glyphs) {
    ctx.fillText(g.ch, drawBaseX + g.xMm * pxPerMm, textDrawY + textShiftY);
  }

  ctx.fillStyle = opts.textColor;
  for (const g of layout.glyphs) {
    ctx.fillText(g.ch, drawBaseX + g.xMm * pxPerMm, textDrawY);
  }
  ctx.restore();

  return true;
}
