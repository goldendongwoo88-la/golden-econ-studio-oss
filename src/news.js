// 뉴스·속보 수집 — 구글뉴스 RSS(무키) + 트루스소셜(트럼프) 베스트에포트
// 원칙: 제목·출처·시간·링크만 사용. 기사 본문은 가져오지 않는다(저작권).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';

const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < ttlMs) return hit.value;
  const value = await fn();
  if (value) cache.set(key, { ts: Date.now(), value });
  return value;
}

async function fetchText(url, timeout = 9000) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (e) {
    console.warn(`[news] ${url.slice(0, 80)} → ${e.message}`);
    return null;
  }
}

function decodeEntities(s) {
  return (s || '')
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, '').trim();
}

function parseRssItems(xml, max = 12) {
  if (!xml) return [];
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/g) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/g) || [];
  for (const b of blocks.slice(0, max)) {
    const pick = (tag) => {
      const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      return m ? decodeEntities(m[1]) : null;
    };
    const linkAttr = b.match(/<link[^>]*href="([^"]+)"/);
    const title = pick('title');
    if (!title) continue;
    items.push({
      title,
      link: pick('link') || (linkAttr ? linkAttr[1] : null),
      source: pick('source') || null,
      pubDate: pick('pubDate') || pick('published') || pick('updated') || null,
      ts: Date.parse(pick('pubDate') || pick('published') || pick('updated') || '') || null,
    });
  }
  return items;
}

// 종목 뉴스 (한글명 + 심볼 병행 검색)
export async function stockNews(nameKo, symbol, max = 10) {
  const q = /[가-힣]/.test(nameKo || '') ? nameKo : (nameKo || symbol);
  return cached(`news:${q}`, 300_000, async () => {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' 주가 OR 실적 OR 전망')}&hl=ko&gl=KR&ceid=KR:ko`;
    let items = parseRssItems(await fetchText(url), max);
    if (!items.length && /^[A-Z]+$/.test(symbol || '')) {
      const url2 = `https://news.google.com/rss/search?q=${encodeURIComponent(symbol + ' stock')}&hl=en-US&gl=US&ceid=US:en`;
      items = parseRssItems(await fetchText(url2), max);
    }
    return items;
  });
}

// 코인니스식 시장 속보 피드 (증시 전반 — 제목만)
export async function marketWire(max = 14) {
  return cached('wire', 120_000, async () => {
    const feeds = [
      `https://news.google.com/rss/search?q=${encodeURIComponent('증시 OR 코스피 OR 반도체 OR 연준 when:1d')}&hl=ko&gl=KR&ceid=KR:ko`,
      `https://news.google.com/rss/search?q=${encodeURIComponent('비트코인 OR 나스닥 when:1d')}&hl=ko&gl=KR&ceid=KR:ko`,
    ];
    const results = await Promise.all(feeds.map(u => fetchText(u)));
    const all = results.flatMap(x => parseRssItems(x, 10));
    const seen = new Set();
    const dedup = [];
    for (const it of all) {
      const k = it.title.slice(0, 30);
      if (seen.has(k)) continue;
      seen.add(k); dedup.push(it);
    }
    dedup.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return dedup.slice(0, max);
  });
}

// 트루스소셜(트럼프) — 공개 아카이브 RSS 베스트에포트. 실패하면 null → 화면에 "조회 불가"
export async function truthSocial(max = 5) {
  return cached('truth', 300_000, async () => {
    for (const url of ['https://trumpstruth.org/feed', 'https://www.trumpstruth.org/feed']) {
      const xml = await fetchText(url, 8000);
      if (xml) {
        const items = parseRssItems(xml, max).map(it => ({
          ...it,
          title: it.title.length > 140 ? it.title.slice(0, 140) + '…' : it.title,
        }));
        if (items.length) return items;
      }
    }
    return null;
  });
}

// 제목 기반 간이 감성 (한/영 키워드)
const POS = ['급등', '상승', '호재', '수주', '돌파', '최대', '역대급', '상향', '신고가', '흑자', '개선', '호실적', '기대',
  'surge', 'soar', 'beat', 'record', 'upgrade', 'rally', 'jump', 'growth', 'buy'];
const NEG = ['급락', '하락', '악재', '우려', '하향', '적자', '소송', '규제', '충격', '경고', '리스크', '부진', '쇼크', '조사',
  'plunge', 'drop', 'miss', 'downgrade', 'lawsuit', 'risk', 'fall', 'crash', 'sell-off', 'probe'];

export function newsSentiment(items) {
  if (!items || !items.length) return null;
  let pos = 0, neg = 0;
  for (const it of items) {
    const t = it.title.toLowerCase();
    const p = POS.some(w => t.includes(w));
    const n = NEG.some(w => t.includes(w));
    if (p && !n) pos++;
    else if (n && !p) neg++;
  }
  const denom = Math.max(items.length, 1);
  return { pos, neg, total: items.length, score: (pos - neg) / denom }; // -1 ~ +1
}
