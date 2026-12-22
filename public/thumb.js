// 썸네일 메이커 — 1280×720 유튜브 썸네일 3스타일
(function () {
  const W = 1280, H = 720;

  function fitFont(ctx, text, maxW, basePx, weight) {
    let px = basePx;
    while (px > 40) {
      ctx.font = `${weight} ${px}px Pretendard, "Malgun Gothic", sans-serif`;
      if (ctx.measureText(text).width <= maxW) break;
      px -= 6;
    }
    return px;
  }

  function strokeFill(ctx, text, x, y, fill, strokeW) {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0a0a0f';
    ctx.lineWidth = strokeW;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  }

  // opts: {style: 'impact'|'data'|'warn', line1, line2, accent, channel}
  window.renderThumb = function (canvas, opts) {
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const { style = 'impact', line1 = '', line2 = '', accent = '', channel = '' } = opts || {};

    if (style === 'impact') {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#0b1428'); g.addColorStop(1, '#1b2b52');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // 대각 액센트 바
      ctx.save(); ctx.translate(W - 240, 0); ctx.rotate(0.22);
      ctx.fillStyle = 'rgba(77,184,255,.16)'; ctx.fillRect(0, -200, 260, H + 400);
      ctx.restore();
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      if (line1) {
        const px = fitFont(ctx, line1, W - 160, 150, '900');
        ctx.font = `900 ${px}px Pretendard, "Malgun Gothic", sans-serif`;
        strokeFill(ctx, line1, 80, 320, '#ffd24d', 22);
      }
      if (line2) {
        const px = fitFont(ctx, line2, W - 160, 110, '800');
        ctx.font = `800 ${px}px Pretendard, "Malgun Gothic", sans-serif`;
        strokeFill(ctx, line2, 80, 470, '#ffffff', 18);
      }
      if (accent) {
        ctx.font = '900 92px Pretendard, "Malgun Gothic", sans-serif';
        const aw = ctx.measureText(accent).width;
        ctx.fillStyle = '#e8322f';
        ctx.fillRect(66, 540, aw + 56, 122);
        ctx.fillStyle = '#fff';
        ctx.fillText(accent, 94, 632);
      }
    } else if (style === 'data') {
      ctx.fillStyle = '#0a0f18'; ctx.fillRect(0, 0, W, H);
      // 배경 라인 차트 모티프
      ctx.strokeStyle = 'rgba(46,229,111,.35)'; ctx.lineWidth = 10;
      ctx.beginPath();
      const pts = [0.75, 0.68, 0.72, 0.55, 0.6, 0.42, 0.5, 0.3, 0.36, 0.18];
      pts.forEach((p, i) => { const x = (i / (pts.length - 1)) * W, y = p * H; i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.07)';
      ctx.lineWidth = 2;
      for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(0, (H / 5) * i); ctx.lineTo(W, (H / 5) * i); ctx.stroke(); }
      ctx.textAlign = 'left';
      if (line1) {
        const px = fitFont(ctx, line1, W - 140, 110, '900');
        ctx.font = `900 ${px}px Pretendard, "Malgun Gothic", sans-serif`;
        strokeFill(ctx, line1, 70, 200, '#ffffff', 18);
      }
      if (accent) {
        const px = fitFont(ctx, accent, W - 300, 260, '900');
        ctx.font = `900 ${px}px Pretendard, "Malgun Gothic", sans-serif`;
        const up = !/^-/.test(accent.trim());
        strokeFill(ctx, accent, 70, 490, up ? '#2ee56f' : '#ff4757', 26);
      }
      if (line2) {
        const px = fitFont(ctx, line2, W - 140, 84, '800');
        ctx.font = `800 ${px}px Pretendard, "Malgun Gothic", sans-serif`;
        strokeFill(ctx, line2, 70, 620, '#ffd24d', 14);
      }
    } else { // warn
      ctx.fillStyle = '#12070a'; ctx.fillRect(0, 0, W, H);
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(232,50,47,.42)'); g.addColorStop(0.5, 'rgba(232,50,47,.06)'); g.addColorStop(1, 'rgba(232,50,47,.30)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#e8322f'; ctx.fillRect(0, 0, W, 16); ctx.fillRect(0, H - 16, W, 16);
      // 경고 삼각형
      ctx.fillStyle = '#ffd24d';
      ctx.beginPath(); ctx.moveTo(1090, 130); ctx.lineTo(1210, 330); ctx.lineTo(970, 330); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#12070a'; ctx.font = '900 150px Pretendard, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('!', 1090, 305);
      ctx.textAlign = 'left';
      if (line1) {
        const px = fitFont(ctx, line1, W - 420, 130, '900');
        ctx.font = `900 ${px}px Pretendard, "Malgun Gothic", sans-serif`;
        strokeFill(ctx, line1, 70, 300, '#ffffff', 20);
      }
      if (line2) {
        const px = fitFont(ctx, line2, W - 160, 110, '900');
        ctx.font = `900 ${px}px Pretendard, "Malgun Gothic", sans-serif`;
        strokeFill(ctx, line2, 70, 460, '#ffd24d', 18);
      }
      if (accent) {
        ctx.font = '900 84px Pretendard, "Malgun Gothic", sans-serif';
        const aw = ctx.measureText(accent).width;
        ctx.fillStyle = '#fff'; ctx.fillRect(66, 520, aw + 56, 112);
        ctx.fillStyle = '#e8322f'; ctx.fillText(accent, 94, 604);
      }
    }
    // 채널명
    if (channel) {
      ctx.textAlign = 'right';
      ctx.font = '700 34px Pretendard, "Malgun Gothic", sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,.6)';
      ctx.fillText(channel, W - 34, H - 34);
      ctx.textAlign = 'left';
    }
  };
})();
