/*
 * Удаление белого студийного фона и тени под подошвой на Canvas:
 * - Сохраняет внутренние пиксели кроссовка (включая белую кожу, сетку и подошву).
 * - Убирает внешний белый фон, тени под носком/пяткой и фон в арках подошвы.
 * - Сглаживает внешний 1px-контур, чтобы на тёмном фоне не оставалось белой окантовки.
 */
const cutoutCache = new Map();
function removeBgOnCanvas(src) {
  if (cutoutCache.has(src)) return cutoutCache.get(src);
  const promise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const scale = Math.min(1, 640 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const rw = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const rh = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = rw; canvas.height = rh;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, rw, rh);
        const imgData = ctx.getImageData(0, 0, rw, rh), px = imgData.data, N = rw * rh;
        const BG = 1, SHADOW = 2;
        const mark = new Uint8Array(N), queue = new Int32Array(N);
        const lumaArr = new Uint8Array(N), chromaArr = new Uint8Array(N), minRgbArr = new Uint8Array(N);
        for (let p = 0, o = 0; p < N; p++, o += 4) {
          const r = px[o], g = px[o + 1], b = px[o + 2];
          const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
          const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
          lumaArr[p] = ((r * 299 + g * 587 + b * 114) / 1000) | 0;
          chromaArr[p] = mx - mn;
          minRgbArr[p] = mn;
        }
        const dx = [1, -1, 0, 0], dy = [0, 0, 1, -1];
        const step = (a, b) => Math.abs(px[a] - px[b]) + Math.abs(px[a + 1] - px[b + 1]) + Math.abs(px[a + 2] - px[b + 2]);
        const isWhiteBg = (p) => minRgbArr[p] >= 244 && chromaArr[p] <= 10;

        // Pass 1: flood-fill pure white studio background from image borders
        let head = 0, tail = 0;
        const seed = (p) => { if (!mark[p] && isWhiteBg(p)) { mark[p] = BG; queue[tail++] = p; } };
        for (let x = 0; x < rw; x++) { seed(x); seed((rh - 1) * rw + x); }
        for (let y = 0; y < rh; y++) { seed(y * rw); seed(y * rw + rw - 1); }
        while (head < tail) {
          const cur = queue[head++], cx = cur % rw, cy = (cur / rw) | 0, co = cur * 4;
          for (let k = 0; k < 4; k++) {
            const nx = cx + dx[k], ny = cy + dy[k];
            if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
            const np = ny * rw + nx;
            if (mark[np]) continue;
            if (isWhiteBg(np) && step(co, np * 4) <= 14) { mark[np] = BG; queue[tail++] = np; }
          }
        }

        let minX = rw, maxX = 0, minY = rh, maxY = 0;
        for (let p = 0; p < N; p++) {
          if (!mark[p]) {
            const x = p % rw, y = (p / rw) | 0;
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
          }
        }

        if (maxY > minY && maxX > minX) {
          const shoeH = maxY - minY, shoeW = maxX - minX;
          const sandwichLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.22));
          const maxSandwichThickness = Math.max(14, Math.round(shoeH * 0.095));

          // Pass 2A: erase detached horizontal floor-shadow tails under upturned heels & toes
          for (let x = minX; x <= maxX; x++) {
            let yBot = -1;
            for (let y = rh - 1; y >= sandwichLimitY; y--) {
              if (!mark[y * rw + x]) { yBot = y; break; }
            }
            if (yBot < 0 || (yBot + 1 < rh && mark[(yBot + 1) * rw + x] !== BG)) continue;
            let yTopBg = -1, minSegL = 255, maxSegCh = 0;
            const limitTop = Math.max(sandwichLimitY, yBot - maxSandwichThickness);
            for (let y = yBot; y >= limitTop; y--) {
              const p = y * rw + x;
              if (mark[p] === BG) { yTopBg = y; break; }
              const L = lumaArr[p], ch = chromaArr[p];
              if (L < minSegL) minSegL = L;
              if (ch > maxSegCh) maxSegCh = ch;
            }
            if (yTopBg >= 0 && minSegL >= 110 && maxSegCh <= 55) {
              for (let y = yBot; y > yTopBg; y--) mark[y * rw + x] = SHADOW;
            }
          }

          // Pass 2B: column-wise bottom-up contact shadow, lug-notch & midfoot arch remover
          const slopeLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.075));
          const shadedCeilLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.078));
          const highArchLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.148));
          const midArchX0 = minX + Math.round(shoeW * 0.20);
          const midArchX1 = minX + Math.round(shoeW * 0.62);
          const lugNotchX1 = minX + Math.round(shoeW * 0.88);
          const maxWhiteArchDist = Math.max(18, Math.round(shoeH * 0.068));
          const maxLugHalfWidth = Math.max(16, Math.round(shoeW * 0.032));

          for (let x = minX; x <= maxX; x++) {
            let yStart = -1;
            for (let y = rh - 1; y >= slopeLimitY; y--) {
              if (!mark[y * rw + x]) { yStart = y; break; }
            }
            if (yStart < 0 || (yStart + 1 < rh && !mark[(yStart + 1) * rw + x])) continue;

            const isMidArch = x >= midArchX0 && x <= midArchX1;
            const inLugZone = x >= midArchX0 && x <= lugNotchX1;
            let prevL = 255, troughY = yStart + 1, troughL = 255, yy = yStart;
            for (; yy >= slopeLimitY; yy--) {
              const p = yy * rw + x;
              if (mark[p]) { troughY = yy; break; }
              const L = lumaArr[p], ch = chromaArr[p];
              if (ch > (L >= 180 ? 34 : 20)) break;
              const minShadowFloor = (isMidArch && yy - 18 >= 0 && lumaArr[(yy - 18) * rw + x] >= 170) ? 84 : 95;
              if (L < minShadowFloor) break;
              if (prevL - L >= 36 && L < 170) {
                const up2 = Math.max(0, yy - 2), up5 = Math.max(0, yy - 5), up14 = Math.max(0, yy - 14), up24 = Math.max(0, yy - 24);
                const l2 = lumaArr[up2 * rw + x], l5 = lumaArr[up5 * rw + x], l14 = lumaArr[up14 * rw + x], l24 = lumaArr[up24 * rw + x];
                const ch2 = chromaArr[up2 * rw + x];
                if ((l2 < 175 && l5 < L + 14 && l14 < 190 && l24 < 225) || ch2 > 20) break;
              }
              if (L > troughL + 3) break;
              mark[p] = SHADOW;
              if (L < troughL) { troughL = L; troughY = yy; }
              prevL = L;
            }

            const scanLim = inLugZone ? highArchLimitY : shadedCeilLimitY;
            if (troughL < 252 && yy >= scanLim) {
              let peakL = troughL, confirmY = -1, prevScanL = troughL, greyRubberCount = 0;
              for (let sy = yy; sy >= scanLim; sy--) {
                const sp = sy * rw + x;
                if (mark[sp] === BG) { confirmY = sy; break; }
                if (mark[sp] === SHADOW) break;
                const sL = lumaArr[sp], sCh = chromaArr[sp];
                const rebound = peakL - troughL;

                if (sy >= troughY - 9 && peakL < 192 && sL < 96 && troughL - sL >= 24) {
                  confirmY = sy + 1; break;
                }

                if (inLugZone && greyRubberCount < 6 && (troughY - sy) <= maxWhiteArchDist && sL >= 246 && rebound >= 16 && sCh <= 10) {
                  let archTop = -1, whiteRows = 0, pureRows = 0, pureMidY = sy, runMaxL = sL;
                  const checkLim = Math.max(minY, highArchLimitY - 10);
                  for (let ay = sy; ay >= checkLim; ay--) {
                    const ap = ay * rw + x;
                    if (mark[ap]) break;
                    const aL = lumaArr[ap], aCh = chromaArr[ap];
                    if (aL >= 244 && aCh <= 10) whiteRows++;
                    if (minRgbArr[ap] >= 253 && aCh <= 2) { pureRows++; pureMidY = ay; }
                    if (isMidArch) {
                      if (whiteRows >= 2 && (runMaxL - aL >= 45 || aCh >= 16 || aL < 115)) { archTop = ay + 1; break; }
                    } else if (troughL < 185 && pureRows >= 6 && aL < 80) {
                      let darkL = false, darkR = false;
                      for (let d = 1; d <= maxLugHalfWidth && x - d >= 0; d++) if (lumaArr[pureMidY * rw + x - d] < 95) { darkL = true; break; }
                      for (let d = 1; d <= maxLugHalfWidth && x + d < rw; d++) if (lumaArr[pureMidY * rw + x + d] < 95) { darkR = true; break; }
                      if (darkL && darkR) archTop = ay + 1;
                      break;
                    }
                    if (aL > runMaxL) runMaxL = aL;
                  }
                  if (archTop >= 0) { confirmY = archTop; break; }
                }

                if (sy >= shadedCeilLimitY) {
                  const up1P = Math.max(0, sy - 1) * rw + x, up2P = Math.max(0, sy - 2) * rw + x;
                  const minAboveL = Math.min(sL, lumaArr[up1P], lumaArr[up2P]);
                  const maxAboveCh = Math.max(sCh, chromaArr[up1P], chromaArr[up2P]);

                  if (sL < 108 && rebound >= 4 && peakL - sL >= 28) { confirmY = sy + 1; break; }
                  if (sCh >= 19 && rebound >= 5 && (peakL - sL >= 18 || sCh >= 45 || sL < 168)) { confirmY = sy + 1; break; }
                  if (greyRubberCount < 5 && rebound >= 12 && peakL >= 155 && sL < 160 && (peakL - sL >= 32 || prevScanL - sL >= 24)) { confirmY = sy + 1; break; }
                  if (sL < troughL - 5 && rebound >= 5) {
                    if ((minAboveL < 108 && peakL - minAboveL >= 30) || (maxAboveCh >= 20 && peakL - minAboveL >= 20) || (greyRubberCount < 5 && peakL >= 160 && peakL - minAboveL >= 38)) {
                      confirmY = (sL < 112 || sCh >= 19) ? sy + 1 : sy; break;
                    }
                  }
                }

                const minGapL = (isMidArch && sy - 16 >= 0 && lumaArr[(sy - 16) * rw + x] >= 170) ? 84 : 96;
                if (sCh > 20 || sL < minGapL) break;
                if (sL < troughL - 6) break;
                if (sL >= 125 && sL <= 170 && sCh >= 8) greyRubberCount++;

                if (sL > peakL) peakL = sL;
                prevScanL = sL;
              }
              if (confirmY >= 0) {
                for (let sy = yy; sy >= confirmY; sy--) {
                  const sp = sy * rw + x;
                  if (!mark[sp]) mark[sp] = SHADOW;
                }
              }
            }
          }

          // Pass 2C: whole-column segment wedge cleaner with topological slope continuity
          const wedgeLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.16));
          const maxWedgeH = Math.max(24, Math.round(shoeH * 0.105));
          for (let iter = 0; iter < 180; iter++) {
            let changed = false;
            for (let dir = 0; dir < 2; dir++) {
              const xStart = dir === 0 ? minX + 1 : maxX - 1;
              const xEnd = dir === 0 ? maxX : minX;
              const xStep = dir === 0 ? 1 : -1;
              const prevX = -xStep;
              for (let x = xStart; x !== xEnd; x += xStep) {
                let yBot = -1;
                for (let y = rh - 2; y >= wedgeLimitY; y--) {
                  if (!mark[y * rw + x]) { yBot = y; break; }
                }
                if (yBot < 4 || !mark[(yBot + 1) * rw + x]) continue;
                if (!mark[yBot * rw + x + prevX] || !mark[(yBot - 2) * rw + x + prevX]) continue;

                const topLim = Math.max(wedgeLimitY, yBot - maxWedgeH);
                let segMaxL = 0, segMaxCh = 0, greySoleCount = 0, prevSegL = -1, cutTop = -1;
                for (let sy = yBot; sy >= topLim; sy--) {
                  const sp = sy * rw + x;
                  if (mark[sp] === BG) { cutTop = sy + 1; break; }
                  if (mark[sp] === SHADOW) break;

                  const sL = lumaArr[sp], sCh = chromaArr[sp];
                  if (sy < yBot) {
                    if (sL < 108 && segMaxL >= 120 && segMaxL - sL >= 24) { cutTop = sy + 1; break; }
                    if (segMaxCh <= 20 && sCh >= 19 && (segMaxL - sL >= 20 || sCh >= 42)) { cutTop = sy + 1; break; }
                    if (segMaxCh > 20 && sCh >= segMaxCh + 24 && (segMaxL - sL >= 18 || sCh >= 75)) { cutTop = sy + 1; break; }
                    if (greySoleCount < 5 && segMaxL >= 172 && sL < 166 && segMaxL - sL >= 36 && (prevSegL - sL >= 18 || segMaxL - sL >= 48)) { cutTop = sy + 1; break; }
                  }

                  if (sL < 108 || sCh > 58) break;
                  if (sL >= 135 && sL <= 168 && sCh >= 10) greySoleCount++;
                  if (sL > segMaxL) segMaxL = sL;
                  if (sCh > segMaxCh) segMaxCh = sCh;
                  prevSegL = sL;
                }
                if (cutTop >= 0 && cutTop <= yBot && mark[Math.min(rh - 1, cutTop + 4) * rw + x + prevX]) {
                  for (let sy = yBot; sy >= cutTop; sy--) {
                    if (!mark[sy * rw + x]) mark[sy * rw + x] = SHADOW;
                  }
                  changed = true;
                }
              }
            }
            if (!changed) break;
          }

          // Pass 2D: remove narrow light shadow crumbs/pins hanging downward from the bottom of the sole
          const crumbLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.075));
          for (let iter = 0; iter < 6; iter++) {
            for (let y = rh - 2; y >= crumbLimitY; y--) {
              for (let x = minX + 1; x < maxX - 1; x++) {
                const p = y * rw + x;
                if (mark[p] || !mark[p + rw]) continue;
                const L = lumaArr[p], ch = chromaArr[p];
                if (L < 110 || ch > 48) continue;
                let leftDist = -1, rightDist = -1;
                for (let d = 1; d <= 9 && x - d >= 0; d++) if (mark[p - d]) { leftDist = d; break; }
                for (let d = 1; d <= 9 && x + d < rw; d++) if (mark[p + d]) { rightDist = d; break; }
                if (leftDist > 0 && rightDist > 0 && leftDist + rightDist <= 16) mark[p] = SHADOW;
              }
            }
          }
        }

        // Pass 3: clean 1px anti-aliased edge while keeping 100% of interior sneaker pixels untouched
        const out = new Uint8ClampedArray(px);
        let bx0 = rw, by0 = rh, bx1 = 0, by1 = 0;
        for (let y = 0; y < rh; y++) {
          for (let x = 0; x < rw; x++) {
            const p = y * rw + x, o = p * 4;
            if (mark[p]) { out[o + 3] = 0; continue; }
            let touchesBg = false, touchesShadow = false, adjBgL = 255;
            for (let k = 0; k < 4; k++) {
              const nx = x + dx[k], ny = y + dy[k];
              if (nx >= 0 && ny >= 0 && nx < rw && ny < rh) {
                const np = ny * rw + nx;
                if (mark[np]) {
                  touchesBg = true;
                  if (mark[np] === SHADOW) {
                    touchesShadow = true;
                    const nl = lumaArr[np];
                    if (nl < adjBgL) adjBgL = nl;
                  }
                }
              }
            }
            if (touchesBg) {
              const L = lumaArr[p];
              let best = -1, bestL = L;
              for (let oy = -2; oy <= 2; oy++) {
                for (let ox = -2; ox <= 2; ox++) {
                  const nx = x + ox, ny = y + oy;
                  if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
                  const np = ny * rw + nx;
                  if (mark[np]) continue;
                  const nl = lumaArr[np];
                  if (nl < bestL) { bestL = nl; best = np * 4; }
                }
              }
              if (touchesShadow) {
                const refW = Math.max(L + 1, adjBgL, 165);
                if (best >= 0 && bestL < L - 10) {
                  const a = Math.max(0.04, Math.min(1, (refW - L) / Math.max(1, refW - bestL)));
                  out[o] = px[best]; out[o + 1] = px[best + 1]; out[o + 2] = px[best + 2];
                  out[o + 3] = Math.round(a * 255);
                }
              } else if (best >= 0 && (L >= 238 || bestL < L - 22) && bestL < L - 8) {
                const a = Math.max(0.08, Math.min(1, (255 - L) / Math.max(1, 255 - bestL)));
                out[o] = px[best]; out[o + 1] = px[best + 1]; out[o + 2] = px[best + 2];
                out[o + 3] = Math.round(a * 255);
              } else if (L >= 242 && chromaArr[p] <= 10) {
                out[o + 3] = 85;
              }
            }
            if (out[o + 3] > 25) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
          }
        }

        if (bx1 <= bx0 || by1 <= by0) { canvas.width = 0; canvas.height = 0; return resolve(src); }
        ctx.putImageData(new ImageData(out, rw, rh), 0, 0);
        const cw = bx1 - bx0 + 1, ch = by1 - by0 + 1, pad = Math.max(8, Math.round(Math.max(cw, ch) * 0.05));
        const res = document.createElement('canvas');
        res.width = cw + pad * 2; res.height = ch + pad * 2;
        res.getContext('2d').drawImage(canvas, bx0, by0, cw, ch, pad, pad, cw, ch);
        canvas.width = 0; canvas.height = 0;
        const done = (url) => { res.width = 0; res.height = 0; resolve(url); };
        if (res.toBlob) {
          res.toBlob((blob) => {
            if (blob) return done(URL.createObjectURL(blob));
            res.toBlob((pngBlob) => done(pngBlob ? URL.createObjectURL(pngBlob) : src), 'image/png');
          }, 'image/webp', 0.92);
        } else {
          done(res.toDataURL('image/png'));
        }
      } catch { resolve(src); }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
  cutoutCache.set(src, promise);
  return promise;
}

// Фоновая поочерёдная очистка фото кроссовок (только студийных фото StockX) в свободное время браузера
let cutoutRunId = 0;
function initTransparentCutouts() {
  const runId = ++cutoutRunId;
  const scheduleIdle = window.requestIdleCallback
    ? (fn) => window.requestIdleCallback(fn, { timeout: 600 })
    : (fn) => setTimeout(fn, 60);
  const targets = PRODUCTS.filter((p) => p.image && p.image.includes('images.stockx.com') && !p.cutoutReady);
  if (!targets.length) return;
  const order = [];
  for (let step = 0, len = targets.length; order.length < len; step++) {
    if (step === 0) order.push(targets[0]);
    else {
      if (step < len) order.push(targets[step]);
      if (len - step > step) order.push(targets[len - step]);
    }
  }
  let idx = 0;
  const prefetch = (i) => {
    if (i < order.length && !cutoutCache.has(order[i].image)) {
      const im = new Image(); im.crossOrigin = 'anonymous'; im.src = order[i].image;
    }
  };
  function next() {
    if (runId !== cutoutRunId || idx >= order.length) return;
    const p = order[idx++];
    const wasCached = cutoutCache.has(p.image);
    prefetch(idx);
    removeBgOnCanvas(p.image).then((cleanUrl) => {
      if (runId !== cutoutRunId) return;
      p.image = cleanUrl;
      if (p.images.length) p.images[0] = cleanUrl;
      p.cutoutReady = true;
      const safeId = window.CSS && CSS.escape ? CSS.escape(p.id) : p.id.replace(/"/g, '\\"');
      document.querySelectorAll(`img[data-sneaker-id="${safeId}"]`).forEach((el) => {
        el.src = cleanUrl;
        el.classList.remove('opacity-0');
      });
      if (wasCached) next();
      else scheduleIdle(next);
    });
  }
  scheduleIdle(next);
}
