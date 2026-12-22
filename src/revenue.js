// 수익화 데스크 — 업로드 장부 + YPP(유튜브 파트너 프로그램) 트래커
// 원칙은 트레이딩 플로어 장부와 동일: 전수 기록, 숫자는 코드가 계산, 표본이 쌓여야 통계로 취급.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const FILE = path.join(DATA_DIR, 'revenue.json');
function load() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { uploads: [], ypp: [] }; } }
function save(d) { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d, null, 2), 'utf8'); }

// 제목 유형 자동 분류 (통계용 러프 룰 — 어떤 제목이 조회수가 나오는지 데이터로 보기 위함)
export function titleType(title) {
  const t = String(title || '');
  const hasNum = /\d/.test(t);
  const contrast = /(는데|인데|지만|근데|vs|VS)/.test(t);
  if (/\?$|까\?|일까|없을까|할까|왜 /.test(t)) return '질문형';
  if (contrast && hasNum) return '대비+숫자';
  if (contrast) return '대비형';
  if (hasNum) return '숫자형';
  return '평서형';
}

export function addUpload({ title, file, durationSec, kind }) {
  const d = load();
  const row = {
    id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    ts: Date.now(),
    title: String(title || '').slice(0, 120),
    type: titleType(title),
    file: file ? path.basename(String(file)) : null,
    durationSec: Number(durationSec) || null,
    kind: kind || 'longform',
    uploaded: false,          // 유튜브에 실제 올렸는지 (수동 체크)
    views: null, likes: null, comments: null,
    updatedAt: null,
  };
  d.uploads.unshift(row);
  d.uploads = d.uploads.slice(0, 500);
  save(d);
  return row;
}

export function updateUpload(id, patch) {
  const d = load();
  const row = d.uploads.find(r => r.id === id);
  if (!row) throw new Error('해당 기록이 없습니다.');
  for (const k of ['views', 'likes', 'comments']) {
    if (patch[k] !== undefined && patch[k] !== null && patch[k] !== '') row[k] = Math.max(0, Number(patch[k]) || 0);
  }
  if (typeof patch.uploaded === 'boolean') row.uploaded = patch.uploaded;
  if (typeof patch.title === 'string' && patch.title.trim()) { row.title = patch.title.trim().slice(0, 120); row.type = titleType(row.title); }
  row.updatedAt = Date.now();
  save(d);
  return row;
}

export function listUploads() { return load().uploads; }

export function uploadStats() {
  const rows = load().uploads.filter(r => r.views !== null);
  const byType = {};
  for (const r of rows) {
    (byType[r.type] = byType[r.type] || []).push(r.views);
  }
  const stats = Object.entries(byType).map(([type, vs]) => ({
    type, count: vs.length,
    avgViews: Math.round(vs.reduce((a, b) => a + b, 0) / vs.length),
  })).sort((a, b) => b.avgViews - a.avgViews);
  return { withViews: rows.length, total: load().uploads.length, byType: stats, enoughSample: rows.length >= 10 };
}

// ── YPP 트래커 ──
// 현행(~2027-01-31): 구독 1,000 + (12개월 시청 4,000시간 또는 90일 쇼츠 1,000만)
// 2027-02-01부터: 시청 8,000시간 또는 쇼츠 2,000만 (구독 1,000 유지)
const DEADLINE = new Date('2027-02-01T00:00:00+09:00').getTime();

export function setYpp({ subs, watchHours, shortsViews }) {
  const d = load();
  d.ypp.unshift({
    ts: Date.now(),
    subs: Math.max(0, Number(subs) || 0),
    watchHours: Math.max(0, Number(watchHours) || 0),
    shortsViews: Math.max(0, Number(shortsViews) || 0),
  });
  d.ypp = d.ypp.slice(0, 120);
  save(d);
  return yppStatus();
}

export function yppStatus() {
  const d = load();
  const cur = d.ypp[0] || null;
  const daysLeft = Math.max(0, Math.ceil((DEADLINE - Date.now()) / 86400_000));
  const weeksLeft = Math.max(1, daysLeft / 7);
  const out = {
    current: cur, history: d.ypp.slice(0, 12), daysLeft,
    req: { now: { subs: 1000, watchHours: 4000, shortsViews: 10_000_000 }, after: { subs: 1000, watchHours: 8000, shortsViews: 20_000_000 } },
  };
  if (cur) {
    out.progress = {
      subs: Math.min(100, Math.round(cur.subs / 1000 * 100)),
      watchHours: Math.min(100, Math.round(cur.watchHours / 4000 * 100)),
      shortsViews: Math.min(100, Math.round(cur.shortsViews / 10_000_000 * 100)),
    };
    out.pace = {
      // 지금 기준(4,000시간)으로 시한 내 통과하려면 주당 얼마나 필요한가
      watchHoursPerWeek: cur.watchHours >= 4000 ? 0 : +((4000 - cur.watchHours) / weeksLeft).toFixed(1),
      subsPerWeek: cur.subs >= 1000 ? 0 : +((1000 - cur.subs) / weeksLeft).toFixed(1),
    };
    // 직전 기록 대비 증감
    const prev = d.ypp[1];
    if (prev) {
      out.delta = {
        subs: cur.subs - prev.subs,
        watchHours: +(cur.watchHours - prev.watchHours).toFixed(1),
        days: Math.max(1, Math.round((cur.ts - prev.ts) / 86400_000)),
      };
    }
  }
  return out;
}
