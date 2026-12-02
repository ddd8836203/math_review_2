/* ==========================================================================
   國小二年級數學 — 四大 SVG 圖解與童趣 3 步詳解積木渲染器 (kids_math_g2.js)
   支援瀏覽器 (window.KidsMathG2) 與 Node.js 測試 (module.exports)
   ========================================================================== */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.KidsMathG2 = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatRubyText(str, annotateFn) {
    const s = String(str == null ? '' : str);
    if (!s) return '';
    if (typeof annotateFn === 'function') {
      return annotateFn(s);
    }
    if (root && root.G2RubyEngine && typeof root.G2RubyEngine.annotateText === 'function') {
      return root.G2RubyEngine.annotateText(s);
    }
    return esc(s);
  }

  function polarToXY(cx, cy, r, degFromTop) {
    const rad = ((degFromTop - 90) * Math.PI) / 180;
    return {
      x: Number((cx + r * Math.cos(rad)).toFixed(2)),
      y: Number((cy + r * Math.sin(rad)).toFixed(2))
    };
  }

  /**
   * 1. U8 時間：動態 SVG 鐘面 (clock_face)
   * 強制連續時針角度公式：hourAngle = (h % 12) * 30 + m * 0.5
   */
  function renderClockFace(block, annotateFn) {
    const h = Number(block.h || 12);
    const m = Number(block.m || 0);
    const showHands = block.showHands !== false;
    const showMinuteRing = block.showMinuteRing !== false;
    const hourAngle = Number(((h % 12) * 30 + m * 0.5).toFixed(2));
    const minuteAngle = Number((m * 6).toFixed(2));
    const cx = 120;
    const cy = 120;
    const R = 82;

    let sectorSvg = '';
    if (Array.isArray(block.highlightRange) && block.highlightRange.length === 2) {
      const h1 = Number(block.highlightRange[0]) % 12;
      const h2 = Number(block.highlightRange[1]) % 12;
      const a1 = h1 * 30;
      let a2 = h2 * 30;
      if (a2 <= a1) a2 += 360;
      const p1 = polarToXY(cx, cy, R - 4, a1);
      const p2 = polarToXY(cx, cy, R - 4, a2);
      const largeArc = a2 - a1 > 180 ? 1 : 0;
      sectorSvg =
        `<path class="clock-sector-highlight" d="M ${cx} ${cy} L ${p1.x} ${p1.y} ` +
        `A ${R - 4} ${R - 4} 0 ${largeArc} 1 ${p2.x} ${p2.y} Z" ` +
        `fill="rgba(251, 191, 36, 0.30)" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="4 3"/>`;
    }

    let ticks = '';
    for (let i = 0; i < 60; i++) {
      const ang = i * 6;
      const isMajor = i % 5 === 0;
      const pOut = polarToXY(cx, cy, R, ang);
      const pIn = polarToXY(cx, cy, isMajor ? R - 9 : R - 4, ang);
      ticks += `<line x1="${pIn.x}" y1="${pIn.y}" x2="${pOut.x}" y2="${pOut.y}" stroke="${isMajor ? '#1e293b' : '#94a3b8'}" stroke-width="${isMajor ? 2.4 : 1.1}"/>`;
    }

    let nums = '';
    let minRing = '';
    for (let n = 1; n <= 12; n++) {
      const ang = n * 30;
      const pNum = polarToXY(cx, cy, R - 21, ang);
      nums += `<text x="${pNum.x}" y="${pNum.y}" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="800" fill="#0f172a">${n}</text>`;
      if (showMinuteRing) {
        const minLabel = n === 12 ? '60(00)' : String(n * 5);
        const pMin = polarToXY(cx, cy, R + 16, ang);
        minRing += `<text x="${pMin.x}" y="${pMin.y}" text-anchor="middle" dominant-baseline="central" font-size="10.5" font-weight="700" fill="#2563eb">${minLabel}</text>`;
      }
    }

    let handsSvg = '';
    if (showHands) {
      const pHour = polarToXY(cx, cy, 45, hourAngle);
      const pMinHand = polarToXY(cx, cy, 67, minuteAngle);
      handsSvg =
        `<line data-hand="hour" data-angle="${hourAngle}" x1="${cx}" y1="${cy}" x2="${pHour.x}" y2="${pHour.y}" stroke="#dc2626" stroke-width="5.5" stroke-linecap="round"/>` +
        `<line data-hand="minute" data-angle="${minuteAngle}" x1="${cx}" y1="${cy}" x2="${pMinHand.x}" y2="${pMinHand.y}" stroke="#2563eb" stroke-width="3.4" stroke-linecap="round"/>` +
        `<circle cx="${cx}" cy="${cy}" r="5.5" fill="#0f172a"/>`;
    } else {
      handsSvg = `<circle cx="${cx}" cy="${cy}" r="4.5" fill="#0f172a"/>`;
    }

    const svg =
      `<svg class="km-svg km-clock-svg" viewBox="0 0 240 240" width="210" height="210" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="鐘面圖">` +
      `<circle cx="${cx}" cy="${cy}" r="${R}" fill="#ffffff" stroke="#334155" stroke-width="3"/>` +
      sectorSvg + ticks + nums + minRing + handsSvg +
      `</svg>`;

    const legend = showHands
      ? `<div class="km-clock-legend"><span class="legend-hour">🔴 短針＝時針</span><span class="legend-min">🔵 長針＝分針</span></div>`
      : `<div class="km-clock-legend"><span>✏️ 請在空白鐘面畫出短針（紅）和長針（藍）</span></div>`;
    const cap = block.caption ? `<div class="km-caption">${formatRubyText(block.caption, annotateFn)}</div>` : '';
    return `<div class="km-block km-clock-wrap">${svg}${legend}${cap}</div>`;
  }

  /**
   * 2. U7 & U9 乘法：盤子分組 SVG + 【每份】×【幾份】雙色徽章 (mul_groups)
   */
  function renderMulGroups(block, annotateFn) {
    const perGroup = Math.max(1, Number(block.perGroup || 2));
    const groupCount = Math.max(1, Number(block.groupCount || 3));
    const unitItem = block.unitItem || '個';
    const unitGroup = block.unitGroup || '盤';
    const showOrderBadge = block.showOrderBadge !== false;
    const total = perGroup * groupCount;

    const maxShowGroups = Math.min(groupCount, 10);
    const cols = Math.min(maxShowGroups, 5);
    const rows = Math.ceil(maxShowGroups / cols);
    const cellW = 86;
    const cellH = 68;
    const svgW = Math.max(260, cols * cellW + 20);
    const svgH = rows * cellH + 16;

    let groupsSvg = '';
    for (let g = 0; g < maxShowGroups; g++) {
      const gx = 10 + (g % cols) * cellW;
      const gy = 8 + Math.floor(g / cols) * cellH;
      groupsSvg += `<rect x="${gx + 4}" y="${gy + 4}" width="${cellW - 8}" height="${cellH - 8}" rx="12" fill="#fff7ed" stroke="#f97316" stroke-width="2"/>`;
      const dotCols = Math.min(perGroup, 5);
      const dotRows = Math.ceil(perGroup / dotCols);
      const r = perGroup > 6 ? 4.2 : 5.4;
      const spacingX = (cellW - 22) / Math.max(dotCols, 1);
      const spacingY = (cellH - 22) / Math.max(dotRows, 1);
      for (let d = 0; d < Math.min(perGroup, 10); d++) {
        const dc = d % dotCols;
        const dr = Math.floor(d / dotCols);
        const dx = gx + 15 + dc * spacingX;
        const dy = gy + 17 + dr * spacingY;
        groupsSvg += `<circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="${r}" fill="#ec4899" stroke="#be185d" stroke-width="1"/>`;
      }
    }

    const svg = `<svg class="km-svg" viewBox="0 0 ${svgW} ${svgH}" xmlns="http://www.w3.org/2000/svg">${groupsSvg}</svg>`;
    const badgeHtml = showOrderBadge
      ? `<div class="km-mul-badge-row">` +
        `<span class="km-badge-per">每份 ${perGroup} ${esc(unitItem)}（被乘數）</span>` +
        `<span class="km-badge-op">×</span>` +
        `<span class="km-badge-cnt">${groupCount} 份/${esc(unitGroup)}（乘數）</span>` +
        `<span class="km-badge-op">＝</span>` +
        `<span class="km-badge-total">共 ${total} ${esc(unitItem)}</span>` +
        `</div>`
      : '';
    const cap = block.caption ? `<div class="km-caption">${formatRubyText(block.caption, annotateFn)}</div>` : '';
    return `<div class="km-block km-mul-wrap">${svg}${badgeHtml}${cap}</div>`;
  }

  /**
   * 3. U9 倍數差陣列對比圖 (mul_diff_grid)
   * 例：6 × 8 比 6 × 6 多 2 排 6 ＝ 12
   */
  function renderMulDiffGrid(block, annotateFn) {
    const base = Math.max(1, Number(block.base || 6));
    const countA = Math.max(1, Number(block.countA || 8));
    const countB = Math.max(1, Number(block.countB || 6));
    const maxCnt = Math.max(countA, countB);
    const minCnt = Math.min(countA, countB);
    const diff = maxCnt - minCnt;

    const cell = 18;
    const gap = 4;
    const padX = 16;
    const padY = 14;
    const svgW = Math.max(280, padX * 2 + maxCnt * (cell + gap));
    const svgH = padY * 2 + base * (cell + gap) + 18;

    let rects = '';
    for (let c = 0; c < maxCnt; c++) {
      const isExtra = c >= minCnt;
      for (let r = 0; r < base; r++) {
        const x = padX + c * (cell + gap);
        const y = padY + r * (cell + gap);
        rects += `<rect class="${isExtra ? 'mul-diff-extra' : 'mul-diff-base'}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="4" fill="${isExtra ? '#fb7185' : '#93c5fd'}" stroke="${isExtra ? '#e11d48' : '#2563eb'}" stroke-width="1.3"/>`;
      }
    }
    const extraX = padX + minCnt * (cell + gap);
    if (diff > 0) {
      rects += `<rect x="${extraX - 2}" y="${padY - 3}" width="${diff * (cell + gap)}" height="${base * (cell + gap) + 2}" rx="6" fill="none" stroke="#e11d48" stroke-width="2" stroke-dasharray="4 3"/>`;
    }
    const labelText = `藍區 ${base} × ${minCnt} ＝ ${base * minCnt} ｜ 紅框多 ${diff} 排 ${base} ＝ ${base * diff}`;
    const svg = `<svg class="km-svg" viewBox="0 0 ${svgW} ${svgH}" xmlns="http://www.w3.org/2000/svg">${rects}</svg>`;
    const capText = block.caption || labelText;
    return `<div class="km-block km-diff-wrap">${svg}<div class="km-caption">${formatRubyText(capText, annotateFn)}</div></div>`;
  }

  /**
   * 4. U6 加減兩步驟流程卡（支援並列做法 A / 做法 B）(two_step_flow)
   */
  function renderTwoStepFlow(block, annotateFn) {
    if (block.methodA && block.methodB) {
      const renderSide = (m, cls) =>
        `<div class="km-method-card ${cls}">` +
        `<div class="km-method-title">${formatRubyText(m.title || '', annotateFn)}</div>` +
        `<div class="km-step-pill"><span class="step-tag">① 先算</span><span class="step-eq">${formatRubyText(m.step1 || '', annotateFn)}</span></div>` +
        `<div class="km-step-arrow">⬇</div>` +
        `<div class="km-step-pill"><span class="step-tag">② 再算</span><span class="step-eq">${formatRubyText(m.step2 || '', annotateFn)}</span></div>` +
        `</div>`;
      return (
        `<div class="km-block km-dual-methods">` +
        renderSide(block.methodA, 'method-a') +
        renderSide(block.methodB, 'method-b') +
        `</div>`
      );
    }
    const s1 = block.step1 || '';
    const s2 = block.step2 || '';
    return (
      `<div class="km-block km-single-flow">` +
      `<div class="km-step-pill"><span class="step-tag">① 先算</span><span class="step-eq">${formatRubyText(s1, annotateFn)}</span></div>` +
      `<div class="km-step-arrow">➔</div>` +
      `<div class="km-step-pill"><span class="step-tag">② 再算</span><span class="step-eq">${formatRubyText(s2, annotateFn)}</span></div>` +
      `</div>`
    );
  }

  /**
   * 5. U6 兒童進位／借位直式加減 (vertical_addsub)
   */
  function renderVerticalAddSub(block, annotateFn) {
    const op = block.op === '-' || block.op === '－' ? '－' : '＋';
    const a = Number(block.a || 0);
    const b = Number(block.b || 0);
    const res = block.result != null ? Number(block.result) : (op === '＋' ? a + b : a - b);
    const aStr = String(a);
    const bStr = String(b);
    const rStr = String(res);
    const cols = Math.max(aStr.length, bStr.length, rStr.length) + 1;

    const padDigits = (s) => {
      const arr = s.split('');
      while (arr.length < cols - 1) arr.unshift('');
      return arr;
    };
    const dA = padDigits(aStr);
    const dB = padDigits(bStr);
    const dR = padDigits(rStr);

    let carryNotes = Array(cols - 1).fill('');
    if (block.showCarryBorrow !== false && dA.length >= 2) {
      const aOnes = a % 10;
      const bOnes = b % 10;
      if (op === '＋' && aOnes + bOnes >= 10) {
        carryNotes[dA.length - 2] = '<span class="v-carry">進 1</span>';
      } else if (op === '－' && aOnes < bOnes) {
        carryNotes[dA.length - 1] = '<span class="v-borrow">借 10</span>';
      }
    }

    const rowHtml = (cells, extraCls) =>
      cells.map((c) => `<span class="v-cell ${extraCls || ''}">${esc(c)}</span>`).join('');

    const cap = block.caption ? `<div class="km-caption">${formatRubyText(block.caption, annotateFn)}</div>` : '';
    return (
      `<div class="km-block km-vertical-wrap">` +
      `<div class="v-math-grid" style="grid-template-columns: repeat(${cols}, minmax(24px, 34px));">` +
      `<span class="v-cell"></span>` + carryNotes.map((n) => `<span class="v-cell v-note">${n}</span>`).join('') +
      `<span class="v-cell"></span>` + rowHtml(dA, 'v-digit') +
      `<span class="v-cell v-op">${op}</span>` + rowHtml(dB, 'v-digit') +
      `<span class="v-line" style="grid-column: 1 / -1;"></span>` +
      `<span class="v-cell"></span>` + rowHtml(dR, 'v-digit v-res') +
      `</div>${cap}</div>`
    );
  }

  /**
   * 6. U10 面的大小比較：方格／半格三角形／圓形鋪排圖 (area_grid)
   */
  function renderAreaGrid(block, annotateFn) {
    const mode = block.mode || 'grid';
    const cols = Math.max(2, Number(block.cols || 4));
    const rows = Math.max(1, Number(block.rows || 2));
    const cell = 30;
    const pad = 16;
    const svgW = cols * cell + pad * 2;
    const svgH = rows * cell + pad * 2;

    let shapes = '';
    if (mode === 'circle_gap') {
      const r = cell / 2;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const cx = pad + col * cell + r;
          const cy = pad + row * cell + r;
          shapes += `<circle cx="${cx}" cy="${cy}" r="${r - 1}" fill="#bae6fd" stroke="#0284c7" stroke-width="1.5"/>`;
          if (col < cols - 1 && row < rows - 1) {
            shapes += `<circle class="area-gap-ring" cx="${cx + r}" cy="${cy + r}" r="4.5" fill="none" stroke="#dc2626" stroke-width="2"/>`;
          }
        }
      }
    } else {
      const fullCells = Number(block.fullCells != null ? block.fullCells : cols * rows);
      const halfTriangles = Number(block.halfTriangles || 0);
      let drawnFull = 0;
      let drawnTri = 0;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const x = pad + col * cell;
          const y = pad + row * cell;
          shapes += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="#f8fafc" stroke="#94a3b8" stroke-width="1"/>`;
          if (drawnFull < fullCells) {
            shapes += `<rect class="area-full" x="${x + 1}" y="${y + 1}" width="${cell - 2}" height="${cell - 2}" fill="#6ee7b7" stroke="#059669" stroke-width="1.4"/>`;
            drawnFull++;
          } else if (drawnTri < halfTriangles) {
            shapes += `<polygon class="area-tri" points="${x + 1},${y + 1} ${x + cell - 1},${y + 1} ${x + 1},${y + cell - 1}" fill="#fde047" stroke="#ca8a04" stroke-width="1.4"/>`;
            drawnTri++;
          }
        }
      }
    }

    const svg = `<svg class="km-svg" viewBox="0 0 ${svgW} ${svgH}" xmlns="http://www.w3.org/2000/svg">${shapes}</svg>`;
    const cap = block.caption ? `<div class="km-caption">${formatRubyText(block.caption, annotateFn)}</div>` : '';
    return `<div class="km-block km-area-wrap">${svg}${cap}</div>`;
  }

  function renderStepBlock(block, annotateFn) {
    if (!block || typeof block !== 'object') return '';
    switch (block.type) {
      case 'clock_face':
        return renderClockFace(block, annotateFn);
      case 'mul_groups':
        return renderMulGroups(block, annotateFn);
      case 'mul_diff_grid':
        return renderMulDiffGrid(block, annotateFn);
      case 'two_step_flow':
        return renderTwoStepFlow(block, annotateFn);
      case 'vertical_addsub':
        return renderVerticalAddSub(block, annotateFn);
      case 'area_grid':
        return renderAreaGrid(block, annotateFn);
      case 'svg': {
        const cap = block.caption ? `<div class="km-caption">${formatRubyText(block.caption, annotateFn)}</div>` : '';
        return `<div class="km-block km-custom-svg">${block.svg || ''}${cap}</div>`;
      }
      case 'eq':
        return `<div class="km-block km-eq-block">${formatRubyText(block.text || '', annotateFn)}</div>`;
      case 'answer':
        return `<div class="km-block km-answer-block"><span class="ans-badge">✅ 答案</span><span>${formatRubyText(block.text || '', annotateFn)}</span></div>`;
      case 'text':
      default:
        return `<div class="km-block km-text-block">${formatRubyText(block.text || '', annotateFn)}</div>`;
    }
  }

  /**
   * 渲染「童趣 3 步圖解 ＋ 折疊家長陪讀小抄」詳解卡
   */
  function renderFriendlyExplanation(q, pickedIndex, opts) {
    const o = opts || {};
    const annotateFn = o.annotateFn;
    const isCorrect = pickedIndex != null && q.choiceStyle !== 'handdraw' && Number(pickedIndex) === Number(q.answer);

    // 1. 抓線索彩色膠囊
    const chips = Array.isArray(q.clueChips) ? q.clueChips : [];
    const cluesHtml = chips.length
      ? `<div class="exp-step-card exp-clues">` +
        `<div class="exp-step-head">🖍️ ${formatRubyText('第 1 步：抓線索（畫重點）', annotateFn)}</div>` +
        `<div class="clue-chip-row">${chips.map((c) => `<span class="clue-chip">${formatRubyText(c, annotateFn)}</span>`).join('')}</div>` +
        `</div>`
      : '';

    // 2. 看圖懂算理
    const stepsHtml = Array.isArray(q.steps)
      ? `<div class="exp-step-card exp-visual">` +
        `<div class="exp-step-head">🎨 ${formatRubyText('第 2 步：看圖懂算理', annotateFn)}</div>` +
        `<div class="exp-blocks-stack">${q.steps.map((b) => renderStepBlock(b, annotateFn)).join('')}</div>` +
        `</div>`
      : '';

    // 3. 一句口訣 + 單焦點錯項抓包
    let trapFocusHtml = '';
    const da = q.distractorAnalysis || {};
    if (q.choiceStyle === 'handdraw') {
      const mistakes = Array.isArray(da.COMMON_MISTAKES) ? da.COMMON_MISTAKES : (Array.isArray(q.commonMistakes) ? q.commonMistakes : []);
      if (mistakes.length) {
        trapFocusHtml = `<div class="exp-trap-box">${mistakes.map((m) => `<div>⚠️ ${formatRubyText(m, annotateFn)}</div>`).join('')}</div>`;
      }
    } else if (pickedIndex != null && !isCorrect && da[pickedIndex]) {
      const pickedLabel = q.options && q.options[pickedIndex] != null ? q.options[pickedIndex] : '';
      trapFocusHtml =
        `<div class="exp-trap-box picked-focus">` +
        `<div class="trap-title">❌ ${formatRubyText('抓到了！你剛選「' + pickedLabel + '」的小陷阱：', annotateFn)}</div>` +
        `<div class="trap-msg">${formatRubyText(da[pickedIndex], annotateFn)}</div>` +
        `</div>`;
    } else if (Object.keys(da).length) {
      const firstKey = Object.keys(da).find((k) => Number(k) !== Number(q.answer));
      if (firstKey != null && da[firstKey]) {
        trapFocusHtml = `<div class="exp-trap-box">⚠️ ${formatRubyText('小心陷阱：' + da[firstKey], annotateFn)}</div>`;
      }
    }

    const mnemonicHtml =
      `<div class="exp-step-card exp-mnemonic">` +
      `<div class="exp-step-head">💡 ${formatRubyText('第 3 步：一句口訣', annotateFn)}</div>` +
      `<div class="mnemonic-pill">${formatRubyText(q.mnemonic || '', annotateFn)}</div>` +
      trapFocusHtml +
      `</div>`;

    // 4. 預設折疊家長陪讀小抄
    const pg = q.parentGuide || {};
    const parentHtml = (pg.focus || pg.homeTip || pg.variation)
      ? `<details class="exp-parent-guide">` +
        `<summary>👨‍👩‍👦 家長陪讀小抄（點開看課綱重點與實物引導）</summary>` +
        `<div class="parent-guide-body">` +
        (pg.focus ? `<div><b>🎯 課綱考點：</b>${esc(pg.focus)}</div>` : '') +
        (pg.homeTip ? `<div><b>🧸 家中實作引導：</b>${esc(pg.homeTip)}</div>` : '') +
        (pg.variation ? `<div><b>🔮 段考變形預告：</b>${esc(pg.variation)}</div>` : '') +
        `</div></details>`
      : '';

    return `<div class="friendly-exp-wrap">${cluesHtml}${stepsHtml}${mnemonicHtml}${parentHtml}</div>`;
  }

  return {
    renderClockFace: renderClockFace,
    renderMulGroups: renderMulGroups,
    renderMulDiffGrid: renderMulDiffGrid,
    renderTwoStepFlow: renderTwoStepFlow,
    renderVerticalAddSub: renderVerticalAddSub,
    renderAreaGrid: renderAreaGrid,
    renderStepBlock: renderStepBlock,
    renderFriendlyExplanation: renderFriendlyExplanation
  };
});
