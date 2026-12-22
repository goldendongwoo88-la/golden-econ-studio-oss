/* 골든 이코노미 스튜디오 — 프론트 */
'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const proj = { topic: null, angle: null, symbols: [], lane: 'breaking', script: null, slides: [], costUsd: 0, result: null };
const LANE_KO = { breaking: '🕵️ 탐정 속보형', deepdive: '🔎 딥다이브형', evergreen: '📚 에버그린형' };
let channel = '골든 이코노미';
let curStep = 1;
const STEPS = [[1, '① 주제'], [2, '② 대본'], [3, '③ 렌더'], [4, '④ 업로드']];

function nav() {
  $('stepNav').innerHTML = STEPS.map(([n, l]) => `<button class="pixelbtn small ${n === curStep ? 'primary' : ''}" onclick="gotoStep(${n})">${l}</button>`).join('')
    + `<span class="costnote">AI 비용 누적: $${proj.costUsd}</span>`;
}
window.gotoStep = (n) => { curStep = n; document.querySelectorAll('.step').forEach(e => e.classList.remove('on')); $('step' + n).classList.add('on'); nav(); window.scrollTo(0, 0); };
function setStatus(t, spin, err) { const el = $('status'); el.className = 'status' + (err ? ' err' : ''); el.innerHTML = t ? esc(t) + (spin ? '<span class="dots"></span>' : '') : ''; }
function addCost(u) { if (u?.costUsd !== undefined) { proj.costUsd = +(proj.costUsd + u.costUsd).toFixed(4); nav(); } }

// ── ① 주제 ──
async function loadBrief() {
  $('briefBox').textContent = '시장 브리핑 수집 중…';
  const r = await fetch('/api/brief').then(x => x.json()).catch(() => null);
  $('briefBox').textContent = r?.ok ? r.brief : '브리핑 수집 실패 — 다시 시도하세요.';
  window.__brief = r?.brief || '';
}
async function aiTopics() {
  setStatus('PD가 오늘 주제를 뽑는 중 (30초~1분)', true);
  const r = await fetch('/api/topics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brief: window.__brief }) }).then(x => x.json()).catch(e => ({ ok: false, error: e.message }));
  addCost(r.usage);
  if (!r.ok) { setStatus(r.error || '주제 추천 실패', false, true); return; }
  $('topicList').innerHTML = r.topics.map((t, i) => `
    <div class="topiccard" data-i="${i}">
      <div class="tt">${esc(t.title)} <span style="font-size:11px;color:var(--gold)">${LANE_KO[t.lane] || ''}</span></div>
      <div class="meta">${esc(t.angle)} · 근거: ${esc(t.why)}</div>
      <div class="meta">차트: ${t.symbols.map(esc).join(', ') || '-'}</div>
    </div>`).join('');
  window.__topics = r.topics;
  $('topicList').querySelectorAll('.topiccard').forEach(el => {
    el.onclick = () => {
      const t = window.__topics[Number(el.dataset.i)];
      proj.topic = t.title; proj.angle = t.angle; proj.symbols = t.symbols || []; proj.lane = t.lane || 'breaking';
      $('topicSub').textContent = `${LANE_KO[proj.lane]} · ${t.title}`;
      gotoStep(2);
      setStatus('주제 선택 완료 — 대본 작성을 누르세요.', false);
    };
  });
  setStatus('주제 후보 도착 — 카드를 클릭하세요.', false);
}

// ── ② 대본 ──
async function makeScript() {
  if (!proj.topic) { setStatus('주제를 먼저 선택/입력하세요.', false, true); return; }
  setStatus('작가가 대본을 쓰는 중 (1~3분)', true);
  $('btnScript').disabled = true;
  const r = await fetch('/api/script', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: proj.topic, angle: proj.angle, minutes: Number($('inMinutes').value) || 10, symbols: proj.symbols, lane: proj.lane }) }).then(x => x.json()).catch(e => ({ ok: false, error: e.message }));
  $('btnScript').disabled = false;
  addCost(r.usage);
  if (!r.ok) { setStatus(r.error || '대본 실패', false, true); return; }
  proj.script = r.script;
  $('vTitle').value = r.script.videoTitle;
  renderTitleCandidates(r.script.titleCandidates || []);
  renderRetention(r.retention);
  renderLegal(r.legal);
  renderScenes();
  $('btnToSlides').style.display = '';
  setStatus(`대본 완성 — 장면 ${r.script.scenes.length}개 · 유지율 검수 ${r.retention ? r.retention.score + '점' : '—'}. 내레이션을 다듬은 뒤 슬라이드 생성으로 가세요.`, false);
}
function renderTitleCandidates(cands) {
  const el = $('titleCandidates');
  if (!cands.length) { el.textContent = '후보 없음'; return; }
  el.innerHTML = cands.map(c => `<button class="pixelbtn small" style="margin:2px;text-align:left" data-t="${esc(c)}">${esc(c)}</button>`).join('');
  el.querySelectorAll('button').forEach(b => { b.onclick = () => { $('vTitle').value = b.dataset.t; }; });
}

function renderRetention(r) {
  const el = $('retentionOut');
  if (!r) { el.innerHTML = ''; return; }
  const color = r.score >= 90 ? 'var(--green)' : r.score >= 80 ? 'var(--gold)' : 'var(--red)';
  let html = `<div style="font-size:12px;margin:6px 0"><b style="color:${color}">📈 유지율 검수 ${r.score}점</b> ${r.passed ? '(구조 요건 통과)' : '(80점 미만 — 아래 지적을 반영하세요)'}</div>`;
  if (r.findings?.length) html += r.findings.map(f => `<div class="rissue mid"><b>-${f.minus} ${esc(f.label)}</b><br>👉 ${esc(f.fix)}</div>`).join('');
  el.innerHTML = html;
}

function renderLegal(g) {
  if (!g) { $('legalOut').innerHTML = ''; return; }
  let html = `<div style="font-size:12px;margin:6px 0"><b style="color:${g.verdict === 'clear' ? 'var(--green)' : g.verdict === 'review' ? 'var(--gold)' : 'var(--red)'}">법률 위험: ${g.verdict === 'clear' ? '표현 단계 통과' : g.verdict === 'review' ? '검토 필요' : '수정 권고'}</b> (${esc(g.law)})</div>`;
  if (g.findings?.length) html += g.findings.map(f => `<div class="rissue ${f.level === 'high' ? 'high' : 'mid'}"><b>${esc(f.label)}</b> — ${esc(f.fix)}${f.hits?.length ? ` <span style="color:var(--dim)">(${f.hits.map(h => esc(h.word)).join(', ')})</span>` : ''}</div>`).join('');
  $('legalOut').innerHTML = html;
}
function renderScenes() {
  $('sceneList').innerHTML = proj.script.scenes.map((sc, i) => `
    <div class="scenerow">
      <div class="num">장면 ${i + 1} · ${esc(sc.visual.type)} ${sc.visual.symbol ? '· ' + esc(sc.visual.symbol) : ''} — ${esc(sc.visual.heading)}</div>
      <textarea data-n="${i}">${esc(sc.narration)}</textarea>
      <div class="vz">슬라이드 미리보기<canvas id="pv${i}"></canvas></div>
    </div>`).join('');
  $('sceneList').querySelectorAll('textarea').forEach(t => {
    t.addEventListener('input', () => { proj.script.scenes[Number(t.dataset.n)].narration = t.value; });
  });
  buildSlides(true);
}

// ── ③ 슬라이드 + 렌더 ──
async function buildSlides(previewOnly) {
  if (!proj.script) return;
  setStatus('슬라이드 생성 중', true);
  proj.slides = [];
  for (let i = 0; i < proj.script.scenes.length; i++) {
    const sc = proj.script.scenes[i];
    const cv = document.createElement('canvas');
    await renderSlide(cv, sc.visual, channel);
    proj.slides[i] = cv.toDataURL('image/png');
    const pv = $('pv' + i);
    if (pv) { const ctx2 = pv.getContext('2d'); pv.width = 480; pv.height = 270; const img = new Image(); img.onload = () => ctx2.drawImage(img, 0, 0, 480, 270); img.src = proj.slides[i]; }
  }
  if (!previewOnly) renderSlideGrid();
  setStatus(`슬라이드 ${proj.slides.length}장 준비 완료.`, false);
}
function renderSlideGrid() {
  $('slidePreview').innerHTML = proj.slides.map((d, i) => `<img src="${d}" style="width:100%;border:2px solid #000" title="장면 ${i + 1}">`).join('');
}

async function startRender() {
  if (!proj.script) { setStatus('대본이 없습니다.', false, true); return; }
  if (!proj.slides.length) await buildSlides(false);
  renderSlideGrid();
  $('btnRender').disabled = true;
  setStatus('렌더링 시작 — 장면 수에 따라 3~10분. 창을 닫지 마세요.', false);
  const scenes = proj.script.scenes.map((sc, i) => ({ narration: sc.narration, pngBase64: proj.slides[i], heading: sc.visual.heading, chapter: sc.visual.heading }));
  const meta = { videoTitle: $('vTitle').value.trim() || proj.script.videoTitle, description: proj.script.description, tags: proj.script.tags };
  try {
    const res = await fetch('/api/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenes, meta, aspect: '16:9' }) });
    if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || 'HTTP ' + res.status); }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, idx); buf = buf.slice(idx + 2);
        const line = chunk.split('\n').find(l => l.startsWith('data: '));
        if (!line) continue;
        try { handleRenderEvent(JSON.parse(line.slice(6))); } catch {}
      }
    }
  } catch (e) {
    setStatus('렌더 오류: ' + e.message, false, true);
  } finally {
    $('btnRender').disabled = false;
  }
}
function handleRenderEvent(ev) {
  if (ev.type === 'progress') {
    const pct = Math.round((ev.i / ev.total) * 100);
    $('rFill').style.width = pct + '%';
    $('rLabel').textContent = ev.label;
  } else if (ev.type === 'error') {
    setStatus('렌더 실패: ' + ev.message, false, true);
    $('rLabel').textContent = '실패';
  } else if (ev.type === 'done') {
    $('rFill').style.width = '100%';
    $('rLabel').textContent = '완료';
    proj.result = ev.result;
    const m = Math.floor(ev.result.durationSec / 60), s = ev.result.durationSec % 60;
    const opts = [ev.result.motion ? '모션' : null, ev.result.burnedSubs ? '자막 번인' : null, ev.result.bgm ? 'BGM: ' + ev.result.bgm : null, ev.result.usedFallbackVoice ? '⚠ 내장 음성 사용됨' : null].filter(Boolean).join(' · ');
    $('resultBox').textContent = `✅ 렌더 완료 (${m}분 ${s}초 · 장면 ${ev.result.scenes}개${opts ? ' · ' + opts : ''})\n\n영상: ${ev.result.mp4}\n자막: ${ev.result.srt}\n업로드 정보: ${ev.result.info}`;
    setStatus('렌더 완료! ④ 업로드 패키지로 이동합니다.', false);
    gotoStep(4);
    thumbFromTitle();
    loadOutputs();
    loadRevenue();
  }
}

// ── ④ 업로드 ──
async function loadOutputs() {
  const r = await fetch('/api/outputs').then(x => x.json()).catch(() => null);
  const el = $('outputsList');
  if (!el) return;
  if (!r?.ok) { el.textContent = '결과물 목록 조회 실패'; return; }
  el.innerHTML = r.outputs.length
    ? `📁 저장 폴더: ${esc(r.dir)}\n\n` + r.outputs.slice(0, 10).map(o => `🎬 ${esc(o.file)}  (${o.sizeMb}MB · ${new Date(o.ts).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })})`).join('\n')
    : '아직 만든 영상이 없습니다. ③에서 렌더하면 여기 쌓입니다.';
}

async function copyMeta() {
  if (!proj.script) return;
  const text = `${$('vTitle').value.trim() || proj.script.videoTitle}\n\n${proj.script.description}\n\n※ 본 영상은 정보 제공 목적이며 투자 자문이 아닙니다.\n${(proj.script.tags || []).map(t => '#' + t.replace(/\s/g, '')).join(' ')}`;
  await navigator.clipboard.writeText(text);
  setStatus('제목+설명 복사 완료 — 유튜브 스튜디오에 붙여넣으세요.', false);
}

// ── 썸네일 메이커 ──
let thumbStyle = 'impact';
function renderThumbNow() {
  const cv = $('thumbCanvas');
  if (!cv || !window.renderThumb) return;
  renderThumb(cv, { style: thumbStyle, line1: $('thLine1').value, line2: $('thLine2').value, accent: $('thAccent').value, channel });
}
function thumbFromTitle() {
  // AI가 뽑은 썸네일 전용 문구가 있으면 우선 사용 (제목 반복보다 압축된 감정어)
  if (proj.script?.thumbLine1) {
    $('thLine1').value = proj.script.thumbLine1.slice(0, 12);
    $('thLine2').value = (proj.script.thumbLine2 || '').slice(0, 14);
    const title = $('vTitle').value.trim() || proj.script.videoTitle || '';
    const numMatch = title.match(/[+\-]?\d[\d,.]*\s?(%|배|조|억|만|달러|원|p)?/);
    $('thAccent').value = numMatch ? numMatch[0].trim().slice(0, 10) : '';
    renderThumbNow();
    return;
  }
  const title = ($('vTitle').value.trim() || proj.script?.videoTitle || '').replace(/\s+/g, ' ');
  if (!title) { renderThumbNow(); return; }
  // 숫자·퍼센트를 강조로 추출
  const numMatch = title.match(/[+\-]?\d[\d,.]*\s?(%|배|조|억|만|달러|원|p)?/);
  $('thAccent').value = numMatch ? numMatch[0].trim().slice(0, 10) : '';
  // 구분자(: , — ·) 기준으로 두 줄 분리
  const parts = title.split(/[:,—·|-]/).map(x => x.trim()).filter(Boolean);
  $('thLine1').value = (parts[0] || title).slice(0, 12);
  $('thLine2').value = (parts[1] || '').slice(0, 14);
  renderThumbNow();
}
function saveThumb() {
  renderThumbNow();
  const a = document.createElement('a');
  a.download = `썸네일_${new Date().toISOString().slice(0, 10)}_${thumbStyle}.png`;
  a.href = $('thumbCanvas').toDataURL('image/png');
  a.click();
  setStatus('썸네일 PNG 저장 완료 — 업로드 화면의 [미리보기 이미지]에 올리세요.', false);
}

// ── 💰 수익화 데스크 ──
async function loadRevenue() {
  const r = await fetch('/api/revenue').then(x => x.json()).catch(() => null);
  if (!r?.ok) return;
  // YPP
  const y = r.ypp;
  const yEl = $('yppOut');
  if (y.current) {
    const c = y.current;
    $('ypSubs').value = c.subs; $('ypHours').value = c.watchHours; $('ypShorts').value = c.shortsViews;
    const bar = (pct, color) => `<div style="height:12px;background:#000;border:1px solid var(--line);margin:2px 0 6px"><div style="height:100%;width:${pct}%;background:${color}"></div></div>`;
    yEl.innerHTML = [
      `구독자 <b>${c.subs.toLocaleString()}</b> / 1,000 (${y.progress.subs}%)`, bar(y.progress.subs, 'var(--accent)'),
      `시청시간 <b>${c.watchHours.toLocaleString()}</b> / 4,000h (${y.progress.watchHours}%)`, bar(y.progress.watchHours, 'var(--green)'),
      `쇼츠 조회 <b>${c.shortsViews.toLocaleString()}</b> / 1,000만 (${y.progress.shortsViews}%)`, bar(y.progress.shortsViews, 'var(--gold)'),
      `<span style="color:var(--gold)">⏰ 현행 기준 마감까지 <b>${y.daysLeft}일</b></span> (2027-02-01부터 시청 8,000h·쇼츠 2,000만으로 상향)`,
      y.pace ? `<br>지금 기준 통과 페이스: <b>주당 시청 +${y.pace.watchHoursPerWeek}h · 구독 +${Math.ceil(y.pace.subsPerWeek)}명</b>` : '',
      y.delta ? `<br>최근 ${y.delta.days}일간: 구독 ${y.delta.subs >= 0 ? '+' : ''}${y.delta.subs} · 시청 ${y.delta.watchHours >= 0 ? '+' : ''}${y.delta.watchHours}h` : '',
    ].join('');
  } else {
    yEl.innerHTML = '<span style="color:var(--dim)">아직 기록이 없습니다. 유튜브 스튜디오 [분석] 숫자를 넣고 [기록]을 누르세요. 채널이 새 거면 전부 0으로 시작해도 됩니다.</span>';
  }
  // 업로드 장부
  const st = r.stats;
  $('uploadStats').innerHTML = st.byType.length
    ? `제목 유형별 평균 조회수 (${st.withViews}건 입력${st.enoughSample ? '' : ' — <span style="color:var(--gold)">10건 전에는 참고만</span>'}): `
      + st.byType.map(t => `<b>${esc(t.type)}</b> ${t.avgViews.toLocaleString()}회(${t.count}건)`).join(' · ')
    : `<span style="color:var(--dim)">조회수를 입력하면 제목 유형별 통계가 여기 나옵니다. (기록 ${st.total}건)</span>`;
  $('uploadList').innerHTML = r.uploads.length ? r.uploads.slice(0, 30).map(u => `
    <div style="border:1px solid var(--line);padding:6px 8px;margin-bottom:5px;background:var(--panel2)">
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
        <span style="color:var(--dim);font-size:11px">${new Date(u.ts).toLocaleDateString('ko-KR', { month: '2-digit', day: '2-digit' })}</span>
        <span style="flex:1;min-width:150px">${esc(u.title)}</span>
        <span class="tagchip" style="font-size:10px;border:1px solid var(--line);padding:0 4px;color:var(--dim)">${esc(u.type)}</span>
      </div>
      <div style="display:flex;gap:6px;align-items:center;margin-top:4px">
        <input type="number" placeholder="조회수" value="${u.views ?? ''}" data-uid="${u.id}" style="width:90px;padding:3px 6px;background:#0d1119;border:1px solid var(--line);color:#e8edf5;font-size:12px">
        <button class="pixelbtn small" onclick="updUpload('${u.id}')">갱신</button>
        <span style="font-size:11px;color:${u.uploaded ? 'var(--green)' : 'var(--dim)'}">${u.uploaded ? '업로드됨' : '미업로드'}</span>
        <button class="pixelbtn small" onclick="toggleUploaded('${u.id}', ${!u.uploaded})">${u.uploaded ? '취소' : '올림✓'}</button>
      </div>
    </div>`).join('') : '<span style="color:var(--dim)">렌더하면 자동으로 여기 기록됩니다.</span>';
}
window.updUpload = async (id) => {
  const inp = document.querySelector(`input[data-uid="${id}"]`);
  await fetch('/api/revenue/upload/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ views: inp.value }) });
  loadRevenue();
};
window.toggleUploaded = async (id, val) => {
  await fetch('/api/revenue/upload/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uploaded: val }) });
  loadRevenue();
};
async function saveYpp() {
  const r = await fetch('/api/revenue/ypp', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subs: Number($('ypSubs').value) || 0, watchHours: Number($('ypHours').value) || 0, shortsViews: Number($('ypShorts').value) || 0 }),
  }).then(x => x.json()).catch(() => null);
  if (r?.ok) { setStatus('YPP 수치 기록 완료 — 페이스가 갱신됐습니다.', false); loadRevenue(); }
}

// ── 설정 ──
async function openSettings() {
  $('settingsModal').classList.add('open');
  const s = await fetch('/api/settings').then(x => x.json());
  const h = await fetch('/api/health').then(x => x.json());
  $('setModel').innerHTML = h.models.map(m => `<option value="${m.id}" ${m.id === s.model ? 'selected' : ''}>${esc(m.label)}</option>`).join('');
  $('setVoice').innerHTML = h.voices.map(v => `<option value="${v.id}" ${v.id === s.voice ? 'selected' : ''}>${esc(v.label)}</option>`).join('');
  $('setRate').value = s.rate || '+0%';
  $('setChannel').value = s.channel || '';
  $('setTone').value = s.tone || 'friend';
  $('setMotion').checked = s.motion !== false;
  $('setBurnSubs').checked = s.burnSubs !== false;
  $('setBgm').innerHTML = '<option value="">BGM 없음</option>' + (h.bgms || []).map(f => `<option value="${esc(f)}" ${f === s.bgm ? 'selected' : ''}>${esc(f)}</option>`).join('');
  $('setBgmVol').value = String(s.bgmVol || 0.08);
  $('setBudget').value = s.dailyBudgetUsd ?? 1.0;
  $('spendState').innerHTML = `오늘 사용: <b style="color:var(--gold)">$${(s.todaySpendUsd ?? 0).toFixed(2)}</b> / 한도 $${s.dailyBudgetUsd ?? 1.0} (자정 리셋)`;
  $('setKey').value = '';
  $('keyState').innerHTML = s.hasKey ? `<span style="color:var(--green)">✔ 키 저장됨 (${esc(s.apiKeyMasked)})</span>` : '<span style="color:var(--red)">키 없음 — 주제·대본 생성에 필요</span>';
}
async function saveSettings() {
  const body = {
    model: $('setModel').value, voice: $('setVoice').value, rate: $('setRate').value, channel: $('setChannel').value,
    tone: $('setTone').value,
    motion: $('setMotion').checked, burnSubs: $('setBurnSubs').checked,
    bgm: $('setBgm').value, bgmVol: Number($('setBgmVol').value) || 0.08,
    dailyBudgetUsd: Number($('setBudget').value) || 1.0,
  };
  if ($('setKey').value.trim()) body.apiKey = $('setKey').value.trim();
  const r = await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(x => x.json());
  $('settingsMsg').innerHTML = r.ok ? '<span style="color:var(--green)">저장 완료</span>' : `<span style="color:var(--red)">${esc(r.error || '실패')}</span>`;
  if (r.ok) { channel = r.channel; badge(); setTimeout(() => $('settingsModal').classList.remove('open'), 600); }
}
async function badge() {
  const h = await fetch('/api/health').then(x => x.json()).catch(() => null);
  const b = $('engineBadge');
  if (!h) { b.textContent = '서버 연결 실패'; return; }
  channel = h.channel || channel;
  if (h.hasKey) { b.className = 'enginebadge llm'; b.textContent = `AI: ${h.model} · 목소리: ${h.voice.replace('ko-KR-', '').replace('Neural', '')}`; }
  else { b.className = 'enginebadge'; b.textContent = 'API 키 필요 (설정⚙) — 브리핑·렌더는 무료 동작'; }
}

function init() {
  nav(); badge(); loadBrief(); loadOutputs(); loadRevenue();
  $('btnYppSave').onclick = saveYpp;
  $('btnBrief').onclick = loadBrief;
  $('btnTopics').onclick = aiTopics;
  $('btnDaily').onclick = () => {
    const d = new Date();
    proj.topic = `오늘 시장 3분 정리 (${d.getMonth() + 1}/${d.getDate()}) — 코스피·나스닥·환율에 무슨 일이`;
    proj.angle = '아침 시황 브리핑: 지수 → 환율 → 오늘의 특징주/헤드라인 → 내일 볼 것 순서로 간결하게. 매일 올리는 시리즈 톤.';
    proj.symbols = ['^KS11', '^IXIC', 'KRW=X', 'BTCUSDT'];
    proj.lane = 'breaking';
    $('inMinutes').value = 4;
    $('topicSub').textContent = `${LANE_KO.breaking} · ${proj.topic}`;
    gotoStep(2);
    setStatus('시황 템플릿 적용 — [✍ 대본 작성]을 누르면 오늘 데이터로 대본이 나옵니다.', false);
  };
  // 썸네일
  document.querySelectorAll('.tstyle').forEach(b => {
    b.onclick = () => {
      thumbStyle = b.dataset.tstyle;
      document.querySelectorAll('.tstyle').forEach(x => x.classList.toggle('primary', x === b));
      renderThumbNow();
    };
  });
  ['thLine1', 'thLine2', 'thAccent'].forEach(id => $(id).addEventListener('input', renderThumbNow));
  $('btnThumbFromTitle').onclick = thumbFromTitle;
  $('btnThumbSave').onclick = saveThumb;
  fetch('/api/formats').then(x => x.json()).then(r => {
    if (r?.ok) $('manualLane').innerHTML = r.formats.map(f => `<option value="${f.id}">${esc(f.label)}</option>`).join('');
  }).catch(() => {});
  $('btnManual').onclick = () => {
    const v = $('manualTopic').value.trim();
    if (!v) return;
    proj.topic = v; proj.angle = null; proj.symbols = []; proj.lane = $('manualLane').value || 'breaking';
    $('topicSub').textContent = `${LANE_KO[proj.lane]} · ${v}`;
    gotoStep(2);
  };
  $('btnEvergreen').onclick = () => {
    const c = $('egConcept').value.trim();
    if (!c) { setStatus('개념을 하나 입력하세요 (예: 공매도).', false, true); return; }
    proj.topic = `${c}, 미치도록 쉽게 이해하기`;
    proj.angle = `에버그린 개념 해설: "${c}"를 아무것도 모르는 사람 기준으로 처음부터. 일상 비유 중심, 시의성 단어(오늘/이번주) 금지 — 몇 년 뒤에도 검색되게.`;
    proj.symbols = []; proj.lane = 'evergreen';
    $('inMinutes').value = 12;
    $('topicSub').textContent = `${LANE_KO.evergreen} · ${proj.topic}`;
    gotoStep(2);
    setStatus('에버그린 템플릿 적용 — [✍ 대본 작성]을 누르세요.', false);
  };
  $('btnScript').onclick = makeScript;
  $('btnToSlides').onclick = () => { gotoStep(3); buildSlides(false).then(renderSlideGrid); };
  $('btnSlides').onclick = () => buildSlides(false).then(renderSlideGrid);
  $('btnRender').onclick = startRender;
  $('btnOpenFolder').onclick = () => fetch('/api/open-folder', { method: 'POST' });
  $('btnCopyMeta').onclick = copyMeta;
  $('btnOpenStudio').onclick = () => window.open('https://studio.youtube.com', '_blank');
  $('btnSettings').onclick = openSettings;
  $('btnSaveSettings').onclick = saveSettings;
}
document.addEventListener('DOMContentLoaded', init);
