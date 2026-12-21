/* ==========================================================================
   國小二年級上學期 數學（翰林版）主應用程式 (app.js)
   包含：首頁儀表板、6 位保護帳號防呆、Firebase /g2_math_* 雙向同步、
         PrintQRCore v1.1.0、含注音/純國字 A4 雙軌出卷、15 校原卷直印與 AI 匯出
   ========================================================================== */
(function (root) {
  'use strict';

  const PUBLIC_BASE_URL = 'https://ddd8836203.github.io/math_review_2/';
  const FONT_LEVELS = [0.9, 1.0, 1.15, 1.3, 1.4];
  const FONT_LABELS = ['90%', '100%', '115%', '130%', '140%'];

  const KEY_ACTIVE_USER = 'g2_math_active_user';
  const KEY_USER_CONFIRMED = 'g2_math_user_confirmed';
  const GUARD_PREFIX = 'g2_math_v1_';
  const KEY_BOPOMOFO = 'g2_math_bopomofo_on';
  const KEY_FONT_IDX = 'g2_math_font_idx';
  const KEY_HERO_TRACKS = 'g2_math_hero_tracks';
  const KEY_HERO_BANDS = 'g2_math_hero_bands';

  const HERO_TRACK_DEFS = [
    { id: 'textbook', label: '📖 課本圖解' },
    { id: 'trap', label: '🎯 段考陷阱' },
    { id: 'morning', label: '🧠 早餐數感' },
    { id: 'exam', label: '🏆 名校真題' }
  ];
  const HERO_BAND_DEFS = [
    { id: 'basic', label: '🟢 基礎 (L1~L2)' },
    { id: 'standard', label: '🟡 進階陷阱 (L3~L4)' },
    { id: 'challenge', label: '🔴 數感挑戰 (L5)' }
  ];

  const syncMod = root.G2AccountSync;
  const guardMod = root.G2AccountGuard || null;
  const rubyMod = root.G2RubyEngine;
  const cloud = syncMod.createCloudClient({ subject: 'math', dbUrl: syncMod.FIREBASE_DB_URL });

  function getGuard() {
    return root.G2AccountGuard || guardMod || null;
  }

  function getThemeObj(uid) {
    const acc = syncMod.getAccount(uid) || syncMod.ACCOUNTS[0];
    return (typeof syncMod.getAccountTheme === 'function' ? syncMod.getAccountTheme(acc.id) : acc.theme) || {};
  }

  const appState = {
    view: 'home', // home | arena | errors | print | export
    userId: syncMod.DEFAULT_USER_ID,
    userData: syncMod.createEmptyUserData(0),
    recentLogs: [],
    bopomofoOn: true,
    fontIdx: 1,
    needsUserPrompt: false,
    selectedTracks: ['textbook', 'trap', 'morning', 'exam'],
    selectedBands: ['basic', 'standard', 'challenge'],
    printState: {
      unitId: 'U6',
      schoolId: 'ALL',
      track: 'ALL',
      difficulty: 'ALL',
      count: 10,
      docMode: 'student', // student | answer_key | raw_exam
      rawSchool: '',
      rawDoc: 'question', // question | answer
      showZhuyin: true,
      selectedIds: null
    }
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function annotate(text, opts) {
    if (!rubyMod || typeof rubyMod.annotateText !== 'function') return esc(text);
    return rubyMod.annotateText(text, Object.assign({ alwaysShow: false }, opts || {}));
  }

  function storageKeyForUser(uid) {
    return 'g2_math_user_' + uid;
  }

  function logKeyForUser(uid) {
    return 'g2_math_recent_answer_logs_' + uid;
  }

  function loadLocalUser(uid) {
    try {
      const raw = localStorage.getItem(storageKeyForUser(uid));
      if (!raw) return syncMod.createEmptyUserData(0);
      const parsed = JSON.parse(raw);
      return Object.assign(syncMod.createEmptyUserData(0), parsed);
    } catch (e) {
      return syncMod.createEmptyUserData(0);
    }
  }

  function saveLocalUser(uid, data) {
    try {
      localStorage.setItem(storageKeyForUser(uid), JSON.stringify(data));
    } catch (e) {}
  }

  function loadLocalLogs(uid) {
    try {
      const raw = localStorage.getItem(logKeyForUser(uid));
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveLocalLogs(uid, logs) {
    try {
      localStorage.setItem(logKeyForUser(uid), JSON.stringify(logs.slice(-300)));
    } catch (e) {}
  }

  async function syncWithCloud(uid) {
    const remote = await cloud.fetchRemoteUser(uid);
    if (remote) {
      const merged = syncMod.mergeUserStats(appState.userData, remote);
      appState.userData = merged;
      saveLocalUser(uid, merged);
      refreshNav();
      if (appState.view === 'home') renderHome();
    }
  }

  function applyBopomofoState() {
    document.body.classList.toggle('bopomofo-off', !appState.bopomofoOn);
    const btn = document.getElementById('nav-bopomofo-toggle');
    if (btn) {
      btn.classList.toggle('is-on', appState.bopomofoOn);
      btn.setAttribute('aria-pressed', appState.bopomofoOn ? 'true' : 'false');
      const labelEl = btn.querySelector('.nav-label');
      const shortEl = btn.querySelector('.nav-short-state');
      if (labelEl) labelEl.textContent = appState.bopomofoOn ? '全句注音：開' : '全句注音：關';
      if (shortEl) shortEl.textContent = appState.bopomofoOn ? '開' : '關';
    }
  }

  function applyFontScale() {
    const scale = FONT_LEVELS[appState.fontIdx] || 1.0;
    document.documentElement.style.setProperty('--q-font-scale', String(scale));
    const lbl = document.getElementById('nav-font-label');
    if (lbl) lbl.textContent = FONT_LABELS[appState.fontIdx] || '100%';
  }

  function refreshNav() {
    const acc = syncMod.getAccount(appState.userId) || syncMod.ACCOUNTS[0];
    const guard = getGuard();
    const lockedUid = guard ? guard.getDeviceLockUid(GUARD_PREFIX) : '';
    const isLocked = !!(lockedUid && lockedUid === acc.id && !acc.isTest);
    const t = typeof syncMod.applyAccountTheme === 'function'
      ? syncMod.applyAccountTheme(acc.id, document)
      : (acc.theme || {});
    const iconEl = document.getElementById('nav-user-icon');
    const nameEl = document.getElementById('nav-user-name');
    const userBtn = document.getElementById('nav-user');
    const caretEl = userBtn ? userBtn.querySelector('.user-caret') : null;
    if (iconEl) iconEl.textContent = acc.icon;
    if (nameEl) nameEl.textContent = acc.name;
    if (caretEl) caretEl.textContent = isLocked ? '🔒' : '▾';
    if (userBtn) {
      if (t.primary) {
        userBtn.style.borderColor = t.primary;
        userBtn.style.background = t.soft;
        userBtn.style.color = t.primaryDark || t.primary;
      }
      userBtn.setAttribute('data-device-locked', isLocked ? '1' : '0');
      userBtn.setAttribute('title', isLocked
        ? `已鎖定這台裝置給 ${acc.name}（點擊查看或解除鎖定）`
        : '切換使用人員 / 帳號管理');
    }

    const errCount = (appState.userData.errorBook || []).length;
    const pill = document.getElementById('nav-error-count');
    if (pill) {
      pill.textContent = String(errCount);
      pill.classList.toggle('zero', errCount === 0);
    }

    const sndBtn = document.getElementById('nav-sound');
    if (sndBtn && root.G2Sound) {
      sndBtn.textContent = root.G2Sound.isEnabled() ? '🔊' : '🔇';
    }
  }

  function switchUser(newUid, confirmed) {
    const norm = syncMod.normalizeUserId(newUid);
    appState.userId = norm;
    appState.userData = loadLocalUser(norm);
    appState.recentLogs = loadLocalLogs(norm);
    try {
      localStorage.setItem(KEY_ACTIVE_USER, norm);
      if (confirmed) localStorage.setItem(KEY_USER_CONFIRMED, '1');
    } catch (e) {}
    appState.needsUserPrompt = false;
    refreshNav();
    syncWithCloud(norm);
    if (appState.view === 'home') renderHome();
    else if (appState.view === 'errors') renderErrorBook();
    else if (appState.view === 'print') renderPrintCenter();
  }

  function recordAnswer(qParent, node, res, pickedIdx, elapsedSec) {
    const uid = appState.userId;
    const qId = qParent.id;
    const d = appState.userData;
    d.errorCounts = d.errorCounts || {};
    d.correctCounts = d.correctCounts || {};
    d.errorBook = Array.isArray(d.errorBook) ? d.errorBook : [];
    d.masteredIds = Array.isArray(d.masteredIds) ? d.masteredIds : [];
    d.uncertainIds = Array.isArray(d.uncertainIds) ? d.uncertainIds : [];
    d.unitProgress = d.unitProgress || {};

    if (res === 'ok') {
      d.correctCounts[qId] = (d.correctCounts[qId] || 0) + 1;
      if (!d.masteredIds.includes(qId)) d.masteredIds.push(qId);
    } else if (res === 'slow') {
      d.correctCounts[qId] = (d.correctCounts[qId] || 0) + 1;
      if (!d.uncertainIds.includes(qId)) d.uncertainIds.push(qId);
    } else {
      d.errorCounts[qId] = (d.errorCounts[qId] || 0) + 1;
      if (!d.errorBook.includes(qId)) d.errorBook.push(qId);
    }

    const uKey = qParent.unitId || qParent.targetUnitId || 'U6';
    d.unitProgress[uKey] = d.unitProgress[uKey] || { doneIds: [] };
    if (!d.unitProgress[uKey].doneIds.includes(qId)) {
      d.unitProgress[uKey].doneIds.push(qId);
    }

    const nowMs = Date.now();
    d.updatedAt = nowMs;
    saveLocalUser(uid, d);
    refreshNav();
    cloud.schedulePush(uid, () => appState.userData);

    // 做法 B+ 時間紀錄寫入本機與 /g2_math_logs/{uid}
    const opts = Array.isArray(node.options) ? node.options : [];
    const ansLabel = node.choiceStyle === 'handdraw'
      ? (res === 'ok' ? '畫對了' : res === 'slow' ? '想很久' : '畫錯了')
      : (opts[pickedIdx] != null ? String(opts[pickedIdx]) : '');
    const correctLabel = node.choiceStyle === 'handdraw'
      ? '手繪參考圖解'
      : (opts[node.answer] != null ? String(opts[node.answer]) : '');

    if (root.AIExportCore && typeof root.AIExportCore.createSlimLogEntry === 'function') {
      const entry = root.AIExportCore.createSlimLogEntry({
        ts: nowMs,
        subj: 'g2_math',
        qId: qId,
        unit: uKey,
        cat: qParent.track || 'exam',
        sch: qParent.examTitle || '',
        q: node.question || qParent.question || '',
        opts: opts,
        correct: correctLabel,
        ans: ansLabel,
        res: res === 'bad' ? 'wrong' : res,
        sec: elapsedSec,
        trap: node.trapCode || qParent.trapCode || '',
        concept: qParent.mnemonic || ''
      });
      appState.recentLogs.push(entry);
      saveLocalLogs(uid, appState.recentLogs);
      cloud.pushAnswerLog(uid, `${nowMs}_${qId}`, entry);
    }
  }

  function openUserModal(options) {
    const opts = options || {};
    const existing = document.getElementById('g2-user-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'g2-user-modal';
    modal.className = 'modal-backdrop';

    const renderAccountRows = (list) => list.map((acc) => {
      const isCur = !opts.firstVisit && acc.id === appState.userId;
      const t = (typeof syncMod.getAccountTheme === 'function' ? syncMod.getAccountTheme(acc.id) : acc.theme) || {};
      const shareUrl = `${PUBLIC_BASE_URL}?user=${encodeURIComponent(acc.id)}&lock=1`;
      const btnBg = isCur ? (t.primary || '#5b4bdb') : '#ffffff';
      const btnFg = isCur ? '#ffffff' : (t.primaryDark || t.primary || '#0f172a');
      const btnBd = t.primary || '#cbd5e1';
      const chipBg = isCur ? 'rgba(255,255,255,0.22)' : (t.soft || '#eef2ff');
      const chipFg = isCur ? '#ffffff' : (t.primaryDark || t.primary || '#334155');
      return (
        `<div class="user-option-row ${isCur ? 'active' : ''}" style="--u-color:${esc(t.primary || '#5b4bdb')};--u-bg:${esc(t.soft || '#f8fafc')};--u-border:${esc(t.border || '#e2e8f0')};--u-strip:${esc(t.topbarStrip || t.primary || '#5b4bdb')};">` +
        `<button type="button" class="btn sm" data-pick-uid="${esc(acc.id)}" style="flex:1;justify-content:flex-start;background:${esc(btnBg)};border-color:${esc(btnBd)};color:${esc(btnFg)};">` +
        `<span class="u-theme-swatch" style="background:${esc(isCur ? '#ffffff' : (t.topbarStrip || t.primary || '#5b4bdb'))};"></span>` +
        `<span>${acc.icon}</span> <span>${esc(acc.name)}</span>` +
        `${t.label ? `<span class="u-theme-chip" style="background:${esc(chipBg)};color:${esc(chipFg)};">${esc(t.label)}</span>` : ''}` +
        `${isCur ? '<small style="margin-left:auto;font-weight:900;">✔ 使用中</small>' : ''}` +
        `</button>` +
        `<button type="button" class="btn sm" data-copy-link="${esc(shareUrl)}" title="複製專屬網址" style="background:#ffffff;">🔗 連結</button>` +
        (acc.isTest ? `<button type="button" class="btn sm danger" data-reset-uid="${esc(acc.id)}">歸零</button>` : '') +
        `</div>`
      );
    }).join('');

    const formalList = syncMod.ACCOUNTS.filter((a) => !a.isTest);
    const testList = syncMod.ACCOUNTS.filter((a) => a.isTest);

    const curAccObj = syncMod.getAccount(appState.userId) || syncMod.ACCOUNTS[0];
    const guardObj = getGuard();
    const isCurDeviceLocked = !!(guardObj && !curAccObj.isTest && guardObj.getDeviceLockUid(GUARD_PREFIX) === curAccObj.id);
    const lockBoxHtml = (!opts.firstVisit && !curAccObj.isTest)
      ? `<div class="device-lock-box">` +
        `<span>${isCurDeviceLocked
          ? `🔒 已鎖定這台裝置只給 <strong>${esc(curAccObj.icon + ' ' + curAccObj.name)}</strong> 使用`
          : `🔓 這是固定裝置嗎？可鎖定給 <strong>${esc(curAccObj.icon + ' ' + curAccObj.name)}</strong> 防誤切`}</span>` +
        `<button type="button" class="btn sm ${isCurDeviceLocked ? '' : 'primary'}" id="btn-toggle-device-lock">${isCurDeviceLocked ? '解除鎖定' : '🔒 鎖定這台裝置'}</button>` +
        `</div>`
      : '';

    modal.innerHTML =
      `<div class="modal-card">` +
      `<div style="display:flex;justify-content:space-between;align-items:center;">` +
      `<h2 style="margin:0;font-size:19px;">${opts.firstVisit ? '👋 請先點選你的動物頭像與顏色' : '👤 切換使用人員 / 專屬動物配色'}</h2>` +
      (!opts.firstVisit ? `<button type="button" class="btn sm" id="close-user-modal">✕</button>` : '') +
      `</div>` +
      `<p style="font-size:13px;color:#475569;margin:6px 0 0;">每個動物都有專屬顏色，切換正式學員需用九宮格拼出名字！點「🔗 連結」可複製專屬鎖定網址。</p>` +
      `<div class="user-group-label">🎓 正式學員（${formalList.length} 位・保護帳號）</div>` +
      `<div class="user-option-list">${renderAccountRows(formalList)}</div>` +
      `<div class="user-group-label">🧪 測試沙盒帳號（可歸零）</div>` +
      `<div class="user-option-list">${renderAccountRows(testList)}</div>` +
      lockBoxHtml +
      `</div>`;

    document.body.appendChild(modal);

    const closeBtn = modal.querySelector('#close-user-modal');
    if (closeBtn) closeBtn.onclick = () => modal.remove();
    if (!opts.firstVisit) {
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    }

    modal.querySelectorAll('[data-pick-uid]').forEach((b) => {
      b.onclick = () => {
        const targetUid = b.dataset.pickUid;
        const targetAcc = syncMod.getAccount(targetUid);
        const guard = getGuard();
        if (!targetAcc) return;

        const finishPick = (uid) => {
          if (guard) {
            const lockedUid = guard.getDeviceLockUid(GUARD_PREFIX);
            if (lockedUid && lockedUid !== uid) guard.setDeviceLockUid(GUARD_PREFIX, null);
            guard.markSessionConfirmed(GUARD_PREFIX, uid, Date.now());
          }
          switchUser(uid, true);
          modal.remove();
          toast(`已切換至 ${targetAcc.icon} ${targetAcc.name}`);
        };

        if (!opts.firstVisit && targetAcc.id === appState.userId) {
          if (guard) guard.markSessionConfirmed(GUARD_PREFIX, targetAcc.id, Date.now());
          modal.remove();
          return;
        }

        if (targetAcc.isTest || !guard) {
          finishPick(targetAcc.id);
          return;
        }

        modal.style.display = 'none';
        guard.openLetterPadModal({
          account: targetAcc,
          theme: getThemeObj(targetAcc.id),
          onSuccess: () => finishPick(targetAcc.id),
          onCancel: () => { modal.style.display = ''; }
        });
      };
    });

    const toggleLockBtn = modal.querySelector('#btn-toggle-device-lock');
    if (toggleLockBtn) {
      toggleLockBtn.onclick = () => {
        const guard = getGuard();
        const curU = syncMod.getAccount(appState.userId) || syncMod.ACCOUNTS[0];
        if (!guard || curU.isTest) return;
        const lockedNow = guard.getDeviceLockUid(GUARD_PREFIX) === curU.id;
        if (lockedNow) {
          guard.setDeviceLockUid(GUARD_PREFIX, null);
          toast(`🔓 已解除 ${curU.name} 的本機裝置鎖定`);
        } else {
          guard.setDeviceLockUid(GUARD_PREFIX, curU.id);
          guard.markSessionConfirmed(GUARD_PREFIX, curU.id, Date.now());
          toast(`🔒 已鎖定這台裝置給 ${curU.icon} ${curU.name}`);
        }
        refreshNav();
        openUserModal(opts);
      };
    }

    modal.querySelectorAll('[data-copy-link]').forEach((b) => {
      b.onclick = () => {
        const url = b.dataset.copyLink;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(() => toast('已複製專屬鎖定學習連結！')).catch(() => toast(url));
        } else {
          toast(url);
        }
      };
    });

    modal.querySelectorAll('[data-reset-uid]').forEach((b) => {
      b.onclick = async () => {
        const uid = b.dataset.resetUid;
        if (!syncMod.canResetUser(uid)) return;
        const resetData = syncMod.createEmptyUserData(Date.now());
        saveLocalUser(uid, resetData);
        saveLocalLogs(uid, []);
        await cloud.pushUser(uid, resetData, { allowEmptyPush: true });
        if (appState.userId === uid) {
          appState.userData = resetData;
          appState.recentLogs = [];
          refreshNav();
          if (appState.view === 'home') renderHome();
        }
        toast(`測試帳號 ${uid} 已歸零！`);
      };
    });
  }

  function getTrackForQuestion(q) {
    if (!q) return 'textbook';
    return q.sourceType === 'exam' ? 'exam' : (q.track || 'textbook');
  }

  function getBandForQuestion(q) {
    const lv = Number((q && q.level) || 1);
    if (lv <= 2) return 'basic';
    if (lv <= 4) return 'standard';
    return 'challenge';
  }

  function matchesHeroFilters(q) {
    return appState.selectedTracks.includes(getTrackForQuestion(q)) &&
      appState.selectedBands.includes(getBandForQuestion(q));
  }

  function saveHeroFilters() {
    try {
      localStorage.setItem(KEY_HERO_TRACKS, JSON.stringify(appState.selectedTracks));
      localStorage.setItem(KEY_HERO_BANDS, JSON.stringify(appState.selectedBands));
    } catch (e) {}
  }

  function heroTracksToPrintTrack(tracks) {
    const valid = Array.isArray(tracks)
      ? Array.from(new Set(tracks.filter((id) => HERO_TRACK_DEFS.some((d) => d.id === id))))
      : [];
    if (valid.length === 0 || valid.length >= HERO_TRACK_DEFS.length) return 'ALL';
    return valid;
  }

  function heroBandsToPrintDifficulty(bands) {
    const valid = Array.isArray(bands)
      ? Array.from(new Set(bands.filter((id) => HERO_BAND_DEFS.some((d) => d.id === id))))
      : [];
    if (valid.length === 0 || valid.length >= HERO_BAND_DEFS.length) return 'ALL';
    const levels = [];
    if (valid.includes('basic')) levels.push('1', '2');
    if (valid.includes('standard')) levels.push('3', '4');
    if (valid.includes('challenge')) levels.push('5');
    return levels.length === 5 ? 'ALL' : levels;
  }

  function syncHeroFiltersToPrintState() {
    appState.printState.track = heroTracksToPrintTrack(appState.selectedTracks);
    appState.printState.difficulty = heroBandsToPrintDifficulty(appState.selectedBands);
  }

  /* --------------------------------------------------------------------------
     首頁儀表板 (Home)
     -------------------------------------------------------------------------- */
  function renderHome() {
    appState.view = 'home';
    const app = document.getElementById('app');
    const acc = syncMod.getAccount(appState.userId) || syncMod.ACCOUNTS[0];
    const bank = typeof MATH_BANK !== 'undefined' ? MATH_BANK : [];
    const units = typeof MATH_UNITS !== 'undefined' ? MATH_UNITS : [];
    const upcoming = typeof UPCOMING_UNITS !== 'undefined' ? UPCOMING_UNITS : [];
    const filteredBank = bank.filter(matchesHeroFilters);
    const filteredIdSet = new Set(filteredBank.map((q) => q.id));
    const masteredInFilter = (appState.userData.masteredIds || []).filter((id) => filteredIdSet.has(id)).length;
    const errInFilter = (appState.userData.errorBook || []).filter((id) => filteredIdSet.has(id)).length;
    const globalPct = filteredBank.length > 0 ? Math.min(100, Math.round((masteredInFilter / filteredBank.length) * 100)) : 0;

    const unitCardsHtml = units.map((u) => {
      const uItems = filteredBank.filter((q) => q.unitId === u.id || q.targetUnitId === u.id || (Array.isArray(q.unitRefs) && q.unitRefs.includes(u.id)));
      const uIdSet = new Set(uItems.map((q) => q.id));
      const rawDone = ((appState.userData.unitProgress || {})[u.id] || {}).doneIds || [];
      const doneCnt = rawDone.filter((id) => uIdSet.has(id)).length;
      const pct = uItems.length > 0 ? Math.min(100, Math.round((doneCnt / uItems.length) * 100)) : 0;
      const errInUnit = uItems.filter((q) => (appState.userData.errorBook || []).includes(q.id)).length;
      return (
        `<article class="unit-card">` +
        `<div class="unit-top">` +
        `<div><span class="unit-badge">${esc(u.badge)}</span><h3>${u.icon} ${esc(u.id)} ${esc(u.title)}</h3></div>` +
        `<span class="q-tag">${uItems.length} 題</span>` +
        `</div>` +
        `<p>${annotate(u.subtitle)}</p>` +
        `<div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>` +
        `<div style="font-size:12px;color:#475569;font-weight:700;">已練 ${doneCnt} / ${uItems.length} 題（${pct}%）</div>` +
        `<div class="unit-actions">` +
        `<button type="button" class="btn primary sm" data-go-unit="${esc(u.id)}" ${uItems.length === 0 ? 'disabled' : ''}>${uItems.length === 0 ? '目前篩選 0 題' : '🚀 開始 8 題衝刺'}</button>` +
        (errInUnit > 0 ? `<button type="button" class="btn amber sm" data-go-unit-err="${esc(u.id)}">🔥 消滅錯題 (${errInUnit})</button>` : '') +
        `</div></article>`
      );
    }).join('');

    const examItems = filteredBank.filter((q) => q.sourceType === 'exam');
    const examCardHtml =
      `<article class="unit-card exam-gold">` +
      `<div class="unit-top">` +
      `<div><span class="unit-badge" style="background:#f59e0b;color:#fff;">15 校期末真題</span><h3>🏆 名校期末考評量</h3></div>` +
      `<span class="q-tag school">${examItems.length} 題</span>` +
      `</div>` +
      `<p>${annotate('精選全臺 15 所國小翰林二上期末原卷，含鐘面畫針、方格拼圖與雙做法應用題！')}</p>` +
      `<div class="unit-actions">` +
      `<button type="button" class="btn amber sm" id="home-go-exam-btn" ${examItems.length === 0 ? 'disabled' : ''}>${examItems.length === 0 ? '請勾選名校真題' : '🏫 挑學校整卷模擬'}</button>` +
      `<button type="button" class="btn sm" id="home-go-raw-print">🖨️ 印原版學校考卷</button>` +
      `</div></article>`;

    const trackPillsHtml = HERO_TRACK_DEFS.map((t) => {
      const isOn = appState.selectedTracks.includes(t.id);
      return `<button type="button" class="filter-pill ${isOn ? 'on' : ''}" data-hero-track="${esc(t.id)}" aria-pressed="${isOn}">${esc(t.label)}</button>`;
    }).join('');

    const bandPillsHtml = HERO_BAND_DEFS.map((b) => {
      const isOn = appState.selectedBands.includes(b.id);
      return `<button type="button" class="filter-pill band-${esc(b.id)} ${isOn ? 'on' : ''}" data-hero-band="${esc(b.id)}" aria-pressed="${isOn}">${esc(b.label)}</button>`;
    }).join('');

    const upcomingHtml = upcoming.map((u) =>
      `<div class="upcoming-card"><div style="font-weight:900;font-size:14px;">${esc(u.id)} ${esc(u.title)}</div><div style="font-size:12px;color:#64748b;margin-top:3px;">${esc(u.subtitle)}</div></div>`
    ).join('');

    const accTheme = (typeof syncMod.getAccountTheme === 'function' ? syncMod.getAccountTheme(acc.id) : acc.theme) || {};
    app.innerHTML =
      `<section class="hero">` +
      `<div>` +
      `<h2>${acc.icon} ${esc(acc.name)} 的二上數學特訓 <span class="grad">數感能力天梯</span></h2>` +
      `<p class="hero-sub">先挑題型與難度！右置注音配「🔊 念題目」直接聽，還有時鐘與方格積木圖解。</p>` +
      `<div class="hero-filters">` +
      `<div class="hero-filter-row"><span class="hero-filter-label">題庫範圍：</span>${trackPillsHtml}</div>` +
      `<div class="hero-filter-row"><span class="hero-filter-label">難度選擇：</span>${bandPillsHtml}</div>` +
      `</div>` +
      `<div class="hero-actions">` +
      `<button type="button" class="btn sm" id="home-switch-user" style="border-color:${esc(accTheme.primary || '#5b4bdb')};background:${esc(accTheme.soft || '#eef2ff')};color:${esc(accTheme.primaryDark || accTheme.primary || '#4338ca')};">${acc.icon} 目前學員：${esc(acc.name)}${accTheme.label ? ` · ${esc(accTheme.label)}` : ''} ▾</button>` +
      `<button type="button" class="btn amber sm" id="home-quick-8" ${filteredBank.length === 0 ? 'disabled' : ''}>⚡ 依篩選練 8 題</button>` +
      `</div></div>` +
      `<div class="hero-stats-stack">` +
      `<div class="hero-stat-row pri"><span class="hs-label">🎯 掌握進度</span><span class="hs-val">${globalPct}%<small class="hs-sub">(${masteredInFilter}題)</small></span></div>` +
      `<div class="hero-stat-row ok"><span class="hs-label">📚 符合總題數</span><span class="hs-val">${filteredBank.length}<small class="hs-sub">題</small></span></div>` +
      `<div class="hero-stat-row bad"><span class="hs-label">🔥 待消滅錯題</span><span class="hs-val">${errInFilter}<small class="hs-sub">題</small></span></div>` +
      `</div></section>` +
      `<section class="morning-banner">` +
      `<div><strong style="font-size:16px;">🧠 早餐 5 分鐘：二上數感腦力體操</strong><div style="font-size:13px;color:#78350f;">免動筆心算九九乘法、鐘面直覺與多幾個少幾個！</div></div>` +
      `<button type="button" class="btn amber" id="home-morning-btn">☀️ 開始 8 題早餐體操</button>` +
      `</section>` +
      `<h2 class="section-heading">📚 期末核心單元（U6～U10）＋ 15 校期末評量</h2>` +
      `<section class="unit-grid">${unitCardsHtml}${examCardHtml}</section>` +
      `<details class="upcoming-details"><summary>📦 期中單元擴充槽位（U1～U5：第一期預留架構，日後無痛擴充）</summary><div class="upcoming-grid">${upcomingHtml}</div></details>`;

    app.querySelectorAll('[data-hero-track]').forEach((b) => {
      b.onclick = () => {
        const tid = b.dataset.heroTrack;
        if (appState.selectedTracks.includes(tid)) {
          if (appState.selectedTracks.length <= 1) {
            toast('至少保留一個題庫範圍喔！');
            return;
          }
          appState.selectedTracks = appState.selectedTracks.filter((x) => x !== tid);
        } else {
          appState.selectedTracks.push(tid);
        }
        saveHeroFilters();
        renderHome();
      };
    });

    app.querySelectorAll('[data-hero-band]').forEach((b) => {
      b.onclick = () => {
        const bid = b.dataset.heroBand;
        if (appState.selectedBands.includes(bid)) {
          if (appState.selectedBands.length <= 1) {
            toast('至少保留一個難度喔！');
            return;
          }
          appState.selectedBands = appState.selectedBands.filter((x) => x !== bid);
        } else {
          appState.selectedBands.push(bid);
        }
        saveHeroFilters();
        renderHome();
      };
    });

    document.getElementById('home-switch-user').onclick = () => openUserModal();
    document.getElementById('home-quick-8').onclick = () => openArena({
      unitId: 'ALL',
      tracks: appState.selectedTracks.slice(),
      bands: appState.selectedBands.slice(),
      count: 8,
      autoStart: true
    });
    document.getElementById('home-morning-btn').onclick = () => openArena({
      unitId: 'ALL',
      tracks: ['morning'],
      bands: ['basic', 'standard', 'challenge'],
      count: 8,
      autoStart: true
    });
    document.getElementById('home-go-exam-btn').onclick = () => openArena({
      unitId: 'EXAM_FINAL',
      tracks: ['exam'],
      bands: appState.selectedBands.slice(),
      count: 'ALL',
      autoStart: false
    });
    document.getElementById('home-go-raw-print').onclick = () => {
      appState.printState.docMode = 'raw_exam';
      if (appState.printState.unitId !== 'ERROR_BOOK') {
        syncHeroFiltersToPrintState();
      }
      appState.printState.selectedIds = null;
      if (!appState.printState.rawSchool && typeof EXAM_RAW_PAPERS !== 'undefined' && EXAM_RAW_PAPERS.length) {
        appState.printState.rawSchool = EXAM_RAW_PAPERS[0].id;
      }
      renderPrintCenter();
    };

    app.querySelectorAll('[data-go-unit]').forEach((b) => {
      b.onclick = () => openArena({
        unitId: b.dataset.goUnit,
        tracks: appState.selectedTracks.slice(),
        bands: appState.selectedBands.slice(),
        count: 8,
        autoStart: true
      });
    });
    app.querySelectorAll('[data-go-unit-err]').forEach((b) => {
      b.onclick = () => {
        const uid = b.dataset.goUnitErr;
        const ids = filteredBank.filter((q) => (appState.userData.errorBook || []).includes(q.id) && (q.unitId === uid || q.targetUnitId === uid || (q.unitRefs || []).includes(uid))).map((q) => q.id);
        openArena({ fixedIds: ids, mode: 'error_book', autoStart: true });
      };
    });
  }

  function openArena(initialFilter) {
    appState.view = 'arena';
    const app = document.getElementById('app');
    root.G2MathArena.mountArena(app, {
      bank: typeof MATH_BANK !== 'undefined' ? MATH_BANK : [],
      units: typeof MATH_UNITS !== 'undefined' ? MATH_UNITS : [],
      rawPapers: typeof EXAM_RAW_PAPERS !== 'undefined' ? EXAM_RAW_PAPERS : [],
      trapMap: typeof TRAP_LABEL_MAP !== 'undefined' ? TRAP_LABEL_MAP : {},
      annotate: annotate,
      user: syncMod.getAccount(appState.userId),
      userData: appState.userData,
      recordAnswer: recordAnswer,
      navigateHome: renderHome,
      onFilterChange: (next) => {
        if (!next || typeof next !== 'object') return;
        let changed = false;
        if (Array.isArray(next.tracks)) {
          const validT = Array.from(new Set(next.tracks.filter((id) => HERO_TRACK_DEFS.some((d) => d.id === id))));
          if (validT.length > 0) {
            appState.selectedTracks = validT;
            changed = true;
          }
        }
        if (Array.isArray(next.bands)) {
          const validB = Array.from(new Set(next.bands.filter((id) => HERO_BAND_DEFS.some((d) => d.id === id))));
          if (validB.length > 0) {
            appState.selectedBands = validB;
            changed = true;
          }
        }
        if (changed) saveHeroFilters();
      },
      openPrintWithPreset: (preset) => {
        Object.assign(appState.printState, preset || {});
        if (appState.printState.unitId === 'ERROR_BOOK') {
          appState.printState.track = 'ALL';
          appState.printState.difficulty = 'ALL';
        } else {
          syncHeroFiltersToPrintState();
        }
        appState.printState.selectedIds = null;
        renderPrintCenter();
      },
      toast: toast,
      initialFilter: initialFilter || null
    });
  }

  /* --------------------------------------------------------------------------
     錯題本 (Error Book)
     -------------------------------------------------------------------------- */
  function renderErrorBook() {
    appState.view = 'errors';
    const app = document.getElementById('app');
    const bank = typeof MATH_BANK !== 'undefined' ? MATH_BANK : [];
    const errIds = appState.userData.errorBook || [];
    const errItems = errIds.map((id) => bank.find((q) => q.id === id)).filter(Boolean);

    app.innerHTML =
      `<div class="arena-filter-card">` +
      `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">` +
      `<h2 style="margin:0;">🔥 個人錯題本（共 ${errItems.length} 題）</h2>` +
      `<div style="display:flex;gap:8px;flex-wrap:wrap;">` +
      `<button type="button" class="btn sm" id="err-home-btn">← 回首頁</button>` +
      (errItems.length > 0 ? `<button type="button" class="btn primary sm" id="err-practice-all">🚀 全部重練</button>` : '') +
      (errItems.length > 0 ? `<button type="button" class="btn amber sm" id="err-print-btn">🖨️ 錯題印成 A4 卷</button>` : '') +
      `</div></div>` +
      (errItems.length === 0
        ? `<p style="text-align:center;padding:30px;color:#475569;font-weight:700;">目前錯題本是空的！繼續保持超棒的！</p>`
        : `<div style="margin-top:14px;display:flex;flex-direction:column;gap:10px;">` +
          errItems.map((q) => {
            const cnt = (appState.userData.errorCounts || {})[q.id] || 1;
            return (
              `<div class="subq-card" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">` +
              `<div style="flex:1;min-width:220px;">` +
              `<div style="margin-bottom:4px;"><span class="q-tag unit">${esc(q.unitId || q.targetUnitId)}</span> <span class="q-tag" style="background:#fee2e2;color:#b91c1c;">錯 ${cnt} 次</span></div>` +
              `<div style="font-weight:700;line-height:1.9;">${annotate(q.question || '')}</div>` +
              `</div>` +
              `<div style="display:flex;gap:6px;">` +
              `<button type="button" class="btn sm primary" data-err-one="${esc(q.id)}">重練</button>` +
              `<button type="button" class="btn sm" data-err-remove="${esc(q.id)}">移出</button>` +
              `</div></div>`
            );
          }).join('') + `</div>`) +
      `</div>`;

    document.getElementById('err-home-btn').onclick = renderHome;
    const pracAll = document.getElementById('err-practice-all');
    if (pracAll) pracAll.onclick = () => openArena({ fixedIds: errItems.map((q) => q.id), mode: 'error_book', autoStart: true });
    const printBtn = document.getElementById('err-print-btn');
    if (printBtn) printBtn.onclick = () => {
      appState.printState.unitId = 'ERROR_BOOK';
      appState.printState.track = 'ALL';
      appState.printState.difficulty = 'ALL';
      appState.printState.selectedIds = null;
      appState.printState.docMode = 'student';
      renderPrintCenter();
    };
    app.querySelectorAll('[data-err-one]').forEach((b) => {
      b.onclick = () => openArena({ fixedIds: [b.dataset.errOne], mode: 'error_book', autoStart: true });
    });
    app.querySelectorAll('[data-err-remove]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.errRemove;
        appState.userData.errorBook = (appState.userData.errorBook || []).filter((x) => x !== id);
        appState.userData.updatedAt = Date.now();
        saveLocalUser(appState.userId, appState.userData);
        cloud.schedulePush(appState.userId, () => appState.userData);
        refreshNav();
        renderErrorBook();
      };
    });
  }

  /* --------------------------------------------------------------------------
     A4 雙軌出卷與 15 校原卷直印 (Print Center + PrintQRCore v1.0.0)
     -------------------------------------------------------------------------- */
  function renderPrintStudentQuestion(q, qNo) {
    const stem = root.PrintQRCore ? root.PrintQRCore.stripLeadingQuestionNumber(q.question || '') : (q.question || '');
    const visualHtml =
      (q.stemVisual && root.KidsMathG2 ? `<div class="q-visual-box">${root.KidsMathG2.renderStepBlock(q.stemVisual, annotate)}</div>` : '') +
      (q.questionSvg ? `<div class="q-visual-box">${q.questionSvg}</div>` : '') +
      ((q.questionImage || q.stemImage) ? `<div class="q-visual-box"><img src="${esc(q.questionImage || q.stemImage)}" alt="附圖"></div>` : '');

    if (q.questionType === 'group') {
      const subsHtml = (q.subQuestions || []).map((sub) => {
        const sCols = (sub.choiceStyle !== 'handdraw' && Array.isArray(sub.options) && root.PrintQRCore && typeof root.PrintQRCore.computeOptionColumns === 'function')
          ? root.PrintQRCore.computeOptionColumns(sub.options, { compact: false })
          : 2;
        const sOpts = (sub.choiceStyle !== 'handdraw' && Array.isArray(sub.options))
          ? `<div class="print-opts cols-${sCols}">${sub.options.map((o, i) => `<div>(${['A', 'B', 'C', 'D'][i] || i + 1}) ${annotate(o)}</div>`).join('')}</div>`
          : `<div class="print-work-guide">✏️ 請畫圖或寫出答案：<div class="print-grid-5mm"></div></div>`;
        return `<div style="margin-top:8px;"><b>${esc(sub.label || '')}</b> ${annotate(sub.question || '')}${sOpts}</div>`;
      }).join('');
      return `<div class="print-q-block" data-print-qno="${qNo}"><div class="print-q-stem">${qNo}. ${annotate(stem)}</div>${visualHtml}${subsHtml}</div>`;
    }

    const letters = ['A', 'B', 'C', 'D'];
    const optCols = (q.choiceStyle !== 'handdraw' && Array.isArray(q.options) && root.PrintQRCore && typeof root.PrintQRCore.computeOptionColumns === 'function')
      ? root.PrintQRCore.computeOptionColumns(q.options, { compact: false })
      : 2;
    const optsHtml = (q.choiceStyle !== 'handdraw' && Array.isArray(q.options))
      ? `<div class="print-opts cols-${optCols}">${q.options.map((o, i) => `<div>(${letters[i] || i + 1}) ${annotate(o)}</div>`).join('')}</div>`
      : '';

    const needsWorkGuide = q.unitId === 'U6' || q.targetUnitId === 'U6' || q.choiceStyle === 'handdraw' || (q.question || '').length >= 22;
    const workHtml = needsWorkGuide
      ? `<div class="print-work-guide">先算：＿＿＿＿＿＿＿＿＿＿　再算：＿＿＿＿＿＿＿＿＿＿　答：＿＿＿＿＿<div class="print-grid-5mm"></div></div>`
      : '';

    return `<div class="print-q-block" data-print-qno="${qNo}"><div class="print-q-stem">${qNo}. ${annotate(stem)}</div>${visualHtml}${optsHtml}${workHtml}</div>`;
  }

  function renderPrintAnswerQuestion(q, qNo) {
    const stem = root.PrintQRCore ? root.PrintQRCore.stripLeadingQuestionNumber(q.question || '') : (q.question || '');
    if (q.questionType === 'group') {
      const subs = (q.subQuestions || []).map((sub) => {
        const merged = Object.assign({}, q, sub);
        return `<div style="margin-top:8px;"><b>${esc(sub.label || '')}</b> ${annotate(sub.question || '')}${root.KidsMathG2.renderFriendlyExplanation(merged, null, { annotateFn: annotate })}</div>`;
      }).join('');
      return `<div class="print-q-block" data-print-qno="${qNo}"><div class="print-q-stem">${qNo}. ${annotate(stem)}</div>${subs}</div>`;
    }
    return (
      `<div class="print-q-block" data-print-qno="${qNo}">` +
      `<div class="print-q-stem">${qNo}. ${annotate(stem)}</div>` +
      root.KidsMathG2.renderFriendlyExplanation(q, null, { annotateFn: annotate }) +
      `</div>`
    );
  }

  function buildQrSvg(url) {
    if (typeof root.qrcode !== 'function') return '';
    try {
      const qr = root.qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      return qr.createSvgTag({ cellSize: 2, margin: 1 });
    } catch (e) {
      return '';
    }
  }

  function updatePrintPageStyle(orientation) {
    let styleEl = document.getElementById('dynamic-print-page-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dynamic-print-page-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = orientation === 'landscape'
      ? '@page { size: A4 landscape; margin: 6mm; }'
      : '@page { size: A4 portrait; margin: 9mm 10mm; }';
  }

  function renderPrintCenter() {
    appState.view = 'print';
    const app = document.getElementById('app');
    const ps = appState.printState;
    const bank = typeof MATH_BANK !== 'undefined' ? MATH_BANK : [];
    const units = typeof MATH_UNITS !== 'undefined' ? MATH_UNITS : [];
    const rawPapers = typeof EXAM_RAW_PAPERS !== 'undefined' ? EXAM_RAW_PAPERS : [];
    const acc = syncMod.getAccount(appState.userId) || syncMod.ACCOUNTS[0];

    document.body.classList.toggle('print-hide-zhuyin', !ps.showZhuyin);

    // 3 層級聯篩選 (使用 PrintQRCore.computeCascadeCounts)
    const errSet = new Set(appState.userData.errorBook || []);
    const scopeMatches = (q) => {
      if (ps.unitId === 'ERROR_BOOK') return errSet.has(q.id);
      if (ps.unitId === 'EXAM_FINAL') return q.sourceType === 'exam' && (ps.schoolId === 'ALL' || q.schoolId === ps.schoolId);
      if (ps.unitId === 'ALL') return true;
      return q.unitId === ps.unitId || q.targetUnitId === ps.unitId || (q.unitRefs || []).includes(ps.unitId);
    };

    const batchDefs = [
      { id: 'ALL', label: '全部' },
      { id: 'textbook', label: '課本圖解', match: (q) => q.sourceType !== 'exam' && q.track === 'textbook' },
      { id: 'trap', label: '段考陷阱', match: (q) => q.sourceType !== 'exam' && q.track === 'trap' },
      { id: 'morning', label: '早餐數感', match: (q) => q.sourceType !== 'exam' && q.track === 'morning' },
      { id: 'exam', label: '名校真題', match: (q) => q.sourceType === 'exam' }
    ];
    const bandDefs = [
      { id: 'ALL', label: '全部難度' },
      { id: '1', label: 'L1', match: (q) => String(q.level || 1) === '1' },
      { id: '2', label: 'L2', match: (q) => String(q.level || 1) === '2' },
      { id: '3', label: 'L3', match: (q) => String(q.level || 1) === '3' },
      { id: '4', label: 'L4', match: (q) => String(q.level || 1) === '4' },
      { id: '5', label: 'L5', match: (q) => String(q.level || 1) === '5' }
    ];

    const scopePool = bank.filter(scopeMatches);
    const cascade = root.PrintQRCore && typeof root.PrintQRCore.computeCascadeCounts === 'function'
      ? root.PrintQRCore.computeCascadeCounts({
          basePool: scopePool,
          batchDefs: batchDefs,
          bandDefs: bandDefs,
          activeBatches: ps.track,
          activeBands: ps.difficulty
        })
      : { basePool: scopePool, batchPool: scopePool, pool: scopePool, batchCounts: { ALL: scopePool.length }, bandCounts: { ALL: scopePool.length }, activeBatch: 'ALL', activeBand: 'ALL', activeBatches: ['ALL'], activeBands: ['ALL'] };

    ps.track = cascade.activeBatch;
    ps.difficulty = cascade.activeBand;
    const pool = cascade.pool;
    const maxLen = Math.max(1, pool.length);
    const actualCount = Math.min(Math.max(1, Number(ps.count) || 10), pool.length);

    if (!ps.selectedIds && ps.docMode !== 'raw_exam') {
      ps.selectedIds = pool.slice(0, actualCount).map((q) => q.id);
    }
    const idMap = new Map(bank.map((q) => [q.id, q]));
    const selectedQuestions = (ps.selectedIds || []).map((id) => idMap.get(id)).filter(Boolean);

    const PRINT_SECTION_DEFS = [
      { id: 'mcq', title: '選擇題', match: (q) => !(q.isGroup || q.questionType === 'group') && Array.isArray(q.options) && q.options.length > 0 },
      { id: 'calc', title: '計算與應用題', match: (q) => !(q.isGroup || q.questionType === 'group') && !(Array.isArray(q.options) && q.options.length > 0) },
      { id: 'group', title: '綜合題組', match: (q) => !!(q.isGroup || q.questionType === 'group') }
    ];
    const groupedPrint = (ps.docMode !== 'raw_exam' && root.PrintQRCore && typeof root.PrintQRCore.groupAndOrderForPrint === 'function')
      ? root.PrintQRCore.groupAndOrderForPrint(selectedQuestions, PRINT_SECTION_DEFS)
      : {
          ordered: selectedQuestions,
          sections: selectedQuestions.length > 0
            ? [{ id: 'all', title: '練習題目', chineseNo: '一', items: selectedQuestions.map((item, i) => ({ item, qNo: i + 1 })), startNo: 1, endNo: selectedQuestions.length, count: selectedQuestions.length }]
            : []
        };
    const orderedQuestions = groupedPrint.ordered;

    const qrUrl = root.PrintQRCore
      ? root.PrintQRCore.buildPrintQrUrl({
          defaultPublicUrl: PUBLIC_BASE_URL,
          user: appState.userId,
          mode: ps.unitId === 'ERROR_BOOK' ? 'error_book' : 'qr_sheet',
          subj: 'g2_math',
          unit: ps.unitId,
          selected: orderedQuestions,
          bank: bank,
          fallbackParams: { unit: ps.unitId }
        })
      : PUBLIC_BASE_URL;
    const qrSvg = buildQrSvg(qrUrl);

    let previewHtml = '';
    if (ps.docMode === 'raw_exam') {
      const paper = rawPapers.find((p) => p.id === ps.rawSchool) || rawPapers[0];
      if (paper) {
        updatePrintPageStyle(paper.orientation);
        const imgs = (ps.rawDoc === 'answer' && paper.hasOfficialAnswer) ? paper.answerPages : paper.questionPages;
        previewHtml = imgs.map((src, i) =>
          `<div class="paper paper-raw-page ${paper.orientation === 'landscape' ? 'paper-landscape' : ''}">` +
          `<div style="font-size:11px;color:#64748b;margin-bottom:4px;" class="no-print">${esc(paper.title)} — 第 ${i + 1} / ${imgs.length} 頁（${ps.rawDoc === 'answer' ? '官方解答' : '原始試題'}）</div>` +
          `<img class="raw-exam-img" src="${esc(src)}" alt="${esc(paper.title)} 第 ${i + 1} 頁">` +
          `</div>`
        ).join('');
      }
    } else {
      updatePrintPageStyle('portrait');
      const isStudent = ps.docMode === 'student';
      const activeTrackLabels = !cascade.activeBatches.includes('ALL')
        ? batchDefs.filter((d) => d.id !== 'ALL' && cascade.activeBatches.includes(d.id)).map((d) => d.label)
        : [];
      const activeBandLabels = !cascade.activeBands.includes('ALL')
        ? bandDefs.filter((d) => d.id !== 'ALL' && cascade.activeBands.includes(d.id)).map((d) => d.label)
        : [];
      const filterSubtitleParts = [];
      if (activeTrackLabels.length > 0) filterSubtitleParts.push(`題型：${activeTrackLabels.join('＋')}`);
      if (activeBandLabels.length > 0) filterSubtitleParts.push(`難度：${activeBandLabels.join('＋')}`);
      const filterSubtitle = filterSubtitleParts.length > 0 ? ` ｜ ${filterSubtitleParts.join(' ｜ ')}` : '';
      const bodyRows = orderedQuestions.length === 0
        ? `<p style="padding:24px;text-align:center;color:#64748b;">此篩選條件目前沒有題目，請調整範圍或點擊「重新抽題」。</p>`
        : groupedPrint.sections.map((sec) => {
            const secBody = sec.items.map(({ item, qNo }) => (
              isStudent ? renderPrintStudentQuestion(item, qNo) : renderPrintAnswerQuestion(item, qNo)
            )).join('');
            return (
              `<section class="print-section print-section-${esc(sec.id)}">` +
              `<h3 class="print-section-head">${esc(sec.chineseNo)}、${esc(sec.title)} <small>（第 ${sec.startNo}${sec.endNo > sec.startNo ? `～${sec.endNo}` : ''} 題，共 ${sec.count} 題）</small></h3>` +
              `<div class="print-section-body">${secBody}</div>` +
              `</section>`
            );
          }).join('');

      previewHtml =
        `<div class="paper">` +
        `<div class="paper-header">` +
        `<div>` +
        `<h2 style="margin:0 0 4px;font-size:18px;">翰林二上數學練習卷（${isStudent ? '學生空白卷' : '家長圖解詳解卷'}）</h2>` +
        `<div style="font-size:13px;color:#334155;">學員：<strong>${esc(acc.name)}</strong> ｜ 範圍：${esc(ps.unitId)}${esc(filterSubtitle)} ｜ 共 ${orderedQuestions.length} 題 ｜ 日期：＿＿＿＿月＿＿＿＿日</div>` +
        `</div>` +
        `<div class="paper-qr-box">${qrSvg}<div>手機掃碼對答案</div></div>` +
        `</div>` +
        bodyRows +
        `</div>`;
    }

    const isSelActive = (activeArr, id, fallbackVal) => (
      root.PrintQRCore && typeof root.PrintQRCore.isSelectionActive === 'function'
        ? root.PrintQRCore.isSelectionActive(activeArr, id)
        : fallbackVal === id
    );

    const trackOpts = batchDefs.map((def) => {
      const cnt = cascade.batchCounts[def.id] || 0;
      const isOn = isSelActive(cascade.activeBatches, def.id, ps.track);
      return `<button type="button" class="chip-btn ${isOn ? 'active' : ''}" data-p-track="${def.id}" aria-pressed="${isOn}" ${def.id !== 'ALL' && cnt === 0 ? 'disabled' : ''}>${esc(def.label)} (${cnt})</button>`;
    }).join('');

    const diffOpts = bandDefs.map((def) => {
      const cnt = cascade.bandCounts[def.id] || 0;
      const isOn = isSelActive(cascade.activeBands, def.id, ps.difficulty);
      return `<button type="button" class="chip-btn ${isOn ? 'active' : ''}" data-p-diff="${def.id}" aria-pressed="${isOn}" ${def.id !== 'ALL' && cnt === 0 ? 'disabled' : ''}>${esc(def.label)} (${cnt})</button>`;
    }).join('');

    const rawSchoolOptions = rawPapers.map((p) =>
      `<option value="${esc(p.id)}" ${ps.rawSchool === p.id ? 'selected' : ''}>${esc(p.title)}${p.hasOfficialAnswer ? ' (含解答)' : ''}</option>`
    ).join('');

    const activeRawPaper = rawPapers.find((p) => p.id === ps.rawSchool) || rawPapers[0];

    app.innerHTML =
      `<div class="print-layout">` +
      `<aside class="print-config-card no-print">` +
      `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">` +
      `<h2 style="margin:0;font-size:17px;">🖨️ A4 出卷中心</h2>` +
      `<button type="button" class="btn sm" id="print-home-btn">← 回首頁</button>` +
      `</div>` +
      `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">` +
      `<button type="button" class="chip-btn ${ps.docMode === 'student' ? 'active' : ''}" data-p-mode="student">📝 學生空白卷</button>` +
      `<button type="button" class="chip-btn ${ps.docMode === 'answer_key' ? 'active' : ''}" data-p-mode="answer_key">🔑 家長詳解卷</button>` +
      `<button type="button" class="chip-btn ${ps.docMode === 'raw_exam' ? 'active' : ''}" data-p-mode="raw_exam">🏫 15 校原卷直印</button>` +
      `</div>` +
      (ps.docMode === 'raw_exam'
        ? `<div style="display:flex;flex-direction:column;gap:10px;">` +
          `<label style="font-size:13px;font-weight:800;">選擇學校考卷：<select id="print-raw-school-select" style="width:100%;margin-top:4px;padding:8px;border-radius:10px;border:1.5px solid #cbd5e1;">${rawSchoolOptions}</select></label>` +
          (activeRawPaper && activeRawPaper.hasOfficialAnswer
            ? `<div style="display:flex;gap:6px;"><button type="button" class="chip-btn ${ps.rawDoc === 'question' ? 'active' : ''}" data-raw-doc="question">原始題目卷</button><button type="button" class="chip-btn ${ps.rawDoc === 'answer' ? 'active' : ''}" data-raw-doc="answer">官方解答卷</button></div>`
            : `<div style="font-size:12.5px;color:#64748b;">此校無官方解答 PDF，僅提供題目原卷列印。</div>`) +
          `<button type="button" class="btn primary" id="do-print-btn">🖨️ 立即列印 A4</button>` +
          `</div>`
        : `<div style="display:flex;flex-direction:column;gap:10px;">` +
          `<div><div style="font-size:13px;font-weight:800;margin-bottom:5px;">1. 單元範圍</div><div style="display:flex;flex-wrap:wrap;gap:5px;">` +
          [`ALL`, ...units.map((u) => u.id), 'EXAM_FINAL', 'ERROR_BOOK'].map((uid) =>
            `<button type="button" class="chip-btn ${ps.unitId === uid ? 'active' : ''}" data-p-unit="${uid}">${uid === 'ALL' ? '全部' : uid === 'EXAM_FINAL' ? '🏆 名校' : uid === 'ERROR_BOOK' ? `🔥 錯題(${errSet.size})` : uid}</button>`
          ).join('') +
          `</div></div>` +
          `<div><div style="font-size:13px;font-weight:800;margin-bottom:5px;">2. 題型篩選</div><div style="display:flex;flex-wrap:wrap;gap:5px;">${trackOpts}</div></div>` +
          `<div><div style="font-size:13px;font-weight:800;margin-bottom:5px;">3. 難度篩選</div><div style="display:flex;flex-wrap:wrap;gap:5px;">${diffOpts}</div></div>` +
          `<div><div style="font-size:13px;font-weight:800;margin-bottom:5px;">4. 題數（上限 ${pool.length} 題）</div>` +
          `<div style="display:flex;align-items:center;gap:8px;">` +
          `<input type="range" id="print-q-range" min="1" max="${maxLen}" value="${actualCount}" style="flex:1;">` +
          `<input type="number" id="print-q-count-input" min="1" max="${maxLen}" value="${actualCount}" style="width:66px;padding:6px;border-radius:8px;border:1.5px solid #cbd5e1;font-weight:800;">` +
          `</div></div>` +
          `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:#f8fafc;border-radius:10px;">` +
          `<span style="font-size:13px;font-weight:800;">列印右置注音</span>` +
          `<button type="button" class="chip-btn ${ps.showZhuyin ? 'active' : ''}" id="print-zhuyin-toggle">${ps.showZhuyin ? '🔤 含注音' : '純國字'}</button>` +
          `</div>` +
          `<div style="display:flex;gap:8px;">` +
          `<button type="button" class="btn" id="redraw-print-btn" style="flex:1;">🎲 重新抽題</button>` +
          `<button type="button" class="btn primary" id="do-print-btn" style="flex:1;">🖨️ 列印 A4</button>` +
          `</div>` +
          `</div>`) +
      `</aside>` +
      `<section class="paper-preview-wrap">${previewHtml}</section>` +
      `</div>`;

    document.getElementById('print-home-btn').onclick = () => {
      document.body.classList.remove('print-hide-zhuyin');
      renderHome();
    };
    app.querySelectorAll('[data-p-mode]').forEach((b) => {
      b.onclick = () => {
        ps.docMode = b.dataset.pMode;
        if (ps.docMode === 'raw_exam' && !ps.rawSchool && rawPapers.length) ps.rawSchool = rawPapers[0].id;
        renderPrintCenter();
      };
    });
    const rawSel = document.getElementById('print-raw-school-select');
    if (rawSel) rawSel.onchange = () => { ps.rawSchool = rawSel.value; renderPrintCenter(); };
    app.querySelectorAll('[data-raw-doc]').forEach((b) => {
      b.onclick = () => { ps.rawDoc = b.dataset.rawDoc; renderPrintCenter(); };
    });

    app.querySelectorAll('[data-p-unit]').forEach((b) => {
      b.onclick = () => { ps.unitId = b.dataset.pUnit; ps.selectedIds = null; renderPrintCenter(); };
    });
    app.querySelectorAll('[data-p-track]').forEach((b) => {
      b.onclick = () => {
        const clicked = b.dataset.pTrack;
        if (root.PrintQRCore && typeof root.PrintQRCore.toggleMultiSelection === 'function') {
          const nextList = root.PrintQRCore.toggleMultiSelection(ps.track, clicked, batchDefs, cascade.batchCounts);
          ps.track = nextList.length === 1 ? nextList[0] : nextList;
        } else {
          ps.track = clicked;
        }
        ps.selectedIds = null;
        renderPrintCenter();
      };
    });
    app.querySelectorAll('[data-p-diff]').forEach((b) => {
      b.onclick = () => {
        const clicked = b.dataset.pDiff;
        if (root.PrintQRCore && typeof root.PrintQRCore.toggleMultiSelection === 'function') {
          const nextList = root.PrintQRCore.toggleMultiSelection(ps.difficulty, clicked, bandDefs, cascade.bandCounts);
          ps.difficulty = nextList.length === 1 ? nextList[0] : nextList;
        } else {
          ps.difficulty = clicked;
        }
        ps.selectedIds = null;
        renderPrintCenter();
      };
    });
    const rng = document.getElementById('print-q-range');
    const numInp = document.getElementById('print-q-count-input');
    const applyNewCount = (val) => {
      const clamped = Math.min(Math.max(1, parseInt(val, 10) || 1), Math.max(1, pool.length));
      ps.count = clamped;
      ps.selectedIds = null;
      renderPrintCenter();
    };
    if (rng) rng.onchange = () => applyNewCount(rng.value);
    if (numInp) numInp.onchange = () => applyNewCount(numInp.value);

    const zyBtn = document.getElementById('print-zhuyin-toggle');
    if (zyBtn) zyBtn.onclick = () => { ps.showZhuyin = !ps.showZhuyin; renderPrintCenter(); };

    const redraw = document.getElementById('redraw-print-btn');
    if (redraw) redraw.onclick = () => {
      const shuffled = pool.slice().sort(() => Math.random() - 0.5);
      ps.selectedIds = shuffled.slice(0, actualCount).map((q) => q.id);
      renderPrintCenter();
    };

    const doPrint = document.getElementById('do-print-btn');
    if (doPrint) doPrint.onclick = () => window.print();
  }

  /* --------------------------------------------------------------------------
     匯出給 AI (AIExportCore)
     -------------------------------------------------------------------------- */
  function renderExportCenter() {
    appState.view = 'export';
    const app = document.getElementById('app');
    const bank = typeof MATH_BANK !== 'undefined' ? MATH_BANK : [];
    const unitTitleMap = {};
    if (typeof MATH_UNITS !== 'undefined') MATH_UNITS.forEach((u) => { unitTitleMap[u.id] = u.title; });
    const allQuestionsMap = {};
    bank.forEach((q) => {
      const uid = q.unitId || q.targetUnitId || 'U6';
      const firstSub = (q.questionType === 'group' && Array.isArray(q.subQuestions) && q.subQuestions[0]) ? q.subQuestions[0] : q;
      const opts = Array.isArray(firstSub.options) ? firstSub.options : [];
      const optsStr = firstSub.choiceStyle === 'handdraw'
        ? '手繪作圖自評題'
        : opts.map((o, idx) => `${o}${idx === firstSub.answer ? '*' : ''}`).join(' | ');
      const correctStr = firstSub.choiceStyle === 'handdraw'
        ? '參考手繪圖解'
        : (opts[firstSub.answer] != null ? String(opts[firstSub.answer]) : '');
      allQuestionsMap[q.id] = {
        code: q.id,
        unit: unitTitleMap[uid] || uid,
        cat: q.track || 'exam',
        sch: q.examTitle || '翰林二上',
        q: q.question || '',
        opts: optsStr,
        correct: correctStr,
        trap: firstSub.trapCode || q.trapCode || '',
        concept: q.mnemonic || ''
      };
    });
    const acc = syncMod.getAccount(appState.userId) || syncMod.ACCOUNTS[0];

    if (root.AIExportCore && typeof root.AIExportCore.mountExportCenter === 'function') {
      root.AIExportCore.mountExportCenter(app, {
        subjectKey: 'g2_math',
        logsNode: 'g2_math_logs',
        dbUrl: syncMod.FIREBASE_DB_URL,
        uid: appState.userId,
        user: acc,
        supportsSlow: true,
        allQuestionsMap: allQuestionsMap,
        errorBookIds: appState.userData.errorBook || [],
        errorCounts: appState.userData.errorCounts || {},
        slowIds: appState.userData.uncertainIds || [],
        localLogs: appState.recentLogs || [],
        onBack: renderHome,
        onToast: toast,
        downloadFilenamePrefix: '二上數學AI練習'
      });
    } else {
      app.innerHTML = '<div class="arena-filter-card"><p>AI 匯出模組載入中...</p></div>';
    }
  }

  /* --------------------------------------------------------------------------
     啟動流程與網址參數還原 (QR 掃碼 / ?user= 專屬連結)
     -------------------------------------------------------------------------- */
  function bootstrap() {
    try {
      const savedZy = localStorage.getItem(KEY_BOPOMOFO);
      if (savedZy !== null) appState.bopomofoOn = savedZy === '1';
      const savedFont = localStorage.getItem(KEY_FONT_IDX);
      if (savedFont !== null) appState.fontIdx = Math.min(FONT_LEVELS.length - 1, Math.max(0, parseInt(savedFont, 10) || 1));
      const savedTracks = JSON.parse(localStorage.getItem(KEY_HERO_TRACKS) || 'null');
      if (Array.isArray(savedTracks) && savedTracks.length > 0) {
        const validT = savedTracks.filter((id) => HERO_TRACK_DEFS.some((d) => d.id === id));
        if (validT.length > 0) appState.selectedTracks = validT;
      }
      const savedBands = JSON.parse(localStorage.getItem(KEY_HERO_BANDS) || 'null');
      if (Array.isArray(savedBands) && savedBands.length > 0) {
        const validB = savedBands.filter((id) => HERO_BAND_DEFS.some((d) => d.id === id));
        if (validB.length > 0) appState.selectedBands = validB;
      }
    } catch (e) {}

    applyBopomofoState();
    applyFontScale();

    const params = new URLSearchParams(window.location.search || '');
    const rawUserParam = (params.get('user') || '').trim();
    const hasLockParam = params.get('lock') === '1';
    const normalizedUrlUid = rawUserParam ? syncMod.normalizeUserId(rawUserParam) : '';
    const isValidUrlUser = !!(normalizedUrlUid && syncMod.ACCOUNTS.some((a) => a.id === normalizedUrlUid));
    const guard = getGuard();

    let initialUid = '';
    try {
      initialUid = localStorage.getItem(KEY_ACTIVE_USER) || '';
      if (!initialUid && localStorage.getItem('g2_math_user_hugo_bro')) {
        initialUid = 'hugo_bro';
      }
    } catch (e) {}

    const confirmed = (() => {
      try { return localStorage.getItem(KEY_USER_CONFIRMED) === '1'; } catch (e) { return false; }
    })();
    const hasSavedOnDevice = !!(initialUid || confirmed);
    const savedUidNorm = initialUid ? syncMod.normalizeUserId(initialUid) : '';

    // 暫定本機帳號（絕不在衝突時靜默被 URL ?user= 覆寫）
    if (savedUidNorm && syncMod.ACCOUNTS.some((a) => a.id === savedUidNorm)) {
      appState.userId = savedUidNorm;
    } else if (!hasSavedOnDevice) {
      appState.userId = 'test1';
      appState.needsUserPrompt = true;
    }

    const lockedUid = guard ? guard.getDeviceLockUid(GUARD_PREFIX) : '';
    const conflictMode = guard
      ? guard.evaluateUrlUserConflict({
          savedUid: hasSavedOnDevice && savedUidNorm ? savedUidNorm : '',
          urlUid: normalizedUrlUid,
          lockedUid: lockedUid,
          isValidUser: isValidUrlUser
        })
      : (isValidUrlUser ? (hasSavedOnDevice ? 'conflict' : 'first_bind') : 'none');

    // 相容搬遷舊 hugo_bro 本機資料至 Lan
    if (appState.userId === 'Lan') {
      try {
        const legacyRaw = localStorage.getItem('g2_math_user_hugo_bro');
        const curRaw = localStorage.getItem(storageKeyForUser('Lan'));
        if (legacyRaw && !curRaw) {
          localStorage.setItem(storageKeyForUser('Lan'), legacyRaw);
        }
      } catch (e) {}
    }

    appState.userData = loadLocalUser(appState.userId);
    appState.recentLogs = loadLocalLogs(appState.userId);
    refreshNav();
    syncWithCloud(appState.userId);

    // 綁定 Topbar 按鈕
    document.getElementById('nav-home').onclick = renderHome;
    document.getElementById('nav-arena').onclick = () => openArena({
      unitId: 'ALL',
      tracks: appState.selectedTracks.slice(),
      bands: appState.selectedBands.slice()
    });
    document.getElementById('nav-errors').onclick = renderErrorBook;
    document.getElementById('nav-print').onclick = () => {
      if (appState.printState.unitId === 'ERROR_BOOK') {
        appState.printState.track = 'ALL';
        appState.printState.difficulty = 'ALL';
      } else {
        syncHeroFiltersToPrintState();
      }
      appState.printState.selectedIds = null;
      renderPrintCenter();
    };
    document.getElementById('nav-export').onclick = renderExportCenter;
    document.getElementById('nav-user').onclick = () => {
      const g = getGuard();
      const curAcc = syncMod.getAccount(appState.userId) || syncMod.ACCOUNTS[0];
      const curLock = g ? g.getDeviceLockUid(GUARD_PREFIX) : '';
      if (g && curLock && curLock === curAcc.id && !curAcc.isTest) {
        g.openLockedNoticeModal({
          account: curAcc,
          theme: getThemeObj(curAcc.id),
          onRemoveLock: () => {
            g.setDeviceLockUid(GUARD_PREFIX, null);
            refreshNav();
            toast(`🔓 已解除 ${curAcc.name} 的本機裝置鎖定`);
          },
          onUnlockAndSwitch: () => openUserModal(),
          onClose: () => {}
        });
        return;
      }
      openUserModal();
    };

    document.getElementById('nav-bopomofo-toggle').onclick = () => {
      appState.bopomofoOn = !appState.bopomofoOn;
      try { localStorage.setItem(KEY_BOPOMOFO, appState.bopomofoOn ? '1' : '0'); } catch (e) {}
      applyBopomofoState();
    };

    document.getElementById('nav-font').onclick = () => {
      appState.fontIdx = (appState.fontIdx + 1) % FONT_LEVELS.length;
      try { localStorage.setItem(KEY_FONT_IDX, String(appState.fontIdx)); } catch (e) {}
      applyFontScale();
    };

    document.getElementById('nav-sound').onclick = () => {
      if (root.G2Sound) {
        root.G2Sound.setEnabled(!root.G2Sound.isEnabled());
        refreshNav();
      }
    };

    // 預先解析是否由 QR Code 帶入題單
    const bank = typeof MATH_BANK !== 'undefined' ? MATH_BANK : [];
    let resolvedQr = null;
    if ((params.has('quiz_ids') || params.has('q_idx')) && root.PrintQRCore) {
      const candidate = root.PrintQRCore.resolveOrderedItemsFromParams(window.location.search, bank);
      if (candidate && Array.isArray(candidate.items) && candidate.items.length > 0) {
        resolvedQr = candidate;
      }
    }

    const launchQrIfAny = () => {
      if (resolvedQr) {
        if (window.history && window.history.replaceState) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
        openArena({
          fixedIds: resolvedQr.items.map((q) => q.id),
          mode: resolvedQr.modeParam || 'qr_sheet',
          autoStart: true
        });
        return true;
      }
      return false;
    };

    const clearUrlClean = () => {
      if (window.history && window.history.replaceState) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    };

    // 處理 ?user= 衝突或首次綁定
    if (conflictMode === 'conflict' && isValidUrlUser && guard) {
      const curAcc = syncMod.getAccount(appState.userId) || syncMod.ACCOUNTS[0];
      const urlAcc = syncMod.getAccount(normalizedUrlUid);
      renderHome();
      guard.openUrlConflictModal({
        currentAccount: curAcc,
        urlAccount: urlAcc,
        currentTheme: getThemeObj(curAcc.id),
        urlTheme: getThemeObj(urlAcc.id),
        isLocked: !!(lockedUid && lockedUid === curAcc.id),
        hasQuizItems: !!resolvedQr,
        onKeepCurrent: () => {
          guard.markSessionConfirmed(GUARD_PREFIX, curAcc.id, Date.now());
          clearUrlClean();
          launchQrIfAny();
        },
        onSwitchToUrl: () => {
          const proceedSwitch = () => {
            if (hasLockParam && !urlAcc.isTest) {
              guard.setDeviceLockUid(GUARD_PREFIX, urlAcc.id);
            } else if (lockedUid && lockedUid !== urlAcc.id) {
              guard.setDeviceLockUid(GUARD_PREFIX, null);
            }
            guard.markSessionConfirmed(GUARD_PREFIX, urlAcc.id, Date.now());
            clearUrlClean();
            switchUser(urlAcc.id, true);
            if (!launchQrIfAny()) toast(`已切換至 ${urlAcc.icon} ${urlAcc.name}`);
          };
          if (urlAcc.isTest) {
            proceedSwitch();
          } else {
            guard.openLetterPadModal({
              account: urlAcc,
              theme: getThemeObj(urlAcc.id),
              onSuccess: proceedSwitch,
              onCancel: () => {
                clearUrlClean();
                launchQrIfAny();
              }
            });
          }
        }
      });
      return;
    }

    if (conflictMode === 'first_bind' && isValidUrlUser) {
      const urlAcc = syncMod.getAccount(normalizedUrlUid);
      renderHome();
      if (guard && !urlAcc.isTest) {
        guard.openLetterPadModal({
          account: urlAcc,
          theme: getThemeObj(urlAcc.id),
          title: `${urlAcc.icon} 歡迎！請先拼出 ${urlAcc.name} 確認身分`,
          subtitle: hasLockParam
            ? '確認後會幫你記住並鎖定這台裝置喔！'
            : '確認一次後，這台裝置就會記住你的帳號喔！',
          onSuccess: () => {
            if (hasLockParam) guard.setDeviceLockUid(GUARD_PREFIX, urlAcc.id);
            guard.markSessionConfirmed(GUARD_PREFIX, urlAcc.id, Date.now());
            clearUrlClean();
            switchUser(urlAcc.id, true);
            if (!launchQrIfAny()) {
              toast(hasLockParam ? `🔒 已綁定並鎖定為 ${urlAcc.icon} ${urlAcc.name}` : `已切換至 ${urlAcc.icon} ${urlAcc.name}`);
            }
          },
          onCancel: () => {
            clearUrlClean();
            openUserModal({ firstVisit: true });
          }
        });
        return;
      }
      if (guard) guard.markSessionConfirmed(GUARD_PREFIX, urlAcc.id, Date.now());
      switchUser(urlAcc.id, true);
      if (launchQrIfAny()) return;
      return;
    }

    if (isValidUrlUser && normalizedUrlUid === appState.userId && guard) {
      const curAcc = syncMod.getAccount(appState.userId) || syncMod.ACCOUNTS[0];
      if (hasLockParam && !curAcc.isTest) {
        guard.setDeviceLockUid(GUARD_PREFIX, curAcc.id);
        refreshNav();
      }
      guard.markSessionConfirmed(GUARD_PREFIX, curAcc.id, Date.now());
    }

    const launchedQr = launchQrIfAny();
    if (!launchedQr) renderHome();

    if (appState.needsUserPrompt) {
      openUserModal({ firstVisit: true });
      return;
    }

    // 進站全螢幕動物主題迎賓確認卡（新分頁 / 跨日 / 閒置 > 4h）
    const curAcc = syncMod.getAccount(appState.userId) || syncMod.ACCOUNTS[0];
    if (guard && !curAcc.isTest) {
      const meta = guard.getLastConfirmedMeta(GUARD_PREFIX);
      const shouldConfirm = guard.shouldPromptIdentityConfirm({
        uid: curAcc.id,
        isTest: curAcc.isTest,
        lockedUid: guard.getDeviceLockUid(GUARD_PREFIX),
        sessionConfirmedUid: guard.getSessionConfirmedUid(GUARD_PREFIX),
        lastConfirmedAt: meta.uid === curAcc.id ? meta.confirmedAt : 0,
        nowMs: Date.now()
      });
      if (shouldConfirm) {
        guard.openIdentityConfirmModal({
          account: curAcc,
          theme: getThemeObj(curAcc.id),
          onConfirm: () => {
            guard.markSessionConfirmed(GUARD_PREFIX, curAcc.id, Date.now());
          },
          onSwitch: () => {
            openUserModal();
          }
        });
      }
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})(typeof globalThis !== 'undefined' ? globalThis : this);
