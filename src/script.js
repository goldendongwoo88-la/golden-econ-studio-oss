// 대본 엔진 v3 — 주제 추천 + 장면 대본 + 제목 후보 10종
// 규칙 출처: docs/유튜브-상위노출-실측-로직.md (경제 채널 3,300여 편 전수 실측 + 2026 알고리즘)
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { getSettings, estimateCostUsd } from './config.js';

export function makeClient() {
  const s = getSettings();
  return s.apiKey ? new Anthropic({ apiKey: s.apiKey, maxRetries: 2, timeout: 300_000 }) : null;
}
export function koError(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'API 키가 올바르지 않습니다.';
  if (e instanceof Anthropic.RateLimitError) return '요청 한도 초과 — 잠시 후 다시.';
  if (/credit balance is too low/i.test(e?.message || '')) return '⚠ API 크레딧 소진 — console.anthropic.com → [Billing] → [Buy credits]에서 충전하면 바로 살아납니다.';
  if (e instanceof Anthropic.APIError) return `API 오류(${e.status}): ${e.message}`;
  return e?.message || '오류';
}
export function newUsage() { return { calls: 0, usage: {}, costUsd: 0 }; }
function track(box, model, usage) {
  if (!usage) return;
  for (const k of ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']) box.usage[k] = (box.usage[k] || 0) + (usage[k] || 0);
  box.calls++; box.costUsd = +estimateCostUsd(model, box.usage).toFixed(4);
}

const SAFETY = `[방송 안전 원칙 — 자본시장법·명예훼손 회피, 위반 금지]
- 특정 종목 매수/매도 권유·타이밍 단정 금지. "지금 사라/팔아라" 절대 금지. 데이터와 맥락 해설까지만.
- 수익률 보장·목표가 단정 금지. 전망은 "~라는 전망이 나온다", "~할 가능성" 전언·가능성 표현으로.
- 제공된 시장 데이터에 있는 숫자만 사용. 지어내지 않는다. 확실치 않으면 숫자 대신 방향성만.
- 특정 인물·기업 비방 금지. 사실 전달 + 출처.
- 제목은 궁금증을 키우되 본문이 반드시 회수한다(낚시 금지 — 만족도 설문이 랭킹에 반영됨).
- 마무리에 "이 영상은 투자 자문이 아니며 판단과 책임은 시청자 본인에게 있다"는 취지를 자연스럽게 1문장 포함.`;

// ── 포맷(레인) 3종 — 실측된 제목 문법·톤이 서로 다름. 섞으면 신호가 죽는다. ──
export const FORMATS = {
  breaking: {
    label: '🕵️ 탐정 속보형 (시황·이슈)',
    titleRules: `[제목 문법 — 탐정 속보형 실측(상위 20%가 하위보다 많이 쓴 장치)]
- 경고·마감형(+14%p): "지금 안 보면 늦습니다", "~하기 전에 꼭"
- [긴급]·[속보] 태그(+12%p): 진짜 급할 때만. 남발 금지.
- 질문형(+12%p): "~또 빠지나?", "팔아야 할까?", "이대로 끝나나?"
- 시점 연결(+12%p): "내일 아침 코스피에 미칠 영향", "오늘 밤 발표가"
- 권위 인용(+7%p): "월가가 보는", "역사가 증명하는"
- 대비·반전(+6%p): "전쟁 터졌는데 주식은 오히려 오른다?"
- ⚠ 숫자 나열은 이 포맷에서 역효과(-18%p). 숫자는 "조건 3가지"처럼 약속 회수용으로만.
- 길이 38~48자, 두 절 구조("인용·상황" + "질문·약속") 권장. 예: "엔비디아 실적 발표 후 주가 또 빠지나?" 월가가 보는 폭등 조건 3가지`,
    tone: `반말 해설체(친구가 설명해주는 톤): "~야", "~거든", "~인 거지", "~볼게". 무겁지 않게, 그러나 숫자는 정확하게.`,
  },
  deepdive: {
    label: "🔎 딥다이브형 ('진짜 이유' 해부)",
    titleRules: `[제목 문법 — 딥다이브형 실측]
- 구체 숫자(+13%p): "하이닉스 25만 원", "8년 만에"
- 필수감(+8%p): "반드시 알아야 하는", "미리 알고 있어야 할", "개미들이 절대 모르는"
- 현시점·지금(+6%p): "현시점", "지금 ~인 진짜 이유"
- '작은따옴표 강조'는 기본기(상위·하위 모두 55% 사용): 핵심 단어 1~2개를 '따옴표'로. 예: '원자력' 주식들이 '하락장'인
- "진짜 이유" 프레임: 상위작 18%가 사용. 표면 설명이 아니라 숨은 메커니즘을 약속.
- 길이 30~38자. 예: 지금 '반도체' 주식들이 계속 하락장인 진짜 이유`,
    tone: `반말 해설체. 단, 근거를 층층이 쌓는 수사관 톤 — "표면적으론 ~야. 그런데 진짜 이유는 따로 있어."`,
  },
  evergreen: {
    label: '📚 에버그린 해설형 (개념 사전)',
    titleRules: `[제목 문법 — 에버그린형 실측(국민 아웃라이어 공식)]
- "쉽게" 약속의 극단화: "미치도록 쉽게", "이보다 더 쉽게 설명할 순 없다", "초등학생도 이해하는" (이 형태가 검색 샘플 최상위를 전부 차지 — 166만~560만)
- 또는 초단순 선언형(머니코믹스 상위: 평균 18자): "채권 쉽게 이해하기", "가장 기본적인 투자방법"
- 질문·긴급·시점 장치는 이 포맷에서 역효과. 시의성 단어(오늘/이번주) 금지 — 몇 년 뒤에도 검색되게.
- 길이 15~30자.`,
    tone: `반말 해설체. 아무것도 모르는 친구에게 처음부터. 전문용어가 나오면 그 자리에서 비유로 풀기.`,
  },
};

// ── 주제 추천 ──
const TopicSchema = z.object({
  topics: z.array(z.object({
    title: z.string(),
    lane: z.enum(['breaking', 'deepdive', 'evergreen']),
    angle: z.string(),
    why: z.string(),
    symbols: z.array(z.string()),
  })).min(4).max(8),
});

export async function suggestTopics(client, { marketBrief }, usage) {
  const s = getSettings();
  const res = await client.messages.parse({
    model: s.model, max_tokens: 8000,
    system: [{ type: 'text', text: `너는 구독자 10만 경제 유튜브 채널의 기획 PD다. 오늘 시장 데이터에서 롱폼(8~16분) 주제를 뽑는다.
채널은 두 레인을 굴린다: 매일 올리는 속보·시황(breaking/deepdive)과 오래 가는 개념 해설(evergreen).
오늘 데이터와 가장 잘 붙는 주제는 breaking/deepdive로, 오늘 헤드라인에서 파생되는 "개념 궁금증"은 evergreen으로 1~2개 섞어라.
제목은 각 레인의 실측 문법을 따른다:
${FORMATS.breaking.titleRules}
${FORMATS.deepdive.titleRules}
${FORMATS.evergreen.titleRules}
${SAFETY}`, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `오늘 시장 브리핑:\n${marketBrief}\n\n지금 만들면 조회수가 나올 롱폼 주제를 레인 표기와 함께 뽑아라.` }],
    output_config: { format: zodOutputFormat(TopicSchema) },
  });
  track(usage, s.model, res.usage);
  return res.parsed_output?.topics || [];
}

// ── 대본 ──
const SceneSchema = z.object({
  videoTitle: z.string(),
  titleCandidates: z.array(z.string()).min(8).max(12),   // 선택 포맷 문법으로만 쓴 제목 후보
  thumbLine1: z.string(),                                 // 썸네일 첫 줄 (3~9자)
  thumbLine2: z.string(),                                 // 썸네일 둘째 줄 (3~10자)
  description: z.string(),
  tags: z.array(z.string()).max(15),
  scenes: z.array(z.object({
    narration: z.string(),
    visual: z.object({
      type: z.enum(['title', 'points', 'chart', 'card', 'keyword']),
      heading: z.string(),
      sub: z.string().nullable(),
      bullets: z.array(z.string()).max(5),
      symbol: z.string().nullable(),
      bigText: z.string().nullable(),
      emoji: z.string().nullable(),
    }),
  })).min(7).max(18),
});

export async function writeScript(client, { topic, angle, marketBrief, minutes, lane, tone }, usage) {
  const s = getSettings();
  const fmt = FORMATS[lane] || FORMATS.breaking;
  const toneRule = tone === 'anchor'
    ? '뉴스 존댓말("~인데요", "~합니다"). 차분하지만 지루하지 않게.'
    : fmt.tone;
  const res = await client.messages.parse({
    model: s.model, max_tokens: 40000,
    system: [{ type: 'text', text: `너는 경제 유튜브 롱폼 작가다. 아래 유지율 설계는 실측 데이터에서 나온 것이며 전부 의무다.

[오프닝 3박자 — 첫 2개 장면에서 처리, 이탈 최대 구간은 10~20초]
① 장면1(15초 이내, 내레이션 90~140자): 패턴 인터럽트로 시작 — 일상 장면 묘사, 충격 통계, 금지 명령("아직 사지 마") 중 하나. 인사말("안녕하세요") 금지. 첫 문장부터 본론.
② 장면1 안에서 구체적 가치 약속: "오늘 이 영상 끝까지 보면 ~을 알게 돼" (첫 15초 안에 약속한 대본이 유지율 52% vs 없으면 44%).
③ 장면2: 커밋 훅 + 오픈 루프 — 왜 지금 봐야 하는지 + "마지막에 ~도 알려줄게" 예고 1개.

[장면 규칙]
- 한 장면 = 한 개념 = 한 키워드. visual.heading은 화면에 초대형으로 박히는 2~8자 키워드("컨센서스", "순환금융", "920억 달러").
- 내레이션 한 장면 120~300자(12~30초). 400자 넘기지 마라.
- visual.type 배분: keyword(개념 등장·전환 장면, 전체의 40% 내외) / chart(데이터 장면 3개 이상, 브리핑에 있는 심볼만) / card(핵심 숫자 강조) / points(정리) / title(도입·전환). 같은 타입 3연속 금지 — 60~90초마다 화면 형식이 바뀌어야 한다.
- keyword·card 장면은 visual.emoji에 내용과 맞는 이모지 1~2개(픽토그램으로 크게 그려짐).

[비유 의무 — 이 채널의 시그니처]
- 추상 개념(멀티플·컨센서스·펀딩비·캐펙스 등)이 나오면 반드시 일상 비유로 변환하고, 전환을 선언하라: "말로만 하면 헷갈리니까 가게로 바꿔서 볼게." (가게·마트·월급·부엌·계모임 등)
- 영상 전체에 비유 최소 2개.

[오픈 루프·재훅]
- 상시 1개 이상의 오픈 루프 유지: 장면 끝을 다음 예고로 끝내라("그런데 여기서 이상한 게 하나 있어").
- 중간 지점(전체 장면의 절반)에 재훅 장면 1개: 남은 약속 상기("여기까지는 준비운동이야. 진짜는 지금부터야").
- 제목이 약속한 것(조건 N가지 등)은 중반 이후에 "첫째… 둘째…"로 명확히 회수.

[엔딩 4종 세트 — 마지막 2개 장면]
① 핵심 정리 3줄(points) ② 관찰 포인트("다음에 볼 것은 ~숫자야" — 매매 지시 아님) ③ 교훈 한 줄("주가는 하루짜리 답이야" 같은 기억에 남는 문장) ④ 다음 영상 예고 1문장(오픈 루프 — 세션 기여도).

[제목·썸네일]
- titleCandidates: 아래 문법으로만 10개. videoTitle은 그중 최선 1개.
${fmt.titleRules}
- thumbLine1/2: 썸네일에 박을 3~10자 두 줄 (제목 반복 금지, 더 압축된 감정어).

[톤] ${toneRule}
- 숫자는 한국식으로 읽기 쉽게 (78,000달러 → "7만 8천 달러").
${SAFETY}`, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `영상 주제: ${topic}\n각도: ${angle || '-'}\n포맷: ${fmt.label}\n\n오늘 시장 브리핑(이 숫자만 사실로 사용):\n${marketBrief}\n\n${minutes || 10}분 내외 롱폼 대본을 장면 단위로 작성하라.` }],
    output_config: { format: zodOutputFormat(SceneSchema) },
  });
  track(usage, s.model, res.usage);
  return res.parsed_output;
}
