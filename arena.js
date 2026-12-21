/* ==========================================================================
   國小二年級數學特訓 — 考場核心 (arena.js)
   支援：每回預設 8 題短衝刺、三層級聯篩選、handdraw 手繪自評、題組 group、
         G2TTS 念題目、童趣 3 步圖解、46x42px 熱力題號盤與即時紀錄
   ========================================================================== */
(function (root) {
  'use strict';

  const BOARD_SORT_KEY = 'g2_math_board_sort';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function shuffleArray(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  function heatClass(okCnt, errCnt) {
    const net = (errCnt || 0) - (okCnt || 0);
    if (net >= 3) return 'heat-hot2';
    if (net >= 1) return 'heat-hot1';
    if (errCnt > 0 && net === 0) return 'heat-warm';
    if (okCnt >= 2 && errCnt === 0) return 'heat-master';
    if (okCnt >= 1) return 'heat-cool';
    return '';
  }

  function stripLeadingNo(text) {
    if (root.PrintQRCore && typeof root.PrintQRCore.stripLeadingQuestionNumber === 'function') {
      return root.PrintQRCore.stripLeadingQuestionNumber(text);
    }
    return String(text || '').replace(/^\s*\d+[.．、]\s+/, '');
  }

  function mountArena(containerEl, ctx) {
    const bank = Array.isArray(ctx.bank) ? ctx.bank : [];
    const init = ctx.initialFilter || {};
    const defaultCount = 8;

    const ALL_TRACKS = ['textbook', 'trap', 'morning', 'exam'];
    const ALL_BANDS = ['basic', 'standard', 'challenge'];

    function getTrackForQ(q) {
      return q.sourceType === 'exam' ? 'exam' : (q.track || 'textbook');
    }

    function getBandForQ(q) {
      const lv = Number((q && q.level) || 1);
      if (lv <= 2) return 'basic';
      if (lv <= 4) return 'standard';
      return 'challenge';
    }

    const initTracks = Array.isArray(init.tracks) && init.tracks.length
      ? init.tracks.slice()
      : (init.track && init.track !== 'ALL' ? [init.track] : ALL_TRACKS.slice());
    const initBands = Array.isArray(init.bands) && init.bands.length
      ? init.bands.slice()
      : ALL_BANDS.slice();

    const state = {
      unitId: init.unitId || 'ALL',
      tracks: initTracks,
      bands: initBands,
      schoolId: init.schoolId || 'ALL',
      mode: init.mode || 'practice', // practice | exam | blind | qr_sheet | error_book
      sliceCount: init.count || defaultCount,
      fixedIds: Array.isArray(init.fixedIds) ? init.fixedIds : null,
      showConfig: !init.autoStart,
      quizList: [],
      cursor: 0,
      answers: {},       // key: qId or qId__subIdx -> { res, picked, startTime, elapsedSec }
      handdrawOpen: {},  // key -> true
      blindRevealed: {}, // key -> true
      drawerOpen: true,
      sortMode: root.BoardSortCore ? root.BoardSortCore.loadMode(BOARD_SORT_KEY, 'id') : 'id',
      startedAt: Date.now(),
      finished: false
    };

    function getBoardSortOpts() {
      const countsOk = (ctx.userData && ctx.userData.correctCounts) || {};
      const countsErr = (ctx.userData && ctx.userData.errorCounts) || {};
      return {
        getId: (q) => q.id,
        getStats: (q) => ({
          ok: countsOk[q.id] || 0,
          err: countsErr[q.id] || 0
        })
      };
    }

    function getFilteredPool() {
      if (state.fixedIds && state.fixedIds.length > 0) {
        const map = new Map(bank.map((q) => [q.id, q]));
        return state.fixedIds.map((id) => map.get(id)).filter(Boolean);
      }
      return bank.filter((q) => {
        if (state.unitId === 'ERROR_BOOK') {
          if (!(ctx.userData.errorBook || []).includes(q.id)) return false;
        } else if (state.unitId === 'EXAM_FINAL') {
          if (q.sourceType !== 'exam') return false;
          if (state.schoolId !== 'ALL' && q.schoolId !== state.schoolId) return false;
        } else if (state.unitId !== 'ALL') {
          const matchesUnit = q.unitId === state.unitId ||
            q.targetUnitId === state.unitId ||
            (Array.isArray(q.unitRefs) && q.unitRefs.includes(state.unitId));
          if (!matchesUnit) return false;
        }
        if (state.tracks.length > 0 && state.tracks.length < ALL_TRACKS.length) {
          if (!state.tracks.includes(getTrackForQ(q))) return false;
        }
        if (state.bands.length > 0 && state.bands.length < ALL_BANDS.length) {
          if (!state.bands.includes(getBandForQ(q))) return false;
        }
        return true;
      });
    }

    function startSession() {
      if (root.G2TTS) root.G2TTS.stop();
      const pool = getFilteredPool();
      if (pool.length === 0) {
        ctx.toast('目前篩選範圍沒有題目，請放寬條件試試看！');
        return;
      }
      let sessionList;
      if (state.fixedIds && state.fixedIds.length > 0) {
        sessionList = pool;
      } else {
        const ordered = state.unitId === 'EXAM_FINAL' && state.schoolId !== 'ALL'
          ? pool.slice()
          : shuffleArray(pool);
        const take = state.sliceCount === 'ALL' ? ordered.length : Math.min(Number(state.sliceCount) || defaultCount, ordered.length);
        sessionList = ordered.slice(0, take);
      }
      const isQrLocked = !!(state.fixedIds && state.fixedIds.length > 0);
      if (root.BoardSortCore) {
        const withOrig = root.BoardSortCore.attachOrigNo(sessionList, { force: true });
        state.quizList = isQrLocked
          ? withOrig
          : root.BoardSortCore.sortItems(withOrig, state.sortMode, getBoardSortOpts());
      } else {
        state.quizList = sessionList;
      }
      state.cursor = 0;
      state.answers = {};
      state.handdrawOpen = {};
      state.blindRevealed = {};
      state.finished = false;
      state.showConfig = false;
      state.startedAt = Date.now();
      render();
    }

    function getUnitTitle(uid) {
      if (uid === 'EXAM_FINAL') return '🏆 期末名校真題';
      if (uid === 'ERROR_BOOK') return '🔥 個人錯題本';
      const u = (ctx.units || []).find((x) => x.id === uid);
      return u ? `${u.icon} ${u.title}` : uid;
    }

    function renderFilterPanel() {
      const pool = getFilteredPool();
      const schools = Array.from(new Set(bank.filter((q) => q.sourceType === 'exam').map((q) => JSON.stringify({ id: q.schoolId, title: q.examTitle || q.schoolId })))).map((s) => JSON.parse(s));

      const unitChips = [
        { id: 'ALL', label: '📚 全部範圍' },
        ...(ctx.units || []).map((u) => ({ id: u.id, label: `${u.icon} ${u.id} ${u.title}` })),
        { id: 'EXAM_FINAL', label: '🏆 15校期末卷' },
        { id: 'ERROR_BOOK', label: `🔥 錯題本 (${(ctx.userData.errorBook || []).length})` }
      ];

      const trackChips = [
        { id: 'textbook', label: '📖 課本圖解' },
        { id: 'trap', label: '🎯 段考陷阱' },
        { id: 'morning', label: '🧠 早餐數感' },
        { id: 'exam', label: '🏫 名校真題' }
      ];

      const bandChips = [
        { id: 'basic', label: '🟢 基礎 (L1~L2)' },
        { id: 'standard', label: '🟡 進階陷阱 (L3~L4)' },
        { id: 'challenge', label: '🔴 數感挑戰 (L5)' }
      ];

      const countChips = [
        { id: 8, label: '8 題（短衝刺）' },
        { id: 10, label: '10 題' },
        { id: 15, label: '15 題' },
        { id: 'ALL', label: `全部 (${pool.length})` }
      ];

      return (
        `<div class="arena-filter-card">` +
        `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;">` +
        `<h2 style="margin:0;font-size:18px;">🎯 挑選今天要練的題目</h2>` +
        `<button type="button" class="btn sm" id="arena-back-home">← 回首頁</button>` +
        `</div>` +
        `<div class="filter-row"><span class="filter-label">單元範圍</span>` +
        unitChips.map((c) => `<button type="button" class="chip-btn ${state.unitId === c.id ? 'active' : ''}" data-unit="${c.id}">${esc(c.label)}</button>`).join('') +
        `</div>` +
        (state.unitId === 'EXAM_FINAL'
          ? `<div class="filter-row"><span class="filter-label">選擇學校</span>` +
            `<button type="button" class="chip-btn ${state.schoolId === 'ALL' ? 'active' : ''}" data-school="ALL">全部 15 校隨機</button>` +
            schools.map((s) => `<button type="button" class="chip-btn ${state.schoolId === s.id ? 'active' : ''}" data-school="${esc(s.id)}">${esc(s.title)}</button>`).join('') +
            `</div>`
          : '') +
        `<div class="filter-row"><span class="filter-label">題庫類型</span>` +
        `<button type="button" class="chip-btn ${state.tracks.length === ALL_TRACKS.length ? 'active' : ''}" data-track-all="1">全選類型</button>` +
        trackChips.map((c) => `<button type="button" class="chip-btn ${state.tracks.includes(c.id) ? 'active' : ''}" data-track="${c.id}">${esc(c.label)}</button>`).join('') +
        `</div>` +
        `<div class="filter-row"><span class="filter-label">難度選擇</span>` +
        `<button type="button" class="chip-btn ${state.bands.length === ALL_BANDS.length ? 'active' : ''}" data-band-all="1">全部難度</button>` +
        bandChips.map((c) => `<button type="button" class="chip-btn ${state.bands.includes(c.id) ? 'active' : ''}" data-band="${c.id}">${esc(c.label)}</button>`).join('') +
        `</div>` +
        `<div class="filter-row"><span class="filter-label">練習模式</span>` +
        `<button type="button" class="chip-btn ${state.mode === 'practice' ? 'active' : ''}" data-mode="practice">💡 即時看圖解</button>` +
        `<button type="button" class="chip-btn ${state.mode === 'blind' ? 'active' : ''}" data-mode="blind">🙈 盲答遮罩（先想再選）</button>` +
        `<button type="button" class="chip-btn ${state.mode === 'exam' ? 'active' : ''}" data-mode="exam">📝 模擬考（交卷再對答案）</button>` +
        `</div>` +
        `<div class="filter-row"><span class="filter-label">每回題數</span>` +
        countChips.map((c) => `<button type="button" class="chip-btn ${String(state.sliceCount) === String(c.id) ? 'active' : ''}" data-count="${c.id}">${esc(c.label)}</button>`).join('') +
        `</div>` +
        `<div style="margin-top:14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">` +
        `<span style="font-size:13.5px;color:#475569;font-weight:700;">目前符合條件：<strong>${pool.length}</strong> 題</span>` +
        `<button type="button" class="btn primary" id="arena-start-btn" ${pool.length === 0 ? 'disabled' : ''}>🚀 開始練習</button>` +
        `</div></div>`
      );
    }

    function renderVisualStem(node) {
      let html = '';
      if (node.stemVisual && root.KidsMathG2) {
        html += `<div class="q-visual-box">${root.KidsMathG2.renderStepBlock(node.stemVisual, ctx.annotate)}</div>`;
      }
      if (node.questionSvg) {
        html += `<div class="q-visual-box">${node.questionSvg}</div>`;
      }
      const imgSrc = node.questionImage || node.stemImage;
      if (imgSrc) {
        html += `<div class="q-visual-box"><img src="${esc(imgSrc)}" alt="題目附圖"></div>`;
      }
      return html;
    }

    function renderSingleInteractive(node, key, qParent, isSub) {
      const style = node.choiceStyle || 'standard';
      const ansRec = state.answers[key];
      const isExamMode = state.mode === 'exam' && !state.finished;
      const showResult = !!ansRec && (!isExamMode || state.finished);
      const isBlindHidden = state.mode === 'blind' && !state.blindRevealed[key] && !ansRec;
      const stemText = stripLeadingNo(node.question || '');

      let bodyHtml = '';
      if (isSub) {
        bodyHtml +=
          `<div class="q-meta-row">` +
          `<span class="q-tag">${esc(node.label || '小題')}</span>` +
          (root.G2TTS && root.G2TTS.isSupported() ? `<button type="button" class="tts-btn" data-tts-key="${esc(key)}">🔊 念這小題</button>` : '') +
          `</div>` +
          `<div class="q-text" data-tts-target="${esc(key)}">${ctx.annotate(stemText)}</div>` +
          renderVisualStem(node);
      }

      if (style === 'handdraw') {
        const opened = !!state.handdrawOpen[key] || showResult;
        bodyHtml +=
          `<div class="handdraw-box">` +
          `<div style="font-weight:900;font-size:15px;margin-bottom:8px;">✏️ ${ctx.annotate('請先拿紙筆或直接在畫面上比畫好，再點開看解答！')}</div>` +
          (!opened ? `<button type="button" class="btn amber" data-reveal-handdraw="${esc(key)}">👁️ 我畫好了，對照參考圖解</button>` : '') +
          `</div>`;

        if (opened) {
          bodyHtml +=
            `<div class="handdraw-ref-box">` +
            `<div style="font-weight:900;color:#15803d;margin-bottom:8px;">✅ 參考作圖正解</div>` +
            `${node.figureSvg || ''}` +
            `</div>`;
          if (!ansRec) {
            bodyHtml +=
              `<div class="self-rate-row">` +
              `<button type="button" class="btn" style="background:#dcfce7;border-color:#16a34a;" data-self-rate="${esc(key)}" data-res="ok">👍 我畫對了</button>` +
              `<button type="button" class="btn" style="background:#fef3c7;border-color:#d97706;" data-self-rate="${esc(key)}" data-res="slow">⏳ 畫對但想很久</button>` +
              `<button type="button" class="btn" style="background:#fee2e2;border-color:#dc2626;" data-self-rate="${esc(key)}" data-res="bad">❌ 我畫錯了</button>` +
              `</div>`;
          } else {
            const labelMap = { ok: '👍 已標記：畫對了', slow: '⏳ 已標記：想很久', bad: '❌ 已標記：畫錯了（已加入錯題本）' };
            bodyHtml += `<div style="margin-top:8px;font-weight:900;text-align:center;color:#334155;">${labelMap[ansRec.res] || ''}</div>`;
          }
          bodyHtml += root.KidsMathG2.renderFriendlyExplanation(
            Object.assign({}, qParent, node),
            null,
            { annotateFn: ctx.annotate }
          );
        }
      } else if (isBlindHidden) {
        bodyHtml +=
          `<div class="blind-mask-box">` +
          `<div style="font-weight:800;margin-bottom:10px;">🙈 先在紙上或心裡算出答案，再點開選項！</div>` +
          `<button type="button" class="btn primary" data-reveal-blind="${esc(key)}">👀 我算好了，顯示選項</button>` +
          `</div>`;
      } else {
        const opts = Array.isArray(node.options) ? node.options : [];
        const letters = ['A', 'B', 'C', 'D'];
        bodyHtml += `<div class="opt-list">` + opts.map((opt, idx) => {
          let cls = 'opt-btn';
          if (ansRec) {
            if (isExamMode) {
              if (Number(ansRec.picked) === idx) cls += ' opt-pending';
            } else {
              if (idx === Number(node.answer)) cls += ' is-correct';
              else if (Number(ansRec.picked) === idx) cls += ' is-wrong';
            }
          }
          const optHtml = ctx.annotate(String(opt));
          return (
            `<button type="button" class="${cls}" data-pick-key="${esc(key)}" data-opt-idx="${idx}" ${ansRec && !isExamMode ? 'disabled' : ''}>` +
            `<span class="opt-key">${letters[idx] || idx + 1}</span>` +
            `<span class="opt-text">${optHtml}</span>` +
            `</button>`
          );
        }).join('') + `</div>`;

        if (showResult) {
          bodyHtml += root.KidsMathG2.renderFriendlyExplanation(
            Object.assign({}, qParent, node),
            ansRec.picked,
            { annotateFn: ctx.annotate }
          );
        }
      }

      return isSub ? `<div class="subq-card">${bodyHtml}</div>` : bodyHtml;
    }

    function renderDrawer() {
      const countsOk = ctx.userData.correctCounts || {};
      const countsErr = ctx.userData.errorCounts || {};
      const btns = state.quizList.map((q, idx) => {
        const okC = countsOk[q.id] || 0;
        const errC = countsErr[q.id] || 0;
        const origNo = q._origNo || (idx + 1);
        const hCls = heatClass(okC, errC);
        const curCls = idx === state.cursor ? 'current' : '';
        return (
          `<button type="button" class="drawer-q-btn ${hCls} ${curCls}" data-jump-idx="${idx}" title="第 ${origNo} 題（對 ${okC} / 錯 ${errC}）">` +
          (okC > 0 ? `<span class="dq-ok">${okC}</span>` : '') +
          (errC > 0 ? `<span class="dq-err">${errC}</span>` : '') +
          `<span class="dq-num">${origNo}</span>` +
          `</button>`
        );
      }).join('');

      const isQrLocked = !!(state.fixedIds && state.fixedIds.length > 0);
      const toolbarHtml = isQrLocked
        ? '<div class="bsc-locked-note">📌 掃碼對答案模式：已鎖定紙本原題號順序</div>'
        : (root.BoardSortCore
          ? root.BoardSortCore.renderToolbarHtml(state.sortMode, {
              variant: 'kids',
              annotate: typeof ctx.annotate === 'function' ? ctx.annotate : (typeof annotate === 'function' ? annotate : null)
            })
          : '');

      return (
        `<div class="drawer-panel">` +
        `<div class="drawer-legend">` +
        `<span><strong>題號盤</strong>（左上綠＝累計對次 ｜ 右上紅＝累計錯次）</span>` +
        `<span>🟥 弱點</span><span>🟨 持平</span><span>🟩 熟練</span>` +
        `</div>` +
        toolbarHtml +
        `<div class="drawer-grid">${btns}</div>` +
        `</div>`
      );
    }

    function renderQuizScreen() {
      if (state.finished) {
        return renderSummaryScreen();
      }
      const q = state.quizList[state.cursor];
      if (!q) return '';

      const unitLabel = getUnitTitle(q.unitId || q.targetUnitId || 'U6');
      const trackMap = { textbook: '📖 課本圖解', trap: '🎯 段考陷阱', morning: '🧠 早餐數感', exam: '🏫 名校真題' };
      const trackLabel = q.sourceType === 'exam' ? (q.examTitle || '🏫 名校真題') : (trackMap[q.track] || '🎯 特訓');
      const stemText = stripLeadingNo(q.question || '');
      const mainKey = q.id;
      const answeredCount = state.quizList.filter((item) => {
        if (item.questionType === 'group') {
          return (item.subQuestions || []).every((_, sIdx) => !!state.answers[`${item.id}__${sIdx}`]);
        }
        return !!state.answers[item.id];
      }).length;

      let cardInner = '';
      if (q.questionType === 'group') {
        cardInner += renderVisualStem(q);
        cardInner += (q.subQuestions || []).map((sub, sIdx) =>
          renderSingleInteractive(sub, `${q.id}__${sIdx}`, q, true)
        ).join('');
      } else {
        cardInner += renderVisualStem(q);
        cardInner += renderSingleInteractive(q, mainKey, q, false);
      }

      return (
        `<div class="arena-shell">` +
        `<div class="quiz-topbar">` +
        `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">` +
        `<button type="button" class="btn sm" id="quiz-exit-btn">← 換單元 / 離開</button>` +
        `<span style="font-weight:900;font-size:15px;">第 ${state.cursor + 1} / ${state.quizList.length} 題</span>` +
        `<span style="font-size:13px;color:#475569;font-weight:700;">（已完成 ${answeredCount} 題）</span>` +
        `</div>` +
        `<div style="display:flex;gap:8px;flex-wrap:wrap;">` +
        `<button type="button" class="btn sm" id="quiz-toggle-drawer">${state.drawerOpen ? '🔼 收合題號盤' : '🔢 展開題號盤'}</button>` +
        `<button type="button" class="btn sm primary" id="quiz-finish-btn">🏁 結束並看成績</button>` +
        `</div></div>` +
        (state.drawerOpen ? renderDrawer() : '') +
        `<div class="q-card">` +
        `<div class="q-meta-row">` +
        `<div class="q-tags">` +
        `<span class="q-tag unit">${esc(unitLabel)}</span>` +
        `<span class="q-tag ${q.sourceType === 'exam' ? 'school' : 'track'}">${esc(trackLabel)}</span>` +
        (q.level ? `<span class="q-tag">L${q.level}</span>` : '') +
        `</div>` +
        (root.G2TTS && root.G2TTS.isSupported()
          ? `<button type="button" class="tts-btn" data-tts-key="main">🔊 念題目給我聽</button>`
          : '') +
        `</div>` +
        `<div class="q-text" data-tts-target="main">${ctx.annotate(stemText)}</div>` +
        cardInner +
        `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;padding-top:12px;border-top:1.5px solid #e2e8f0;gap:8px;">` +
        `<button type="button" class="btn" id="quiz-prev-btn" ${state.cursor === 0 ? 'disabled' : ''}>← 上一題</button>` +
        `<button type="button" class="btn primary" id="quiz-next-btn">${state.cursor >= state.quizList.length - 1 ? '🏁 完成本回看結算' : '下一題 →'}</button>` +
        `</div></div></div>`
      );
    }

    function renderSummaryScreen() {
      let okCnt = 0;
      let badCnt = 0;
      let slowCnt = 0;
      let skipCnt = 0;

      const reviewCards = state.quizList.map((q, idx) => {
        if (q.questionType === 'group') {
          const subs = q.subQuestions || [];
          const subHtml = subs.map((sub, sIdx) => {
            const rec = state.answers[`${q.id}__${sIdx}`];
            if (!rec) { skipCnt++; return `<div>${esc(sub.label || '')}：⬜ 未作答（已跳過）</div>`; }
            if (rec.res === 'ok') okCnt++;
            else if (rec.res === 'slow') slowCnt++;
            else badCnt++;
            return `<div>${esc(sub.label || '')}：${rec.res === 'ok' ? '✅ 答對' : rec.res === 'slow' ? '⏳ 想很久' : '❌ 答錯'}</div>`;
          }).join('');
          return `<div class="subq-card"><b>第 ${idx + 1} 題（題組）：</b>${ctx.annotate(stripLeadingNo(q.question))}${subHtml}</div>`;
        }
        const rec = state.answers[q.id];
        if (!rec) {
          skipCnt++;
          return `<div class="subq-card"><b>第 ${idx + 1} 題：</b>⬜ 未作答（已跳過不計入分母）</div>`;
        }
        if (rec.res === 'ok') okCnt++;
        else if (rec.res === 'slow') slowCnt++;
        else badCnt++;
        const badge = rec.res === 'ok' ? '✅ 答對' : rec.res === 'slow' ? '⏳ 想很久' : '❌ 答錯';
        return (
          `<div class="subq-card">` +
          `<div style="font-weight:900;margin-bottom:4px;">第 ${idx + 1} 題 ${badge}</div>` +
          `<div>${ctx.annotate(stripLeadingNo(q.question))}</div>` +
          (rec.res !== 'ok' ? root.KidsMathG2.renderFriendlyExplanation(q, rec.picked, { annotateFn: ctx.annotate }) : '') +
          `</div>`
        );
      }).join('');

      const answeredTotal = okCnt + slowCnt + badCnt;
      const pct = answeredTotal > 0 ? Math.round(((okCnt + slowCnt) / answeredTotal) * 100) : 0;

      return (
        `<div class="result-card">` +
        `<h2 style="margin:0 0 8px;">🎉 本回練習結算！</h2>` +
        `<div style="display:flex;flex-wrap:wrap;gap:10px;margin:12px 0;">` +
        `<span class="q-tag" style="background:#dcfce7;color:#15803d;font-size:15px;">✅ 答對 ${okCnt} 題</span>` +
        `<span class="q-tag" style="background:#fef3c7;color:#92400e;font-size:15px;">⏳ 想很久 ${slowCnt} 題</span>` +
        `<span class="q-tag" style="background:#fee2e2;color:#b91c1c;font-size:15px;">❌ 需複習 ${badCnt} 題</span>` +
        `<span class="q-tag" style="font-size:15px;">⬜ 跳過 ${skipCnt} 題</span>` +
        `<span class="q-tag unit" style="font-size:15px;">正確率 ${pct}%</span>` +
        `</div>` +
        `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0;">` +
        `<button type="button" class="btn primary" id="sum-again-btn">🔁 再練一回 8 題</button>` +
        `<button type="button" class="btn" id="sum-home-btn">🏠 回首頁</button>` +
        (badCnt > 0 ? `<button type="button" class="btn amber" id="sum-print-err-btn">🖨️ 把錯題印成 A4 考卷</button>` : '') +
        `</div>` +
        `<div style="margin-top:16px;">${reviewCards}</div>` +
        `</div>`
      );
    }

    function recordSelection(node, key, qParent, pickedIdx, resOverride) {
      const elapsedSec = Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));
      let res = resOverride;
      if (!res) {
        res = Number(pickedIdx) === Number(node.answer) ? 'ok' : 'bad';
      }
      state.answers[key] = { res, picked: pickedIdx, elapsedSec };

      if (state.mode !== 'exam') {
        if (root.G2Sound) {
          if (res === 'ok') root.G2Sound.ok();
          else if (res === 'slow') root.G2Sound.slow();
          else root.G2Sound.bad();
        }
        ctx.recordAnswer(qParent, node, res, pickedIdx, elapsedSec);
      }
      state.startedAt = Date.now();
      render();
    }

    function finalizeExamAndRecord() {
      if (state.mode === 'exam') {
        for (const q of state.quizList) {
          if (q.questionType === 'group') {
            (q.subQuestions || []).forEach((sub, sIdx) => {
              const rec = state.answers[`${q.id}__${sIdx}`];
              if (rec) ctx.recordAnswer(q, sub, rec.res, rec.picked, rec.elapsedSec);
            });
          } else {
            const rec = state.answers[q.id];
            if (rec) ctx.recordAnswer(q, q, rec.res, rec.picked, rec.elapsedSec);
          }
        }
      }
      if (root.G2Sound) root.G2Sound.fanfare();
      state.finished = true;
      render();
    }

    function bindEvents() {
      if (state.showConfig) {
        const backBtn = containerEl.querySelector('#arena-back-home');
        if (backBtn) backBtn.onclick = () => ctx.navigateHome();
        containerEl.querySelectorAll('[data-unit]').forEach((b) => {
          b.onclick = () => {
            state.unitId = b.dataset.unit;
            state.fixedIds = null;
            if (state.unitId !== 'EXAM_FINAL') state.schoolId = 'ALL';
            render();
          };
        });
        containerEl.querySelectorAll('[data-school]').forEach((b) => {
          b.onclick = () => { state.schoolId = b.dataset.school; render(); };
        });
        const trackAllBtn = containerEl.querySelector('[data-track-all]');
        if (trackAllBtn) trackAllBtn.onclick = () => {
          state.tracks = ALL_TRACKS.slice();
          if (typeof ctx.onFilterChange === 'function') ctx.onFilterChange({ tracks: state.tracks.slice(), bands: state.bands.slice() });
          render();
        };
        containerEl.querySelectorAll('[data-track]').forEach((b) => {
          b.onclick = () => {
            const tid = b.dataset.track;
            if (state.tracks.includes(tid)) {
              if (state.tracks.length <= 1) { ctx.toast('至少保留一個題庫類型喔！'); return; }
              state.tracks = state.tracks.filter((x) => x !== tid);
            } else {
              state.tracks.push(tid);
            }
            if (typeof ctx.onFilterChange === 'function') ctx.onFilterChange({ tracks: state.tracks.slice(), bands: state.bands.slice() });
            render();
          };
        });
        const bandAllBtn = containerEl.querySelector('[data-band-all]');
        if (bandAllBtn) bandAllBtn.onclick = () => {
          state.bands = ALL_BANDS.slice();
          if (typeof ctx.onFilterChange === 'function') ctx.onFilterChange({ tracks: state.tracks.slice(), bands: state.bands.slice() });
          render();
        };
        containerEl.querySelectorAll('[data-band]').forEach((b) => {
          b.onclick = () => {
            const bid = b.dataset.band;
            if (state.bands.includes(bid)) {
              if (state.bands.length <= 1) { ctx.toast('至少保留一個難度喔！'); return; }
              state.bands = state.bands.filter((x) => x !== bid);
            } else {
              state.bands.push(bid);
            }
            if (typeof ctx.onFilterChange === 'function') ctx.onFilterChange({ tracks: state.tracks.slice(), bands: state.bands.slice() });
            render();
          };
        });
        containerEl.querySelectorAll('[data-mode]').forEach((b) => {
          b.onclick = () => { state.mode = b.dataset.mode; render(); };
        });
        containerEl.querySelectorAll('[data-count]').forEach((b) => {
          b.onclick = () => { state.sliceCount = b.dataset.count === 'ALL' ? 'ALL' : Number(b.dataset.count); render(); };
        });
        const startBtn = containerEl.querySelector('#arena-start-btn');
        if (startBtn) startBtn.onclick = startSession;
        return;
      }

      if (state.finished) {
        const again = containerEl.querySelector('#sum-again-btn');
        const home = containerEl.querySelector('#sum-home-btn');
        const printErr = containerEl.querySelector('#sum-print-err-btn');
        if (again) again.onclick = () => { state.fixedIds = null; startSession(); };
        if (home) home.onclick = () => ctx.navigateHome();
        if (printErr) printErr.onclick = () => ctx.openPrintWithPreset({ unitId: 'ERROR_BOOK' });
        return;
      }

      const exitBtn = containerEl.querySelector('#quiz-exit-btn');
      if (exitBtn) exitBtn.onclick = () => { if (root.G2TTS) root.G2TTS.stop(); state.showConfig = true; render(); };

      const toggleDrawer = containerEl.querySelector('#quiz-toggle-drawer');
      if (toggleDrawer) toggleDrawer.onclick = () => { state.drawerOpen = !state.drawerOpen; render(); };

      const finishBtn = containerEl.querySelector('#quiz-finish-btn');
      if (finishBtn) finishBtn.onclick = finalizeExamAndRecord;

      const prevBtn = containerEl.querySelector('#quiz-prev-btn');
      if (prevBtn) prevBtn.onclick = () => {
        if (state.cursor > 0) {
          if (root.G2TTS) root.G2TTS.stop();
          state.cursor--;
          state.startedAt = Date.now();
          render();
        }
      };

      const nextBtn = containerEl.querySelector('#quiz-next-btn');
      if (nextBtn) nextBtn.onclick = () => {
        if (root.G2TTS) root.G2TTS.stop();
        if (state.cursor < state.quizList.length - 1) {
          state.cursor++;
          state.startedAt = Date.now();
          render();
        } else {
          finalizeExamAndRecord();
        }
      };

      containerEl.querySelectorAll('[data-jump-idx]').forEach((b) => {
        b.onclick = () => {
          if (root.G2TTS) root.G2TTS.stop();
          state.cursor = Number(b.dataset.jumpIdx);
          state.startedAt = Date.now();
          render();
        };
      });

      const isQrLocked = !!(state.fixedIds && state.fixedIds.length > 0);
      if (root.BoardSortCore && !isQrLocked) {
        const drawerPanel = containerEl.querySelector('.drawer-panel');
        if (drawerPanel) {
          root.BoardSortCore.bindToolbar(drawerPanel, (mode) => {
            if (root.G2TTS) root.G2TTS.stop();
            const curQ = state.quizList[state.cursor];
            const curId = curQ ? curQ.id : null;
            state.sortMode = mode;
            root.BoardSortCore.saveMode(BOARD_SORT_KEY, mode);
            const res = root.BoardSortCore.reorderAndTrack(state.quizList, mode, curId, getBoardSortOpts());
            state.quizList = res.list;
            state.cursor = res.newIndex;
            state.drawerOpen = true;
            render();
            const msg = root.BoardSortCore.getModeToast(mode, { variant: 'kids' });
            if (typeof ctx.showToast === 'function') ctx.showToast(msg);
            else if (typeof ctx.toast === 'function') ctx.toast(msg);
          });
        }
      }

      containerEl.querySelectorAll('[data-tts-key]').forEach((b) => {
        b.onclick = () => {
          const target = containerEl.querySelector(`[data-tts-target="${b.dataset.ttsKey}"]`);
          if (target && root.G2TTS) root.G2TTS.speak(target, b);
        };
      });

      containerEl.querySelectorAll('[data-reveal-blind]').forEach((b) => {
        b.onclick = () => {
          state.blindRevealed[b.dataset.revealBlind] = true;
          render();
        };
      });

      containerEl.querySelectorAll('[data-reveal-handdraw]').forEach((b) => {
        b.onclick = () => {
          state.handdrawOpen[b.dataset.revealHanddraw] = true;
          render();
        };
      });

      const currentQ = state.quizList[state.cursor];
      const findNodeByKey = (key) => {
        if (!currentQ) return null;
        if (currentQ.questionType === 'group' && key.includes('__')) {
          const sIdx = Number(key.split('__')[1]);
          return (currentQ.subQuestions || [])[sIdx] || null;
        }
        return currentQ;
      };

      containerEl.querySelectorAll('[data-self-rate]').forEach((b) => {
        b.onclick = () => {
          const key = b.dataset.selfRate;
          const res = b.dataset.res;
          const node = findNodeByKey(key);
          if (node) recordSelection(node, key, currentQ, null, res);
        };
      });

      containerEl.querySelectorAll('[data-pick-key]').forEach((b) => {
        b.onclick = () => {
          const key = b.dataset.pickKey;
          const idx = Number(b.dataset.optIdx);
          const node = findNodeByKey(key);
          if (node) recordSelection(node, key, currentQ, idx, null);
        };
      });
    }

    function render() {
      containerEl.innerHTML = state.showConfig ? renderFilterPanel() : renderQuizScreen();
      bindEvents();
    }

    if (init.autoStart) {
      startSession();
    } else {
      render();
    }
  }

  root.G2MathArena = {
    mountArena: mountArena
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
