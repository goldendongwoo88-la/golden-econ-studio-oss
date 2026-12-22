// 기술적 지표 — 순수 함수. 데이터 부족하면 null (지어내지 않음)
// candles: [{t,o,h,l,c,v}] 과거→최신 순

export function sma(values, period) {
  if (!values || values.length < period) return null;
  let sum = 0;
  for (let i = values.length - period; i < values.length; i++) sum += values[i];
  return sum / period;
}

export function emaSeries(values, period) {
  if (!values || values.length < period) return null;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const out = [ema];
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out.push(ema);
  }
  return out;
}

export function ema(values, period) {
  const s = emaSeries(values, period);
  return s ? s.at(-1) : null;
}

export function rsi(closes, period = 14) {
  if (!closes || closes.length < period + 1) return null;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}

export function macd(closes, fast = 12, slow = 26, signalP = 9) {
  if (!closes || closes.length < slow + signalP + 5) return null;
  const k = (p) => 2 / (p + 1);
  let ef = closes.slice(0, fast).reduce((a, b) => a + b, 0) / fast;
  let es = closes.slice(0, slow).reduce((a, b) => a + b, 0) / slow;
  const macdLine = [];
  for (let i = 0; i < closes.length; i++) {
    if (i >= fast) ef = closes[i] * k(fast) + ef * (1 - k(fast));
    if (i >= slow) es = closes[i] * k(slow) + es * (1 - k(slow));
    if (i >= slow) macdLine.push(ef - es);
  }
  if (macdLine.length < signalP + 2) return null;
  let sig = macdLine.slice(0, signalP).reduce((a, b) => a + b, 0) / signalP;
  const sigSeries = [sig];
  for (let i = signalP; i < macdLine.length; i++) {
    sig = macdLine[i] * k(signalP) + sig * (1 - k(signalP));
    sigSeries.push(sig);
  }
  const m = macdLine.at(-1), s = sigSeries.at(-1);
  const mPrev = macdLine.at(-2), sPrev = sigSeries.at(-2);
  let cross = null;
  if (mPrev !== undefined && sPrev !== undefined) {
    if (mPrev <= sPrev && m > s) cross = 'golden';
    else if (mPrev >= sPrev && m < s) cross = 'dead';
  }
  return { macd: m, signal: s, hist: m - s, histPrev: mPrev - sPrev, cross };
}

export function bollinger(closes, period = 20, mult = 2) {
  if (!closes || closes.length < period) return null;
  const slice = closes.slice(-period);
  const mid = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((a, b) => a + (b - mid) ** 2, 0) / period;
  const sd = Math.sqrt(variance);
  const upper = mid + mult * sd, lower = mid - mult * sd;
  const last = closes.at(-1);
  return {
    upper, mid, lower,
    pctB: upper === lower ? null : (last - lower) / (upper - lower),
    bandWidthPct: mid ? ((upper - lower) / mid) * 100 : null,
  };
}

export function atr(candles, period = 14) {
  if (!candles || candles.length < period + 1) return null;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], p = candles[i - 1];
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)));
  }
  let a = trs.slice(0, period).reduce((x, y) => x + y, 0) / period;
  for (let i = period; i < trs.length; i++) a = (a * (period - 1) + trs[i]) / period;
  return a;
}

export function stochastic(candles, kP = 14, dP = 3) {
  if (!candles || candles.length < kP + dP) return null;
  const ks = [];
  for (let i = kP - 1; i < candles.length; i++) {
    const win = candles.slice(i - kP + 1, i + 1);
    const hh = Math.max(...win.map(c => c.h)), ll = Math.min(...win.map(c => c.l));
    ks.push(hh === ll ? 50 : ((candles[i].c - ll) / (hh - ll)) * 100);
  }
  const k = ks.at(-1);
  const d = ks.slice(-dP).reduce((a, b) => a + b, 0) / Math.min(dP, ks.length);
  return { k, d };
}

export function vwapFrom(candles) {
  if (!candles || !candles.length) return null;
  let pv = 0, vv = 0;
  for (const c of candles) {
    const typ = (c.h + c.l + c.c) / 3;
    pv += typ * (c.v || 0); vv += c.v || 0;
  }
  return vv > 0 ? pv / vv : null;
}

// 스윙 고점/저점(프랙탈): 좌우 n봉보다 높/낮은 극점
export function swingLevels(candles, n = 3, maxCount = 4) {
  if (!candles || candles.length < n * 2 + 1) return { highs: [], lows: [] };
  const highs = [], lows = [];
  for (let i = n; i < candles.length - n; i++) {
    const c = candles[i];
    let isH = true, isL = true;
    for (let j = i - n; j <= i + n; j++) {
      if (j === i) continue;
      if (candles[j].h >= c.h) isH = false;
      if (candles[j].l <= c.l) isL = false;
      if (!isH && !isL) break;
    }
    if (isH) highs.push({ price: c.h, t: c.t });
    if (isL) lows.push({ price: c.l, t: c.t });
  }
  return { highs: highs.slice(-maxCount), lows: lows.slice(-maxCount) };
}

// 클래식 피벗 (전일 기준)
export function pivotPoints(prevCandle) {
  if (!prevCandle) return null;
  const { h, l, c } = prevCandle;
  const p = (h + l + c) / 3;
  return {
    pivot: p,
    r1: 2 * p - l, r2: p + (h - l),
    s1: 2 * p - h, s2: p - (h - l),
  };
}

export function pctChange(closes, bars) {
  if (!closes || closes.length <= bars) return null;
  const a = closes.at(-1 - bars), b = closes.at(-1);
  return a ? ((b - a) / a) * 100 : null;
}

export function avgVolume(candles, period = 20, excludeLast = true) {
  if (!candles) return null;
  const arr = excludeLast ? candles.slice(0, -1) : candles;
  if (arr.length < period) return null;
  return arr.slice(-period).reduce((a, c) => a + (c.v || 0), 0) / period;
}
