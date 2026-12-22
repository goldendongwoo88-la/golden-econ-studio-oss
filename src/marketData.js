// 시세 데이터 수집 — 전부 무료·무키 공개 엔드포인트 사용
//  KRX 현재가: 네이버 증권 (실시간)  /  차트·해외·환율: 야후 파이낸스  /  코인: 바이낸스
// 원칙: 소스가 죽으면 조용히 null 반환 → 화면에는 "조회 불가"로 정직하게 표시(지어내지 않음)

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

// ---------- 공통: 캐시 + fetch ----------
const cache = new Map(); // key -> {ts, ttl, value}
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < hit.ttl) return hit.value;
  const value = await fn();
  if (value !== null && value !== undefined) cache.set(key, { ts: Date.now(), ttl: ttlMs, value });
  return value;
}

async function getJson(url, { headers = {}, timeout = 9000, retries = 1 } = {}) {
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json,text/plain,*/*', ...headers },
        signal: AbortSignal.timeout(timeout),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i === retries) { console.warn(`[data] ${url.slice(0, 90)} → ${e.message}`); return null; }
      await new Promise(r => setTimeout(r, 400 * (i + 1)));
    }
  }
  return null;
}

async function getText(url, { headers = {}, timeout = 9000 } = {}) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, ...headers },
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (e) {
    console.warn(`[data] ${url.slice(0, 90)} → ${e.message}`);
    return null;
  }
}

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

// ---------- 종목 분류 / 해석 ----------
// 자주 쓰는 한글 이름 사전 (없으면 야후 검색으로 해석)
const NAME_MAP = {
  '삼성전자': '005930.KS', '삼전': '005930.KS', 'sk하이닉스': '000660.KS', '하이닉스': '000660.KS',
  '네이버': '035420.KS', '카카오': '035720.KS', '현대차': '005380.KS', '기아': '000270.KS',
  'lg에너지솔루션': '373220.KS', '엔솔': '373220.KS', '삼성바이오로직스': '207940.KS',
  '셀트리온': '068270.KS', 'posco홀딩스': '005490.KS', '포스코홀딩스': '005490.KS',
  '한화에어로스페이스': '012450.KS', '한화에어로': '012450.KS', 'hd현대중공업': '329180.KS',
  '두산에너빌리티': '034020.KS', 'kb금융': '105560.KS', '신한지주': '055550.KS',
  '삼성전자우': '005935.KS', 'lg전자': '066570.KS', '크래프톤': '259960.KS',
  '에코프로': '086520.KQ', '에코프로비엠': '247540.KQ', '알테오젠': '196170.KQ',
  '레인보우로보틱스': '277810.KQ', '펄어비스': '263750.KQ', 'hlb': '028300.KQ',
  '엔비디아': 'NVDA', '테슬라': 'TSLA', '애플': 'AAPL', '마이크로소프트': 'MSFT', '마소': 'MSFT',
  '구글': 'GOOGL', '알파벳': 'GOOGL', '아마존': 'AMZN', '메타': 'META', '팔란티어': 'PLTR',
  'amd': 'AMD', '브로드컴': 'AVGO', '마이크론': 'MU', 'tsmc': 'TSM', '넷플릭스': 'NFLX',
  '코인베이스': 'COIN', '마이크로스트래티지': 'MSTR', '스트래티지': 'MSTR',
  '비트코인': 'BTCUSDT', '이더리움': 'ETHUSDT', '리플': 'XRPUSDT', '솔라나': 'SOLUSDT',
  '도지': 'DOGEUSDT', '도지코인': 'DOGEUSDT',
  '코스피': '^KS11', '코스닥': '^KQ11', '나스닥': '^IXIC', '에센피': '^GSPC', 's&p500': '^GSPC',
  '환율': 'KRW=X', '달러': 'KRW=X', '금': 'GC=F', '유가': 'CL=F',
};

export function classify(symbol) {
  const s = symbol.toUpperCase();
  if (/^\d{6}\.(KS|KQ)$/.test(s)) return 'krx';
  if (/USDT$/.test(s) || /^(BTC|ETH|XRP|SOL|DOGE|ADA|LINK|AVAX|SUI|PEPE|TRX|BNB)(-USD)?$/.test(s)) return 'crypto';
  if (/^\^/.test(s) || /=X$/.test(s) || /=F$/.test(s)) return 'macro';
  return 'us';
}

// 크립토 심볼 정규화: BTC → BTCUSDT, BTC-USD → BTCUSDT
export function toBinanceSymbol(symbol) {
  const s = symbol.toUpperCase();
  if (/USDT$/.test(s)) return s;
  return s.replace(/-USD$/, '') + 'USDT';
}
// 크립토를 야후 심볼로: BTCUSDT → BTC-USD (야후 차트 백업용)
function toYahooCrypto(symbol) {
  return symbol.toUpperCase().replace(/USDT$/, '') + '-USD';
}

export async function resolveSymbol(query) {
  const q = query.trim();
  if (!q) return null;
  const lower = q.toLowerCase();
  if (NAME_MAP[lower]) return finishResolve(NAME_MAP[lower]);
  // 6자리 숫자면 KRX 코드
  if (/^\d{6}$/.test(q)) {
    for (const suffix of ['.KS', '.KQ']) {
      const meta = await yahooChartMeta(q + suffix);
      if (meta) return { symbol: q + suffix, name: meta.shortName || q, type: 'krx', currency: meta.currency };
    }
    return null;
  }
  // 이미 심볼 형태
  if (/^[A-Za-z^][A-Za-z0-9.^=\-]{0,11}$/.test(q) && !/[가-힣]/.test(q)) {
    return finishResolve(q.toUpperCase());
  }
  // 한글/기타 → 야후 검색
  const sr = await cached(`search:${lower}`, 3600_000, () =>
    getJson(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&lang=ko-KR&region=KR`));
  const quotes = (sr?.quotes || []).filter(x => x.symbol && ['EQUITY', 'ETF', 'INDEX', 'CRYPTOCURRENCY'].includes(x.quoteType));
  if (!quotes.length) return null;
  // KRX 우선, 그다음 첫 결과
  const best = quotes.find(x => /\.(KS|KQ)$/.test(x.symbol)) || quotes[0];
  return finishResolve(best.symbol, best.shortname || best.longname);
}

async function finishResolve(symbol, knownName) {
  const type = classify(symbol);
  if (type === 'crypto') {
    const b = toBinanceSymbol(symbol);
    return { symbol: b, name: knownName || b.replace('USDT', '') + ' (무기한/현물 USDT)', type, currency: 'USD' };
  }
  const meta = await yahooChartMeta(symbol);
  if (!meta && !knownName) return null;
  return { symbol, name: knownName || meta?.shortName || symbol, type, currency: meta?.currency || (type === 'krx' ? 'KRW' : 'USD') };
}

// ---------- 야후: 차트(시세+캔들) ----------
async function yahooChart(symbol, range, interval) {
  return cached(`chart:${symbol}:${range}:${interval}`, interval === '1d' ? 300_000 : 60_000, async () => {
    const j = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false&events=div%2Csplit`);
    const r = j?.chart?.result?.[0];
    if (!r?.timestamp?.length) return null;
    const q = r.indicators?.quote?.[0] || {};
    const candles = [];
    for (let i = 0; i < r.timestamp.length; i++) {
      const c = q.close?.[i];
      if (c === null || c === undefined) continue;
      candles.push({
        t: r.timestamp[i] * 1000,
        o: q.open?.[i] ?? c, h: q.high?.[i] ?? c, l: q.low?.[i] ?? c, c,
        v: q.volume?.[i] ?? 0,
      });
    }
    return { meta: r.meta, candles };
  });
}

async function yahooChartMeta(symbol) {
  const r = await yahooChart(symbol, '5d', '1d');
  return r?.meta || null;
}

export async function yahooQuote(symbol) {
  const r = await yahooChart(symbol, '5d', '1d');
  if (!r) return null;
  const m = r.meta;
  const price = m.regularMarketPrice ?? r.candles.at(-1)?.c;
  const prev = m.chartPreviousClose ?? m.previousClose ?? r.candles.at(-2)?.c;
  if (price === undefined || price === null) return null;
  return {
    source: 'yahoo', symbol, name: m.shortName || m.longName || symbol,
    price, prevClose: prev ?? null,
    change: prev ? price - prev : null,
    changePct: prev ? ((price - prev) / prev) * 100 : null,
    currency: m.currency, exchange: m.fullExchangeName || m.exchangeName,
    dayHigh: m.regularMarketDayHigh ?? null, dayLow: m.regularMarketDayLow ?? null,
    volume: m.regularMarketVolume ?? null,
    high52: m.fiftyTwoWeekHigh ?? null, low52: m.fiftyTwoWeekLow ?? null,
    marketState: m.marketState || null,
  };
}

// ---------- 네이버: KRX 실시간 ----------
export async function naverQuote(code6) {
  return cached(`naver:${code6}`, 10_000, async () => {
    const j = await getJson(`https://polling.finance.naver.com/api/realtime/domestic/stock/${code6}`,
      { headers: { Referer: 'https://finance.naver.com/' } });
    const d = j?.datas?.[0];
    if (!d) return null;
    const price = num(d.closePrice);
    const change = num(d.compareToPreviousClosePrice);
    if (price === null) return null;
    return {
      source: 'naver', price,
      change, changePct: num(d.fluctuationsRatio),
      prevClose: change !== null ? price - change : null,
      volume: num(d.accumulatedTradingVolume),
      value: num(d.accumulatedTradingValue), // 백만원 단위
      state: d.marketStatus || null,
      name: d.stockName || null,
    };
  });
}

// 네이버 종목 기본 지표 (PER/PBR/시총 등)
export async function naverIntegration(code6) {
  return cached(`naverInt:${code6}`, 1800_000, async () => {
    const j = await getJson(`https://m.stock.naver.com/api/stock/${code6}/integration`,
      { headers: { Referer: 'https://m.stock.naver.com/' } });
    if (!j?.totalInfos) return null;
    const map = {};
    for (const it of j.totalInfos) if (it.code) map[it.code] = it.value;
    // 값에 "배"/"원"/"%" 접미사가 붙어 있음 → 숫자만 추출
    const numK = (v) => {
      if (v === null || v === undefined) return null;
      const m = String(v).replace(/,/g, '').match(/-?\d+(\.\d+)?/);
      return m ? Number(m[0]) : null;
    };
    return {
      raw: map,
      marketCap: map.marketValue || null,      // "1,272조 5,177억" 같은 문자열 그대로
      per: numK(map.per), forwardPer: numK(map.cnsPer),
      eps: numK(map.eps), pbr: numK(map.pbr), bps: numK(map.bps),
      dividendYield: numK(map.dividendYieldRatio),
      foreignRatio: numK(map.foreignRate),
      high52: numK(map.highPriceOf52Weeks), low52: numK(map.lowPriceOf52Weeks),
      industry: j.industryName || null,
    };
  });
}

// ---------- 야후: 재무 요약 (crumb 필요 — 실패해도 무방) ----------
let yahooCrumbState = null; // {cookie, crumb, ts}
async function yahooCrumb() {
  if (yahooCrumbState && Date.now() - yahooCrumbState.ts < 3600_000) return yahooCrumbState;
  try {
    const r1 = await fetch('https://fc.yahoo.com/', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000), redirect: 'manual' });
    const cookie = (r1.headers.get('set-cookie') || '').split(';')[0];
    if (!cookie) return null;
    const r2 = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb',
      { headers: { 'User-Agent': UA, Cookie: cookie }, signal: AbortSignal.timeout(8000) });
    const crumb = (await r2.text()).trim();
    if (!crumb || crumb.length > 30) return null;
    yahooCrumbState = { cookie, crumb, ts: Date.now() };
    return yahooCrumbState;
  } catch { return null; }
}

export async function yahooFundamentals(symbol) {
  return cached(`fund:${symbol}`, 3600_000, async () => {
    const cs = await yahooCrumb();
    if (!cs) return null;
    const modules = 'summaryDetail,defaultKeyStatistics,financialData';
    const j = await getJson(
      `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules}&crumb=${encodeURIComponent(cs.crumb)}`,
      { headers: { Cookie: cs.cookie } });
    const r = j?.quoteSummary?.result?.[0];
    if (!r) return null;
    const g = (obj, key) => obj?.[key]?.raw ?? null;
    const sd = r.summaryDetail || {}, ks = r.defaultKeyStatistics || {}, fd = r.financialData || {};
    return {
      marketCapRaw: g(sd, 'marketCap'),
      per: g(sd, 'trailingPE'), forwardPer: g(ks, 'forwardPE'), pbr: g(ks, 'priceToBook'),
      eps: g(ks, 'trailingEps'), beta: g(sd, 'beta'),
      dividendYield: sd.dividendYield?.raw ? sd.dividendYield.raw * 100 : null,
      revenueGrowth: fd.revenueGrowth?.raw ? fd.revenueGrowth.raw * 100 : null,
      earningsGrowth: fd.earningsGrowth?.raw ? fd.earningsGrowth.raw * 100 : null,
      profitMargin: fd.profitMargins?.raw ? fd.profitMargins.raw * 100 : null,
      targetMean: g(fd, 'targetMeanPrice'), recommendation: fd.recommendationKey || null,
      debtToEquity: g(fd, 'debtToEquity'),
    };
  });
}

// ---------- 바이낸스 ----------
export async function binanceTicker(symbol) {
  return cached(`bn24:${symbol}`, 10_000, async () => {
    const j = await getJson(`https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol}`);
    if (!j?.lastPrice) return null;
    return {
      source: 'binance-spot', price: num(j.lastPrice), changePct: num(j.priceChangePercent),
      high: num(j.highPrice), low: num(j.lowPrice), volume: num(j.volume), quoteVolume: num(j.quoteVolume),
    };
  });
}

export async function binanceFunding(symbol) {
  return cached(`bnFund:${symbol}`, 60_000, async () => {
    const j = await getJson(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${symbol}`);
    if (!j?.markPrice) return null;
    return { markPrice: num(j.markPrice), fundingRate: num(j.lastFundingRate) * 100, nextFundingTime: j.nextFundingTime };
  });
}

export async function binanceKlines(symbol, interval, limit = 200) {
  return cached(`bnK:${symbol}:${interval}:${limit}`, interval === '1d' ? 300_000 : 45_000, async () => {
    const j = await getJson(`https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`);
    if (!Array.isArray(j)) return null;
    return j.map(k => ({ t: k[0], o: num(k[1]), h: num(k[2]), l: num(k[3]), c: num(k[4]), v: num(k[5]) }));
  });
}

// ---------- 바이비트 / 게이트 (해외 파생 전광판용 — 없으면 null) ----------
export async function bybitLinear(symbol) {
  return cached(`bybit:${symbol}`, 30_000, async () => {
    const j = await getJson(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${symbol}`);
    const t = j?.result?.list?.[0];
    if (!t?.lastPrice) return null;
    return { price: num(t.lastPrice), changePct: num(t.price24hPcnt) * 100, fundingRate: num(t.fundingRate) * 100, openInterest: num(t.openInterest) };
  });
}

export async function gateFutures(contract) {
  return cached(`gate:${contract}`, 30_000, async () => {
    const j = await getJson(`https://api.gateio.ws/api/v4/futures/usdt/tickers?contract=${contract}`);
    const t = Array.isArray(j) ? j[0] : null;
    if (!t?.last) return null;
    return { price: num(t.last), changePct: num(t.change_percentage), fundingRate: num(t.funding_rate) * 100 };
  });
}

// ---------- 환율 ----------
export async function usdKrw() {
  const q = await cached('fx:usdkrw', 60_000, () => yahooQuote('KRW=X'));
  return q?.price ?? null;
}

// ---------- 공포탐욕(크립토) ----------
export async function cryptoFearGreed() {
  return cached('fng', 1800_000, async () => {
    const j = await getJson('https://api.alternative.me/fng/?limit=1');
    const d = j?.data?.[0];
    if (!d) return null;
    return { value: num(d.value), label: d.value_classification };
  });
}

// ---------- 통합: 시세 ----------
export async function unifiedQuote(symbol) {
  const type = classify(symbol);
  if (type === 'crypto') {
    const b = toBinanceSymbol(symbol);
    const [t, f] = await Promise.all([binanceTicker(b), binanceFunding(b)]);
    if (!t) { // 바이낸스 실패 → 야후 백업
      const yq = await yahooQuote(toYahooCrypto(symbol));
      return yq ? { ...yq, type } : null;
    }
    return {
      source: 'binance', symbol: b, name: b.replace('USDT', '/USDT'),
      price: t.price, changePct: t.changePct, change: null, prevClose: null,
      dayHigh: t.high, dayLow: t.low, volume: t.volume, quoteVolume: t.quoteVolume,
      currency: 'USD', exchange: 'Binance', type,
      funding: f?.fundingRate ?? null, markPrice: f?.markPrice ?? null,
    };
  }
  if (type === 'krx') {
    const code = symbol.slice(0, 6);
    const [nv, yq] = await Promise.all([naverQuote(code), yahooQuote(symbol)]);
    if (!nv && !yq) return null;
    return {
      source: nv ? 'naver+yahoo' : 'yahoo', symbol,
      name: nv?.name || yq?.name || symbol,
      price: nv?.price ?? yq?.price, prevClose: nv?.prevClose ?? yq?.prevClose,
      change: nv?.change ?? yq?.change, changePct: nv?.changePct ?? yq?.changePct,
      currency: 'KRW', exchange: symbol.endsWith('.KQ') ? 'KOSDAQ' : 'KOSPI',
      dayHigh: yq?.dayHigh, dayLow: yq?.dayLow,
      volume: nv?.volume ?? yq?.volume, tradingValueM: nv?.value ?? null,
      high52: yq?.high52, low52: yq?.low52, marketState: nv?.state || yq?.marketState, type,
    };
  }
  const yq = await yahooQuote(symbol);
  return yq ? { ...yq, type } : null;
}

// ---------- 통합: 캔들 ----------
export async function unifiedCandles(symbol, kind) {
  const type = classify(symbol);
  if (type === 'crypto') {
    const b = toBinanceSymbol(symbol);
    const map = { daily: ['1d', 260], h1: ['1h', 200], m5: ['5m', 200], m1: ['1m', 180], m15: ['15m', 200] };
    const [iv, limit] = map[kind] || map.daily;
    const ks = await binanceKlines(b, iv, limit);
    if (ks) return ks;
    const ymap = { daily: ['1y', '1d'], h1: ['1mo', '1h'], m5: ['5d', '5m'], m1: ['1d', '1m'], m15: ['5d', '15m'] };
    const [range, interval] = ymap[kind] || ymap.daily;
    return (await yahooChart(toYahooCrypto(symbol), range, interval))?.candles ?? null;
  }
  const ymap = { daily: ['1y', '1d'], h1: ['1mo', '1h'], m5: ['5d', '5m'], m1: ['1d', '1m'], m15: ['5d', '15m'] };
  const [range, interval] = ymap[kind] || ymap.daily;
  return (await yahooChart(symbol, range, interval))?.candles ?? null;
}

// ---------- 멀티 거래소 전광판 ----------
// KRX 종목: 국내 현물 + (있으면) 해외 토큰주식 무기한선물 + 괴리율
// 크립토: 바이낸스 현물/선물 + 바이비트 + 게이트
// 미국 주식: 현물 + (있으면) 토큰주식 선물
const XSTOCK_HINTS = {
  '000660.KS': ['SKHYNIXUSDT', 'SKHYNIX_USDT'],
  '005930.KS': ['SAMSUNGUSDT', 'SAMSUNG_USDT'],
};
export async function exchangeBoard(symbol, quote) {
  const type = classify(symbol);
  const rows = [];
  const fx = await usdKrw();
  if (type === 'krx') {
    rows.push({ label: `KRX 현물 (${quote?.exchange || 'KRX'})`, price: quote?.price ?? null, changePct: quote?.changePct ?? null, currency: 'KRW', note: '네이버 실시간' });
    rows.push({ label: '환율 USD/KRW', price: fx, changePct: null, currency: 'KRW', note: '야후' });
    const hints = XSTOCK_HINTS[symbol] || [];
    let perpUsd = null;
    if (hints.length) {
      const [by, gt] = await Promise.all([bybitLinear(hints[0]), gateFutures(hints[1])]);
      if (by) { rows.push({ label: `바이비트 ${hints[0]} 무기한`, price: by.price, changePct: by.changePct, currency: 'USD', note: `펀딩 ${fmtPct(by.fundingRate)}` }); perpUsd = perpUsd ?? by.price; }
      else rows.push({ label: `바이비트 ${hints[0]}`, price: null, changePct: null, currency: 'USD', note: '미상장/조회 불가' });
      if (gt) { rows.push({ label: `게이트 ${hints[1]} 무기한`, price: gt.price, changePct: gt.changePct, currency: 'USD', note: `펀딩 ${fmtPct(gt.fundingRate)}` }); perpUsd = perpUsd ?? gt.price; }
      else rows.push({ label: `게이트 ${hints[1]}`, price: null, changePct: null, currency: 'USD', note: '미상장/조회 불가' });
      if (perpUsd && fx && quote?.price) {
        const perpKrw = perpUsd * fx;
        const gapPct = ((perpKrw - quote.price) / quote.price) * 100;
        rows.push({ label: '선물↔KRX 괴리', price: perpKrw, changePct: gapPct, currency: 'KRW', note: '선물 원화 환산 vs KRX', isGap: true });
      }
    }
    return rows;
  }
  if (type === 'crypto') {
    const b = toBinanceSymbol(symbol);
    const [spot, fund, by, gt] = await Promise.all([
      binanceTicker(b), binanceFunding(b), bybitLinear(b), gateFutures(b.replace('USDT', '_USDT')),
    ]);
    if (spot) rows.push({ label: '바이낸스 현물', price: spot.price, changePct: spot.changePct, currency: 'USD', note: `24h 거래대금 $${fmtBig(spot.quoteVolume)}` });
    if (fund) rows.push({ label: '바이낸스 무기한(마크)', price: fund.markPrice, changePct: null, currency: 'USD', note: `펀딩 ${fmtPct(fund.fundingRate)}` });
    if (by) rows.push({ label: '바이비트 무기한', price: by.price, changePct: by.changePct, currency: 'USD', note: `펀딩 ${fmtPct(by.fundingRate)}` });
    if (gt) rows.push({ label: '게이트 무기한', price: gt.price, changePct: gt.changePct, currency: 'USD', note: `펀딩 ${fmtPct(gt.fundingRate)}` });
    if (fx && spot) rows.push({ label: '원화 환산(김프 미반영)', price: spot.price * fx, changePct: null, currency: 'KRW', note: `환율 ${fx?.toFixed(1)}` });
    return rows;
  }
  // 미국 주식/지수
  rows.push({ label: `${quote?.exchange || '미국'} 현물`, price: quote?.price ?? null, changePct: quote?.changePct ?? null, currency: quote?.currency || 'USD', note: '야후' });
  if (fx && quote?.price && quote?.currency === 'USD') {
    rows.push({ label: '원화 환산', price: quote.price * fx, changePct: null, currency: 'KRW', note: `환율 ${fx.toFixed(1)}` });
  }
  return rows;
}

// ---------- 매크로 요약 ----------
export async function macroSnapshot() {
  return cached('macro', 120_000, async () => {
    const symbols = [
      ['^KS11', '코스피'], ['^IXIC', '나스닥'], ['^GSPC', 'S&P500'],
      ['KRW=X', '달러/원'], ['^VIX', 'VIX'], ['^TNX', '미10년물'],
    ];
    const out = [];
    const rs = await Promise.all(symbols.map(([s]) => yahooQuote(s)));
    rs.forEach((q, i) => { if (q) out.push({ label: symbols[i][1], price: q.price, changePct: q.changePct }); });
    return out;
  });
}

// ---------- 하단 티커 테이프 ----------
export async function tape() {
  return cached('tape', 45_000, async () => {
    const ySyms = [['^KS11', 'KOSPI'], ['^KQ11', 'KOSDAQ'], ['^IXIC', 'NASDAQ'], ['KRW=X', 'USD/KRW'],
      ['005930.KS', '삼성전자'], ['000660.KS', 'SK하이닉스'], ['NVDA', 'NVDA'], ['TSLA', 'TSLA'],
      ['MSFT', 'MSFT'], ['AAPL', 'AAPL'], ['PLTR', 'PLTR']];
    const [ys, btc, eth, sol, xrp] = await Promise.all([
      Promise.all(ySyms.map(([s]) => yahooQuote(s))),
      binanceTicker('BTCUSDT'), binanceTicker('ETHUSDT'), binanceTicker('SOLUSDT'), binanceTicker('XRPUSDT'),
    ]);
    const items = [];
    ys.forEach((q, i) => { if (q) items.push({ label: ySyms[i][1], price: q.price, changePct: q.changePct, currency: q.currency }); });
    for (const [label, t] of [['BTC', btc], ['ETH', eth], ['SOL', sol], ['XRP', xrp]]) {
      if (t) items.push({ label, price: t.price, changePct: t.changePct, currency: 'USD' });
    }
    return items;
  });
}

function fmtPct(v) { return v === null || v === undefined ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(4)}%`; }
function fmtBig(v) {
  if (v === null || v === undefined) return '—';
  if (v >= 1e9) return (v / 1e9).toFixed(1) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  return String(Math.round(v));
}
