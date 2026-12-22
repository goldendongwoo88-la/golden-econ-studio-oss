// 슬라이드 렌더러 — 1920×1080 캔버스 (title/points/chart/card)
(function () {
  const W = 1920, H = 1080;
  const C = { bg1: '#0c1220', bg2: '#131c30', text: '#f2f5fa', dim: '#9fb0c8', accent: '#4db8ff', gold: '#ffd24d', up: '#2ee56f', down: '#ff4757', line: '#28324a' };

  function base(ctx, channel) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, C.bg1); g.addColorStop(1, C.bg2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 상단 라인 + 채널
    ctx.fillStyle = C.accent; ctx.fillRect(0, 0, W, 8);
    ctx.font = '600 30px Pretendard, "Malgun Gothic"';
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(channel || '', W - 50, H - 40);
  }

  function wrap(ctx, text, maxW, font) {
    ctx.font = font;
    const out = [];
    let line = '';
    for (const ch of String(text || '')) {
      if (ctx.measureText(line + ch).width > maxW) { out.push(line); line = ch; }
      else line += ch;
      if (out.length >= 4) break;
    }
    if (line) out.push(line);
    return out;
  }

  window.renderSlide = async function (canvas, visual, channel) {
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    base(ctx, channel);
    const v = visual || {};
    ctx.textAlign = 'left';

    if (v.type === 'title') {
      ctx.fillStyle = C.gold; ctx.fillRect(120, 330, 140, 12);
      const lines = wrap(ctx, v.heading, 1600, '800 110px Pretendard, "Malgun Gothic"');
      ctx.fillStyle = C.text; ctx.font = '800 110px Pretendard, "Malgun Gothic"';
      lines.forEach((ln, i) => ctx.fillText(ln, 120, 500 + i * 140));
      if (v.sub) {
        ctx.fillStyle = C.dim; ctx.font = '500 52px Pretendard, "Malgun Gothic"';
        ctx.fillText(v.sub.slice(0, 40), 122, 520 + lines.length * 140);
      }
    } else if (v.type === 'points') {
      ctx.fillStyle = C.text; ctx.font = '800 76px Pretendard, "Malgun Gothic"';
      wrap(ctx, v.heading, 1680, '800 76px Pretendard, "Malgun Gothic"').slice(0, 2).forEach((ln, i) => ctx.fillText(ln, 120, 190 + i * 96));
      const bullets = (v.bullets || []).slice(0, 5);
      ctx.font = '500 56px Pretendard, "Malgun Gothic"';
      bullets.forEach((b, i) => {
        const y = 420 + i * 118;
        ctx.fillStyle = C.accent; ctx.fillRect(130, y - 40, 18, 18);
        ctx.fillStyle = C.text;
        wrap(ctx, b, 1560, '500 56px Pretendard, "Malgun Gothic"').slice(0, 1).forEach(ln => ctx.fillText(ln, 190, y));
      });
    } else if (v.type === 'card') {
      ctx.textAlign = 'center';
      if (v.emoji) { ctx.font = '140px "Segoe UI Emoji", Pretendard'; ctx.fillText(v.emoji.slice(0, 4), W / 2, 230); }
      ctx.fillStyle = C.dim; ctx.font = '600 56px Pretendard, "Malgun Gothic"';
      ctx.fillText((v.heading || '').slice(0, 30), W / 2, v.emoji ? 360 : 300);
      ctx.fillStyle = C.gold; ctx.font = '900 190px Pretendard, "Malgun Gothic"';
      const big = (v.bigText || '').slice(0, 14);
      ctx.fillText(big, W / 2, v.emoji ? 660 : 620);
      if (v.sub) { ctx.fillStyle = C.text; ctx.font = '500 50px Pretendard, "Malgun Gothic"'; ctx.fillText(v.sub.slice(0, 44), W / 2, v.emoji ? 810 : 780); }
    } else if (v.type === 'keyword') {
      // 초대형 키워드 장면 — 실측 로직: 한 장면 = 한 키워드(2~8자), 무음 시청도 이해되게
      ctx.textAlign = 'center';
      if (v.emoji) { ctx.font = '210px "Segoe UI Emoji", Pretendard'; ctx.fillText(v.emoji.slice(0, 4), W / 2, 330); }
      const kw = (v.heading || '').slice(0, 10);
      let px = kw.length <= 4 ? 300 : kw.length <= 6 ? 240 : 190;
      ctx.font = `900 ${px}px Pretendard, "Malgun Gothic"`;
      while (ctx.measureText(kw).width > W - 200 && px > 90) { px -= 10; ctx.font = `900 ${px}px Pretendard, "Malgun Gothic"`; }
      const ky = v.emoji ? 640 : 560;
      // 외곽선 + 본문
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#000'; ctx.lineWidth = 26;
      ctx.strokeText(kw, W / 2, ky);
      ctx.fillStyle = C.text;
      ctx.fillText(kw, W / 2, ky);
      // 골드 언더라인 바
      const uw = Math.min(W - 300, ctx.measureText(kw).width);
      ctx.fillStyle = C.gold;
      ctx.fillRect(W / 2 - uw / 2, ky + 42, uw, 16);
      if (v.sub) {
        ctx.fillStyle = C.dim; ctx.font = '500 54px Pretendard, "Malgun Gothic"';
        ctx.fillText(v.sub.slice(0, 40), W / 2, ky + 150);
      }
    } else if (v.type === 'chart') {
      ctx.fillStyle = C.text; ctx.font = '800 68px Pretendard, "Malgun Gothic"';
      wrap(ctx, v.heading, 1680, '800 68px Pretendard, "Malgun Gothic"').slice(0, 1).forEach(ln => ctx.fillText(ln, 120, 170));
      let data = null;
      try {
        const r = await fetch(`/api/candles?symbol=${encodeURIComponent(v.symbol || '')}&kind=daily`).then(x => x.json());
        if (r.ok) data = r;
      } catch {}
      const bx = 120, by = 260, bw = 1680, bh = 620;
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = C.line; ctx.strokeRect(bx, by, bw, bh);
      if (data?.candles?.length) {
        const cs = data.candles.map(c => c.c);
        const min = Math.min(...cs), max = Math.max(...cs);
        const up = cs[cs.length - 1] >= cs[0];
        // 그리드
        ctx.strokeStyle = 'rgba(255,255,255,.07)';
        for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(bx, by + (bh / 4) * i); ctx.lineTo(bx + bw, by + (bh / 4) * i); ctx.stroke(); }
        // 라인
        ctx.strokeStyle = up ? C.up : C.down; ctx.lineWidth = 6;
        ctx.beginPath();
        cs.forEach((c, i) => {
          const x = bx + (i / (cs.length - 1)) * (bw - 40) + 20;
          const y = max === min ? by + bh / 2 : by + bh - 30 - ((c - min) / (max - min)) * (bh - 60);
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.lineWidth = 1;
        // 현재가 라벨
        ctx.fillStyle = up ? C.up : C.down;
        ctx.font = '800 64px Pretendard, "Malgun Gothic"';
        ctx.textAlign = 'right';
        const chg = data.changePct !== undefined && data.changePct !== null ? ` (${data.changePct >= 0 ? '+' : ''}${Number(data.changePct).toFixed(2)}%)` : '';
        ctx.fillText(`${Number(data.price ?? cs[cs.length - 1]).toLocaleString()}${chg}`, bx + bw - 30, by + 90);
        ctx.textAlign = 'left';
        ctx.fillStyle = C.dim; ctx.font = '500 40px Pretendard, "Malgun Gothic"';
        ctx.fillText(`${data.name || v.symbol} · 최근 ${cs.length}일`, bx + 30, by + 80);
      } else {
        ctx.fillStyle = C.dim; ctx.font = '500 48px Pretendard, "Malgun Gothic"';
        ctx.textAlign = 'center';
        ctx.fillText('차트 데이터 조회 불가 — ' + (v.symbol || ''), W / 2, by + bh / 2);
        ctx.textAlign = 'left';
      }
      if (v.sub) { ctx.fillStyle = C.dim; ctx.font = '500 44px Pretendard, "Malgun Gothic"'; ctx.fillText(v.sub.slice(0, 60), 122, by + bh + 80); }
    } else {
      ctx.fillStyle = C.text; ctx.font = '800 90px Pretendard, "Malgun Gothic"';
      ctx.fillText((v.heading || '장면').slice(0, 20), 120, 500);
    }
  };
})();
