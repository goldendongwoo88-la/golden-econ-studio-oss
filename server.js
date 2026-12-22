// 골든 이코노미 스튜디오 — 로컬 서버 (포트 8488)
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { getSettings, saveSettings, maskKey, MODELS, VOICES, OUT_DIR, BGM_DIR, assertBudget, addSpend, todaySpendUsd } from './src/config.js';
import * as MD from './src/marketData.js';
import { marketWire } from './src/news.js';
import { makeClient, suggestTopics, writeScript, newUsage, koError, FORMATS } from './src/script.js';
import { renderVideo } from './src/render.js';
import { legalCheck } from './src/legal.js';
import { reviewRetention } from './src/reviewRetention.js';
import * as Revenue from './src/revenue.js';
import fs from 'node:fs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '80mb' })); // 슬라이드 PNG(base64) 수신
app.use(express.static(path.join(HERE, 'public')));

const PORT = Number(process.env.PORT || 8488);
const HOST = process.env.HOST || '127.0.0.1';

function listBgms() {
  try {
    fs.mkdirSync(BGM_DIR, { recursive: true });
    return fs.readdirSync(BGM_DIR).filter(f => /\.(mp3|wav|m4a|aac|ogg)$/i.test(f)).sort();
  } catch { return []; }
}
function settingsPayload(s) {
  return {
    model: s.model, voice: s.voice, rate: s.rate, channel: s.channel, tone: s.tone || 'friend',
    motion: s.motion !== false, burnSubs: s.burnSubs !== false, bgm: s.bgm || '', bgmVol: s.bgmVol,
    dailyBudgetUsd: Number(s.dailyBudgetUsd) || 1.0, todaySpendUsd: todaySpendUsd(),
    apiKeyMasked: maskKey(s.apiKey), hasKey: !!s.apiKey,
  };
}

app.get('/api/health', (req, res) => {
  const s = getSettings();
  res.json({
    ok: true, hasKey: !!s.apiKey, model: s.model, voice: s.voice, channel: s.channel,
    models: Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label })),
    voices: Object.entries(VOICES).map(([id, label]) => ({ id, label })),
    outDir: OUT_DIR, bgms: listBgms(), bgmDir: BGM_DIR,
  });
});
app.get('/api/settings', (req, res) => {
  res.json(settingsPayload(getSettings()));
});
app.post('/api/settings', (req, res) => {
  try { res.json({ ok: true, ...settingsPayload(saveSettings(req.body || {})) }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

// ── 오늘 시장 브리핑 (주제·대본의 사실 기반) ──
async function buildMarketBrief(extraSymbols = []) {
  const L = [];
  const [macro, wire, tape] = await Promise.all([
    MD.macroSnapshot().catch(() => []),
    marketWire(10).catch(() => []),
    MD.tape().catch(() => []),
  ]);
  if (macro?.length) L.push('[매크로] ' + macro.map(m => `${m.label} ${m.price ? Number(m.price).toLocaleString() : '—'} (${m.changePct >= 0 ? '+' : ''}${(m.changePct ?? 0).toFixed(2)}%)`).join(' · '));
  if (tape?.length) L.push('[주요 시세] ' + tape.map(t => `${t.label} ${Number(t.price).toLocaleString()}(${t.changePct >= 0 ? '+' : ''}${(t.changePct ?? 0).toFixed(2)}%)`).join(' · '));
  for (const sym of extraSymbols.slice(0, 4)) {
    const q = await MD.unifiedQuote(sym).catch(() => null);
    if (q) L.push(`[종목 ${q.name}] ${sym} 현재가 ${Number(q.price).toLocaleString()} ${q.currency} (${q.changePct >= 0 ? '+' : ''}${(q.changePct ?? 0).toFixed(2)}%) 52주 ${q.low52 ? Number(q.low52).toLocaleString() : '—'}~${q.high52 ? Number(q.high52).toLocaleString() : '—'}`);
  }
  if (wire?.length) {
    L.push('[오늘 헤드라인]');
    wire.slice(0, 8).forEach(w => L.push(`- ${w.title}${w.source ? ` (${w.source})` : ''}`));
  }
  L.push(`[기준 시각] ${new Date().toLocaleString('ko-KR')}`);
  return L.join('\n');
}

app.get('/api/brief', async (req, res) => {
  try { res.json({ ok: true, brief: await buildMarketBrief() }); }
  catch (e) { res.json({ ok: false, error: e.message }); }
});

app.post('/api/topics', async (req, res) => {
  const client = makeClient();
  if (!client) return res.json({ ok: false, needKey: true, error: '주제 추천은 AI 키가 필요합니다 (설정⚙).' });
  const usage = newUsage();
  try {
    assertBudget(0.05);
    const brief = req.body?.brief || await buildMarketBrief();
    const topics = await suggestTopics(client, { marketBrief: brief }, usage);
    addSpend(usage.costUsd);
    res.json({ ok: true, topics, brief, usage });
  } catch (e) { res.json({ ok: false, error: koError(e), usage }); }
});

app.get('/api/formats', (req, res) => {
  res.json({ ok: true, formats: Object.entries(FORMATS).map(([id, f]) => ({ id, label: f.label })) });
});

app.post('/api/script', async (req, res) => {
  const client = makeClient();
  if (!client) return res.json({ ok: false, needKey: true, error: '대본 작성은 AI 키가 필요합니다 (설정⚙).' });
  const usage = newUsage();
  try {
    assertBudget(0.12);
    const { topic, angle, minutes, symbols, lane } = req.body || {};
    const s = getSettings();
    const brief = await buildMarketBrief(symbols || []);
    const script = await writeScript(client, { topic, angle, marketBrief: brief, minutes, lane: lane || 'breaking', tone: s.tone }, usage);
    addSpend(usage.costUsd);
    const legal = legalCheck({ title: script?.videoTitle || '', body: (script?.scenes || []).map(x => x.narration).join('\n'), kind: 'invest' });
    const retention = reviewRetention(script);
    res.json({ ok: true, script, legal, retention, usage });
  } catch (e) { res.json({ ok: false, error: koError(e), usage }); }
});

// 유지율 검수 재실행 (대본을 손본 뒤 다시 확인)
app.post('/api/review-retention', (req, res) => {
  try { res.json({ ok: true, retention: reviewRetention(req.body?.script || {}) }); }
  catch (e) { res.json({ ok: false, error: e.message }); }
});

// 차트 슬라이드용 캔들
app.get('/api/candles', async (req, res) => {
  const symbol = String(req.query.symbol || '');
  const c = await MD.unifiedCandles(symbol, String(req.query.kind || 'daily')).catch(() => null);
  const q = await MD.unifiedQuote(symbol).catch(() => null);
  res.json(c ? { ok: true, candles: c.slice(-140), name: q?.name || symbol, price: q?.price, changePct: q?.changePct } : { ok: false });
});

// ── 렌더 (SSE) ──
let rendering = false;
app.post('/api/render', async (req, res) => {
  if (rendering) return res.status(429).json({ error: '이미 렌더링 중입니다.' });
  const { scenes, meta, aspect } = req.body || {};
  if (!scenes?.length) return res.status(400).json({ error: '장면이 없습니다.' });
  rendering = true;
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (o) => { try { res.write(`data: ${JSON.stringify(o)}\n\n`); } catch {} };
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 15000);
  try {
    const result = await renderVideo({
      scenes, meta, aspect: aspect || '16:9',
      onProgress: (i, total, label) => send({ type: 'progress', i, total, label }),
    });
    // 수익화 데스크: 렌더 완료 즉시 업로드 장부에 자동 기록
    try { Revenue.addUpload({ title: meta?.videoTitle, file: result.mp4, durationSec: result.durationSec, kind: 'longform' }); } catch {}
    send({ type: 'done', result });
  } catch (e) {
    console.error('[render]', e);
    send({ type: 'error', message: e.message });
  } finally {
    clearInterval(ping);
    rendering = false;
    try { res.end(); } catch {}
  }
});

// ── 수익화 데스크 (업로드 장부 + YPP 트래커) ──
app.get('/api/revenue', (req, res) => {
  try { res.json({ ok: true, uploads: Revenue.listUploads(), stats: Revenue.uploadStats(), ypp: Revenue.yppStatus() }); }
  catch (e) { res.json({ ok: false, error: e.message }); }
});
app.post('/api/revenue/upload', (req, res) => {
  try { res.json({ ok: true, row: Revenue.addUpload(req.body || {}) }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/revenue/upload/:id', (req, res) => {
  try { res.json({ ok: true, row: Revenue.updateUpload(req.params.id, req.body || {}) }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/revenue/ypp', (req, res) => {
  try { res.json({ ok: true, ypp: Revenue.setYpp(req.body || {}) }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

// 결과 목록 + 폴더 열기
app.get('/api/outputs', (req, res) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const rows = fs.readdirSync(OUT_DIR).filter(f => f.endsWith('.mp4')).map(f => {
    const st = fs.statSync(path.join(OUT_DIR, f));
    return { file: f, sizeMb: +(st.size / 1e6).toFixed(1), ts: st.mtimeMs };
  }).sort((a, b) => b.ts - a.ts);
  res.json({ ok: true, outputs: rows, dir: OUT_DIR });
});
app.post('/api/open-folder', (req, res) => {
  spawn('explorer', [OUT_DIR], { windowsHide: false, detached: true });
  res.json({ ok: true });
});

app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ◆ 골든 이코노미 스튜디오 가동 ◆');
  console.log(`  브라우저에서 열기 → http://localhost:${PORT}`);
  console.log('');
});
