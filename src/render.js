// 렌더러 — 장면별 TTS + 슬라이드(png) → ffmpeg mp4 조립 + SRT/챕터
// v2: 켄번즈 모션(zoompan) · 자막 번인(libass) · BGM 저볼륨 믹싱 — 전부 설정에서 켜고 끔
// 이 파일은 이코노미 스튜디오와 숍 쇼츠가 공용한다(수정 시 양쪽에 복사). 파일 접두어·크기는 config에서.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { WORK_DIR, OUT_DIR, BGM_DIR, FILE_PREFIX, getSettings } from './config.js';

function run(cmd, args, timeoutMs = 300_000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let err = '';
    p.stderr.on('data', d => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    const to = setTimeout(() => { p.kill(); reject(new Error(cmd + ' 시간 초과')); }, timeoutMs);
    p.on('close', code => {
      clearTimeout(to);
      code === 0 ? resolve() : reject(new Error(`${cmd} 실패(${code}): ${err.slice(-600)}`));
    });
    p.on('error', e => { clearTimeout(to); reject(e); });
  });
}

async function probeDuration(file) {
  return new Promise((resolve) => {
    const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file], { windowsHide: true });
    let out = '';
    p.stdout.on('data', d => out += d);
    p.on('close', () => resolve(parseFloat(out.trim()) || 0));
    p.on('error', () => resolve(0));
  });
}

async function ttsOnce(text, file, voice, rate) {
  const t = new MsEdgeTTS();
  await t.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  const { audioStream } = await t.toStream(text, { rate: rate || '+0%' });
  const ws = fs.createWriteStream(file);
  audioStream.pipe(ws);
  await new Promise((res, rej) => { ws.on('finish', res); ws.on('error', rej); audioStream.on('error', rej); });
  const size = fs.statSync(file).size;
  if (size < 1000) throw new Error('TTS 결과가 비었습니다');
}
// 윈도우 내장 음성(SAPI) 폴백 — 오프라인에서도 동작 (음질은 낮음)
async function ttsSapi(text, wavFile) {
  const ps = [
    'Add-Type -AssemblyName System.Speech;',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
    'try { $v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq "ko-KR" } | Select-Object -First 1; if ($v) { $s.SelectVoice($v.VoiceInfo.Name) } } catch {};',
    `$s.SetOutputToWaveFile('${wavFile.replace(/'/g, "''")}');`,
    `$s.Speak([Console]::In.ReadToEnd());`,
    '$s.Dispose();',
  ].join(' ');
  await new Promise((resolve, reject) => {
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
    p.stdin.write(text, 'utf8');
    p.stdin.end();
    let err = '';
    p.stderr.on('data', d => err += d);
    const to = setTimeout(() => { p.kill(); reject(new Error('SAPI 시간 초과')); }, 120_000);
    p.on('close', code => { clearTimeout(to); code === 0 ? resolve() : reject(new Error('SAPI 실패: ' + err.slice(-200))); });
    p.on('error', e => { clearTimeout(to); reject(e); });
  });
  if (!fs.existsSync(wavFile) || fs.statSync(wavFile).size < 1000) throw new Error('SAPI 결과가 비었습니다');
}

// 긴 내레이션은 엣지 스트림이 중간에 끊길 수 있어(turn.end 미수신) 문장 단위 청크로 나눠 합성 후 이어붙인다.
function splitForTts(text, maxLen = 180) {
  const sents = String(text).replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]?/g) || [String(text)];
  const grouped = [];
  let cur = '';
  for (const s of sents) {
    if ((cur + ' ' + s).trim().length > maxLen && cur) { grouped.push(cur.trim()); cur = s.trim(); }
    else cur = (cur + ' ' + s).trim();
  }
  if (cur) grouped.push(cur.trim());
  // 한 문장이 maxLen을 넘으면 쉼표 → 공백 기준으로 강제 분할 (엣지 스트림 끊김 방지)
  const out = [];
  for (const c of grouped) {
    if (c.length <= maxLen) { out.push(c); continue; }
    let rest = c;
    while (rest.length > maxLen) {
      let cut = rest.lastIndexOf(',', maxLen);
      if (cut < 60) cut = rest.lastIndexOf(' ', maxLen);
      if (cut < 60) cut = maxLen;
      out.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) out.push(rest);
  }
  return out.filter(Boolean);
}

async function ttsEdgeChunked(text, mp3File, voice, rate) {
  const chunks = splitForTts(text);
  if (chunks.length <= 1) { await ttsOnce(text, mp3File, voice, rate); return; }
  const parts = [];
  for (let i = 0; i < chunks.length; i++) {
    const pf = mp3File.replace(/\.mp3$/, `_p${i}.mp3`);
    let ok = false, lastErr;
    for (let a = 0; a < 3; a++) {
      try { await ttsOnce(chunks[i], pf, voice, rate); ok = true; break; }
      catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 900 * (a + 1))); }
    }
    if (!ok) throw lastErr;
    parts.push(pf);
    await new Promise(r => setTimeout(r, 250)); // 연속 호출 간 짧은 지연 — 서버 측 끊김 완화
  }
  const listFile = mp3File.replace(/\.mp3$/, '_list.txt');
  fs.writeFileSync(listFile, parts.map(f => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
  await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', mp3File]);
}

// 엣지 TTS는 내부에서 SSML(XML)을 만들기 때문에 &, <, > 가 텍스트에 있으면 요청이 깨져 스트림이 끊긴다.
// (실측: "S&P500"이 든 장면만 매번 폴백되던 원인) — 읽기 자연스러운 한글로 치환.
function ttsSanitize(t) {
  return String(t)
    .replace(/S&P\s?500/gi, '에스앤피 500')
    .replace(/&/g, ' 앤 ')
    .replace(/[<>]/g, ' ');
}

// 엣지 TTS(고음질, 인터넷) 3회 재시도(청크 합성) → 실패 시 윈도우 내장 음성 폴백.
async function tts(rawText, mp3File, voice, rate) {
  const text = ttsSanitize(rawText);
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try { await ttsEdgeChunked(text, mp3File, voice, rate); return { file: mp3File, engine: 'edge' }; }
    catch (e) {
      lastErr = e;
      await new Promise(r => setTimeout(r, 1500 * (i + 1)));
    }
  }
  console.warn('[tts] 엣지 실패 → 윈도우 내장 음성 폴백:', lastErr?.message || lastErr);
  const wavFile = mp3File.replace(/\.mp3$/, '.wav');
  await ttsSapi(text, wavFile);
  return { file: wavFile, engine: 'sapi' };
}

function fmtSrtTime(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60), ms = Math.round((sec % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}
function fmtChap(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// 문장 분리 → 장면 길이에 비례 배분한 SRT 큐
function sceneCues(narration, startSec, durSec) {
  const sents = narration.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]?/g)?.map(s => s.trim()).filter(Boolean) || [narration];
  const totalChars = sents.reduce((a, s) => a + s.length, 0) || 1;
  const cues = [];
  let t = startSec;
  for (const s of sents) {
    const d = Math.max(1.2, (s.length / totalChars) * durSec);
    cues.push({ start: t, end: Math.min(startSec + durSec, t + d), text: s });
    t += d;
  }
  return cues;
}

// 윈도우 경로 → ffmpeg subtitles 필터 인자 (콜론·역슬래시 이스케이프)
function subFilterPath(p) {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

// scenes: [{narration, pngBase64, heading?, chapter?}]
export async function renderVideo({ scenes, meta, aspect = '16:9', onProgress }) {
  const s = getSettings();
  const motion = s.motion !== false;          // 켄번즈 모션 (기본 켬)
  const burnSubs = s.burnSubs !== false;      // 자막 번인 (기본 켬)
  const bgmFile = s.bgm && fs.existsSync(path.join(BGM_DIR, s.bgm)) ? path.join(BGM_DIR, s.bgm) : null;
  const bgmVol = Math.min(0.2, Math.max(0.03, Number(s.bgmVol) || 0.08));

  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const job = path.join(WORK_DIR, 'job-' + Date.now().toString(36));
  fs.mkdirSync(job, { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const [W, H] = aspect === '9:16' ? [1080, 1920] : [1920, 1080];
  const size = `${W}:${H}`;

  const sceneFiles = [];
  const durations = [];
  let usedFallbackVoice = false;
  for (let i = 0; i < scenes.length; i++) {
    onProgress?.(i, scenes.length, `장면 ${i + 1}/${scenes.length} 음성 합성`);
    const png = path.join(job, `s${i}.png`);
    fs.writeFileSync(png, Buffer.from(scenes[i].pngBase64.replace(/^data:image\/png;base64,/, ''), 'base64'));
    const mp3 = path.join(job, `s${i}.mp3`);
    const ttsResult = await tts(scenes[i].narration, mp3, s.voice, s.rate);
    if (ttsResult.engine === 'sapi') usedFallbackVoice = true;
    const audioFile = ttsResult.file;
    const dur = await probeDuration(audioFile);
    durations.push(dur + 0.5); // 장면 사이 0.5초 여유
    onProgress?.(i, scenes.length, `장면 ${i + 1}/${scenes.length} 영상 조립${motion ? ' (모션)' : ''}${ttsResult.engine === 'sapi' ? ' (내장 음성)' : ''}`);
    const mp4 = path.join(job, `s${i}.mp4`);
    let vf;
    if (motion) {
      // 2배 업스케일 후 zoompan → 미세 떨림 방지. 짝수 장면은 줌인, 홀수는 줌아웃.
      const frames = Math.max(30, Math.round((dur + 0.5) * 30));
      const step = +(0.08 / frames).toFixed(7);
      const zin = i % 2 === 0;
      const zexpr = zin
        ? `min(zoom+${step},1.09)`
        : `if(lte(on,1),1.09,max(zoom-${step},1.0))`;
      vf = `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=decrease,pad=${W * 2}:${H * 2}:(ow-iw)/2:(oh-ih)/2:color=0x0b0b0e,`
        + `zoompan=z='${zexpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30,format=yuv420p`;
    } else {
      vf = `scale=${size}:force_original_aspect_ratio=decrease,pad=${size}:(ow-iw)/2:(oh-ih)/2:color=0x0b0b0e,format=yuv420p`;
    }
    await run('ffmpeg', [
      '-y', '-loop', '1', '-framerate', '30', '-i', png, '-i', audioFile,
      '-vf', vf,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', '30',
      '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2',
      '-t', String(dur + 0.5), '-shortest',
      mp4,
    ]);
    sceneFiles.push(mp4);
  }

  onProgress?.(scenes.length, scenes.length, '장면 병합');
  const listFile = path.join(job, 'list.txt');
  fs.writeFileSync(listFile, sceneFiles.map(f => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
  const outBase = `${FILE_PREFIX}_${stamp}`.replace(/[^\w\-.가-힣]/g, '');
  const outMp4 = path.join(OUT_DIR, outBase + '.mp4');
  const needFinalPass = burnSubs || !!bgmFile;
  const mergedTmp = needFinalPass ? path.join(job, 'merged.mp4') : outMp4;
  await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', mergedTmp], 600_000);

  // SRT + 챕터 (자막 파일은 번인 여부와 무관하게 항상 저장 — 유튜브 CC 업로드용)
  let t = 0, srt = '', n = 1;
  const chapters = [];
  for (let i = 0; i < scenes.length; i++) {
    chapters.push(`${fmtChap(t)} ${scenes[i].chapter || scenes[i].heading || '장면 ' + (i + 1)}`);
    for (const cue of sceneCues(scenes[i].narration, t, durations[i])) {
      srt += `${n++}\n${fmtSrtTime(cue.start)} --> ${fmtSrtTime(cue.end)}\n${cue.text}\n\n`;
    }
    t += durations[i];
  }
  const outSrt = path.join(OUT_DIR, outBase + '.srt');
  fs.writeFileSync(outSrt, srt, 'utf8');

  // 최종 패스 — 자막 번인 / BGM 믹싱 (한 번의 재인코딩으로 처리)
  if (needFinalPass) {
    onProgress?.(scenes.length, scenes.length, burnSubs && bgmFile ? '자막 번인 + BGM 믹싱' : burnSubs ? '자막 번인' : 'BGM 믹싱');
    const subStyle = aspect === '9:16'
      ? 'Fontname=Malgun Gothic,Fontsize=13,Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00121212,Outline=2,Shadow=1,MarginV=62,Alignment=2'
      : 'Fontname=Malgun Gothic,Fontsize=15,Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00121212,Outline=2,Shadow=1,MarginV=34,Alignment=2';
    const args = ['-y', '-i', mergedTmp];
    if (bgmFile) args.push('-stream_loop', '-1', '-i', bgmFile);
    if (bgmFile) {
      const af = `[1:a]volume=${bgmVol}[bg];[0:a][bg]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]`;
      if (burnSubs) {
        args.push('-filter_complex', `[0:v]subtitles=filename='${subFilterPath(outSrt)}':force_style='${subStyle}'[vout];${af}`,
          '-map', '[vout]', '-map', '[aout]',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20');
      } else {
        args.push('-filter_complex', af, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy');
      }
    } else {
      args.push('-vf', `subtitles=filename='${subFilterPath(outSrt)}':force_style='${subStyle}'`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20');
    }
    args.push('-c:a', 'aac', '-b:a', '160k', outMp4);
    await run('ffmpeg', args, 900_000);
  }

  const desc = [
    meta?.description || '',
    '',
    '⏱ 타임라인',
    ...chapters,
    '',
    '※ 본 영상은 정보 제공 목적이며 투자 자문이 아닙니다. 투자 판단과 책임은 시청자 본인에게 있습니다.',
    (meta?.tags || []).map(x => '#' + x.replace(/\s/g, '')).join(' '),
  ].join('\n');
  const outTxt = path.join(OUT_DIR, outBase + '_업로드정보.txt');
  fs.writeFileSync(outTxt, [
    `제목:\n${meta?.videoTitle || ''}`,
    '',
    `설명:\n${desc}`,
    '',
    '⚠ 업로드 체크리스트',
    '1. 썸네일 PNG 업로드 (썸네일 없는 업로드 금지)',
    '2. [세부정보] 아래쪽 "변형 또는 합성 콘텐츠" → AI 생성 콘텐츠 고지에 체크 (2026-05 유튜브 정책 — 미고지 시 추천 제한 위험)',
    '3. 재생목록에 추가 (시리즈 = 세션 기여도 = 2026 롱폼 1순위 신호)',
    '4. (선택) 자막 탭에 .srt 업로드 — 검색 노출용',
  ].join('\n') + '\n', 'utf8');

  // 작업 폴더 정리
  try { fs.rmSync(job, { recursive: true, force: true }); } catch {}

  const totalSec = Math.round(t);
  return {
    mp4: outMp4, srt: outSrt, info: outTxt, durationSec: totalSec, scenes: scenes.length,
    usedFallbackVoice, motion, burnedSubs: burnSubs, bgm: bgmFile ? path.basename(bgmFile) : null,
  };
}
