// 설정 — golden-econ-studio
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const WORK_DIR = path.join(DATA_DIR, 'work');
export const OUT_DIR = path.join(ROOT, 'output');
export const BGM_DIR = path.join(ROOT, 'assets', 'bgm');
export const FILE_PREFIX = 'econ'; // 결과 파일 접두어 (쇼츠 앱 사본은 'shorts')
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* */ }

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export const MODELS = {
  'claude-sonnet-5': { label: 'Sonnet 5 (기본 · 절약 — 대본 1건 ~$0.1)', inPerM: 3.0, outPerM: 15.0 },
  'claude-opus-5':   { label: 'Opus 5 (최고 품질 — 비용 ~2배, 대본 1건 ~$0.2)', inPerM: 5.0, outPerM: 25.0 },
};
export const DEFAULT_MODEL = 'claude-sonnet-5';

export const VOICES = {
  'ko-KR-InJoonNeural': '인준 (남성 · 차분한 해설)',
  'ko-KR-SunHiNeural': '선희 (여성 · 밝은 톤)',
  'ko-KR-HyunsuMultilingualNeural': '현수 (남성 · 멀티링구얼)',
};

const DEFAULTS = {
  model: DEFAULT_MODEL, apiKey: '', voice: 'ko-KR-InJoonNeural', rate: '+0%', channel: '골든 이코노미',
  tone: 'friend',    // 'friend' = 반말 해설체(실측 유지율 스타일) | 'anchor' = 뉴스 존댓말
  motion: true,      // 켄번즈 모션 (슬라이드가 천천히 줌)
  burnSubs: true,    // 자막을 영상에 직접 굽기 (유지율↑)
  bgm: '',           // assets/bgm 폴더의 파일명 ('' = 없음)
  bgmVol: 0.08,      // BGM 볼륨 (내레이션 대비 저볼륨)
  dailyBudgetUsd: 1.0, // 하루 AI 예산(달러) — 초과 시 호출 차단
};

function readJsonSafe(f, fb) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fb; } }
export function getSettings() {
  const s = { ...DEFAULTS, ...readJsonSafe(SETTINGS_FILE, {}) };
  if (!s.apiKey && process.env.ANTHROPIC_API_KEY) s.apiKey = process.env.ANTHROPIC_API_KEY.trim();
  if (!MODELS[s.model]) s.model = DEFAULT_MODEL;
  if (!VOICES[s.voice]) s.voice = DEFAULTS.voice;
  return s;
}
export function saveSettings(patch) {
  const saved = readJsonSafe(SETTINGS_FILE, {});
  const next = { ...saved };
  for (const k of ['model', 'voice', 'rate', 'channel', 'bgmVol', 'tone', 'dailyBudgetUsd']) if (patch[k] !== undefined && patch[k] !== null && patch[k] !== '') next[k] = patch[k];
  for (const k of ['motion', 'burnSubs']) if (typeof patch[k] === 'boolean') next[k] = patch[k];
  if (typeof patch.bgm === 'string') next.bgm = path.basename(patch.bgm); // ''이면 BGM 없음
  if (typeof patch.apiKey === 'string' && patch.apiKey.length > 0) next.apiKey = patch.apiKey === '__CLEAR__' ? '' : patch.apiKey.trim();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return getSettings();
}
export function maskKey(k) { return !k ? '' : k.length <= 12 ? k.slice(0, 3) + '***' : k.slice(0, 10) + '…' + k.slice(-4); }

// ── 일일 AI 예산 가드 — 자정(로컬) 리셋, 초과 시 호출 차단 ──
const SPEND_FILE = path.join(DATA_DIR, 'spend.json');
function todayStr() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function loadSpend() {
  try { const j = JSON.parse(fs.readFileSync(SPEND_FILE, 'utf8')); if (j.date === todayStr()) return j; } catch {}
  return { date: todayStr(), usd: 0 };
}
export function todaySpendUsd() { return +(loadSpend().usd || 0).toFixed(4); }
export function addSpend(usd) {
  const s = loadSpend();
  s.usd = +((s.usd || 0) + (Number(usd) || 0)).toFixed(4);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SPEND_FILE, JSON.stringify(s), 'utf8');
  return s.usd;
}
export function assertBudget(estUsd = 0.05) {
  const limit = Number(getSettings().dailyBudgetUsd) || 1.0;
  const spent = todaySpendUsd();
  if (spent + estUsd > limit) {
    throw new Error(`오늘 AI 예산($${limit}) 한도 — 현재 $${spent.toFixed(2)} 사용. 자정에 리셋되며, 더 쓰려면 ⚙설정에서 한도를 올리세요.`);
  }
}
export function estimateCostUsd(model, usage) {
  const p = MODELS[model] || MODELS[DEFAULT_MODEL];
  const inTok = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * 0.1;
  return (inTok * p.inPerM + (usage.output_tokens || 0) * p.outPerM) / 1_000_000;
}
