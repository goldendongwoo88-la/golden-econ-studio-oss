// 유지율 검수 부서 — 룰 기반(무료·즉시). 실측 로직 문서의 규칙을 점수화한다.
// AI를 쓰지 않는다. 통과 = 잘 만든 대본이라는 보장이 아니라 "구조 요건 충족" 의미.

const PROMISE_RE = /(끝까지 보면|끝까지 보시면|알게 (돼|됩니다|되실|될 거)|알려줄게|정리해 줄게|짚어줄게|말해 줄게|보여줄게|알려드릴게|들려드릴게|말씀드릴게|풀어줄게)/;
const INTERRUPT_RE = /^(안녕하세요|여러분|오늘은)/;
const LOOP_RE = /(그런데|근데|잠깐|이상한 게|뒤에서|마지막에|이따가|조금 뒤에|다음 장면|지금부터|하나 있어|왜 그런지)/;
const METAPHOR_RE = /(비유|바꿔서 볼게|예를 들면|예를 들어|쉽게 말하면|쉽게 말해|가게|마트|월급|계모임|부엌|식당|장사|가정해 보자|라고 치자|라고 치면|마치 |처럼 |와 같아|이랑 같아|이라고 생각하면|라고 보면 돼)/;
const REHOOK_RE = /(진짜는 지금부터|중요한 건 지금부터|여기까지는|절반|본론은 지금부터|핵심은 지금부터)/;
const LESSON_HINT_RE = /(기억할 건|한 줄로|결국|답이야|답입니다|이것만 기억|기억해|명심|잊지 마|결론은|이 문장 하나|하나만 남긴다면)/;
const NEXT_RE = /(다음 영상|다음 편|다음 에피소드|다음 이야기|다음 시간|내일)/;

export function reviewRetention(script) {
  const scenes = script?.scenes || [];
  const findings = [];
  let score = 100;
  const cut = (n, label, fix) => { score -= n; findings.push({ minus: n, label, fix }); };

  if (!scenes.length) return { score: 0, findings: [{ minus: 100, label: '장면 없음', fix: '대본을 먼저 생성하세요.' }], passed: false };

  const n0 = scenes[0]?.narration || '';
  // 1. 오프닝
  if (n0.length > 160) cut(10, `첫 장면이 깁니다 (${n0.length}자)`, '첫 장면은 90~140자(15초 이내)로. 이탈 최대 구간은 10~20초.');
  if (INTERRUPT_RE.test(n0.trim())) cut(10, '첫 문장이 인사말로 시작', '인사 대신 패턴 인터럽트(일상 장면·충격 숫자·금지 명령)로 시작.');
  const open2 = (scenes[0]?.narration || '') + (scenes[1]?.narration || '');
  if (!PROMISE_RE.test(open2)) cut(12, '오프닝에 가치 약속 없음', '"끝까지 보면 ~을 알게 돼" — 첫 15초 약속 유무가 유지율 52% vs 44%를 가름.');

  // 2. 장면 길이 분포
  const longScenes = scenes.filter(s => (s.narration || '').length > 400);
  if (longScenes.length) cut(Math.min(15, longScenes.length * 5), `400자 초과 장면 ${longScenes.length}개`, '한 장면 120~300자. 긴 장면은 쪼개서 화면 전환을 만들 것.');

  // 3. 화면 형식 다양성 (같은 타입 3연속 금지)
  let runs = 0;
  for (let i = 2; i < scenes.length; i++) {
    const t = (k) => scenes[k]?.visual?.type;
    if (t(i) && t(i) === t(i - 1) && t(i) === t(i - 2)) runs++;
  }
  if (runs) cut(Math.min(10, runs * 5), `같은 슬라이드 타입 3연속 ${runs}회`, '60~90초마다 화면 형식이 바뀌어야 함 — chart/keyword/card를 섞을 것.');
  const chartCount = scenes.filter(s => s.visual?.type === 'chart').length;
  if (chartCount < 2) cut(6, `차트 장면 ${chartCount}개`, '데이터 장면(chart) 3개 이상 권장.');

  // 4. 키워드 길이
  const badKw = scenes.filter(s => s.visual?.type === 'keyword' && (s.visual.heading || '').length > 10);
  if (badKw.length) cut(5, `키워드가 너무 긴 장면 ${badKw.length}개`, 'keyword 헤딩은 2~8자(화면에 초대형으로 박힘).');

  // 5. 오픈 루프
  const loopScenes = scenes.filter(s => LOOP_RE.test(s.narration || '')).length;
  if (loopScenes < 2) cut(10, `오픈 루프 신호 ${loopScenes}개`, '장면 끝을 다음 예고로 끝내는 문장("그런데 여기서 이상한 게 하나 있어")을 늘릴 것.');

  // 6. 비유
  const metaphors = scenes.filter(s => METAPHOR_RE.test(s.narration || '')).length;
  if (metaphors < 2) cut(10, `비유 신호 ${metaphors}개`, '추상 개념마다 일상 비유("가게로 바꿔서 볼게") — 영상 전체 최소 2개.');

  // 7. 재훅
  const mid = scenes.slice(Math.floor(scenes.length * 0.3), Math.ceil(scenes.length * 0.75));
  if (!mid.some(s => REHOOK_RE.test(s.narration || ''))) cut(8, '중간 재훅 없음', '중간 지점에 "진짜는 지금부터야" 류 재훅 1장면.');

  // 8. 엔딩 세트
  const tail = scenes.slice(-3).map(s => s.narration || '').join(' ');
  if (!LESSON_HINT_RE.test(tail)) cut(5, '엔딩 교훈 한 줄 없음', '"주가는 하루짜리 답이야" 같은 기억 문장으로 닫을 것.');
  if (!NEXT_RE.test(tail)) cut(6, '다음 영상 예고 없음', '엔딩에 다음 영상 예고 1문장(세션 기여도 = 2026 롱폼 1순위 신호).');

  // 9. 제목-본문 회수 (제목에 N가지 약속이 있으면 본문에 번호 회수가 있어야)
  const title = script.videoTitle || '';
  const m = title.match(/(\d+)\s?(가지|개|조건|이유|단계)/);
  if (m) {
    const body = scenes.map(s => s.narration || '').join(' ');
    if (!/(첫째|첫 번째|둘째|두 번째)/.test(body)) cut(8, `제목의 "${m[0]}" 약속이 본문에서 번호로 회수되지 않음`, '"첫째… 둘째…"로 명확히 회수 — 낚시로 판정되면 만족도 신호가 깎임.');
  }

  score = Math.max(0, Math.round(score));
  return { score, findings, passed: score >= 80, note: '룰 기반 구조 검사 — 통과가 품질 보장은 아님. 실제 유지율 그래프(유튜브 분석)와 함께 볼 것.' };
}
