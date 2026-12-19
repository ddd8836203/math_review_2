/* ==========================================================================
   國小二年級學習網頁 — 帳號防誤觸與身分確認鎖 (G2AccountGuard)
   (shared/g2_account_guard.js)
   三層防呆：
     1. 3x3 英文字母九宮格拼名解鎖（支援重複字母、防混淆字、免軟鍵盤）
     2. 進站全螢幕動物主題迎賓確認卡（新分頁 / 跨日 / 閒置 > 4h）
     3. ?user= 連結防劫持守衛 + 本機裝置鎖 (&lock=1)
   UMD/IIFE — 支援瀏覽器 (window.G2AccountGuard) 與 Node.js 測試 (module.exports)
   ========================================================================== */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.G2AccountGuard = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const DEFAULT_MAX_IDLE_MS = 4 * 60 * 60 * 1000;
  const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
  const STYLE_ELEMENT_ID = 'g2-account-guard-styles';
  const MODAL_ELEMENT_ID = 'g2-account-guard-modal';

  const CONFUSABLE_PAIRS = [
    ['I', 'L'],
    ['O', 'Q']
  ];

  const STORAGE_KEYS = {
    lockUid: 'guard_device_lock_uid',
    lastConfirmedAt: 'guard_last_confirmed_at',
    lastConfirmedUid: 'guard_last_confirmed_uid',
    sessionConfirmedUid: 'guard_session_confirmed_uid'
  };

  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shuffleWithRng(arr, rng) {
    const out = arr.slice();
    const rand = typeof rng === 'function' ? rng : Math.random;
    for (let i = out.length - 1; i > 0; i--) {
      const r = rand();
      const j = Math.floor((r >= 0 && r < 1 ? r : Math.abs(r) % 1) * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  /* --------------------------------------------------------------------------
     純函式核心 API（可於 Node.js 直接單元測試）
     -------------------------------------------------------------------------- */
  function extractNameLetters(name) {
    const raw = String(name || '').trim();
    const matches = raw.toUpperCase().match(/[A-Z]/g);
    return matches ? matches : [];
  }

  function getConfusableExclusions(letterSet) {
    const excluded = new Set();
    for (let i = 0; i < CONFUSABLE_PAIRS.length; i++) {
      const a = CONFUSABLE_PAIRS[i][0];
      const b = CONFUSABLE_PAIRS[i][1];
      if (letterSet.has(a) && !letterSet.has(b)) excluded.add(b);
      if (letterSet.has(b) && !letterSet.has(a)) excluded.add(a);
    }
    return excluded;
  }

  function buildLetterGrid(name, opts) {
    const options = opts || {};
    const rng = typeof options.rng === 'function' ? options.rng : Math.random;
    const minCells = Math.max(9, Number(options.minCells) || 9);
    const letters = extractNameLetters(name);
    const uniqueSet = new Set(letters);
    const uniqueList = Array.from(uniqueSet);

    const targetBase = Math.max(minCells, uniqueList.length);
    const cellCount = targetBase <= 9 ? 9 : Math.ceil(targetBase / 3) * 3;
    const needCount = Math.max(0, cellCount - uniqueList.length);

    const excluded = getConfusableExclusions(uniqueSet);
    const distractorPool = ALPHABET.filter(function (ch) {
      return !uniqueSet.has(ch) && !excluded.has(ch);
    });

    const shuffledPool = shuffleWithRng(distractorPool, rng);
    const pickedDistractors = shuffledPool.slice(0, needCount);

    return shuffleWithRng(uniqueList.concat(pickedDistractors), rng);
  }

  function createSpellState(name) {
    const targetName = String(name || '').trim();
    const targetLetters = extractNameLetters(targetName);
    return {
      targetName: targetName,
      targetLetters: targetLetters,
      index: 0,
      entered: [],
      completed: targetLetters.length === 0,
      lastStatus: targetLetters.length === 0 ? 'complete' : 'idle',
      expectedNext: targetLetters.length > 0 ? targetLetters[0] : null
    };
  }

  function applyLetterTap(state, ch) {
    if (!state || !Array.isArray(state.targetLetters)) {
      throw new TypeError('Invalid spell state');
    }
    if (state.completed) {
      return {
        targetName: state.targetName,
        targetLetters: state.targetLetters.slice(),
        index: state.index,
        entered: state.entered.slice(),
        completed: true,
        lastStatus: 'complete',
        expectedNext: null
      };
    }

    const upper = String(ch || '').trim().toUpperCase().slice(0, 1);
    const expected = state.targetLetters[state.index];
    const entered = state.entered.slice();

    if (upper && upper === expected) {
      entered.push(upper);
      const nextIndex = state.index + 1;
      const done = nextIndex >= state.targetLetters.length;
      return {
        targetName: state.targetName,
        targetLetters: state.targetLetters.slice(),
        index: nextIndex,
        entered: entered,
        completed: done,
        lastStatus: done ? 'complete' : 'ok',
        expectedNext: done ? null : state.targetLetters[nextIndex]
      };
    }

    return {
      targetName: state.targetName,
      targetLetters: state.targetLetters.slice(),
      index: state.index,
      entered: entered,
      completed: false,
      lastStatus: 'wrong',
      expectedNext: expected
    };
  }

  function backspaceSpell(state) {
    if (!state || !Array.isArray(state.targetLetters)) {
      throw new TypeError('Invalid spell state');
    }
    if (state.index <= 0) {
      return {
        targetName: state.targetName,
        targetLetters: state.targetLetters.slice(),
        index: 0,
        entered: [],
        completed: state.targetLetters.length === 0,
        lastStatus: 'idle',
        expectedNext: state.targetLetters[0] || null
      };
    }
    const nextIndex = state.index - 1;
    return {
      targetName: state.targetName,
      targetLetters: state.targetLetters.slice(),
      index: nextIndex,
      entered: state.entered.slice(0, nextIndex),
      completed: false,
      lastStatus: 'idle',
      expectedNext: state.targetLetters[nextIndex] || null
    };
  }

  function resetSpell(state) {
    return createSpellState(state && state.targetName ? state.targetName : '');
  }

  function getTaipeiDateKey(nowMs) {
    const ms = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    return new Date(ms + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
  }

  function shouldPromptIdentityConfirm(params) {
    const p = params || {};
    const uid = String(p.uid || '').trim();
    if (!uid || p.isTest === true) return false;
    const lockedUid = String(p.lockedUid || '').trim();
    if (lockedUid && lockedUid === uid) return false;

    const sessionConfirmedUid = String(p.sessionConfirmedUid || '').trim();
    if (sessionConfirmedUid !== uid) return true;

    const lastConfirmedAt = Number(p.lastConfirmedAt || 0);
    const nowMs = Number.isFinite(Number(p.nowMs)) ? Number(p.nowMs) : Date.now();
    const maxIdleMs = Number.isFinite(Number(p.maxIdleMs)) ? Number(p.maxIdleMs) : DEFAULT_MAX_IDLE_MS;

    if (!lastConfirmedAt || lastConfirmedAt <= 0) return true;
    if (nowMs - lastConfirmedAt >= maxIdleMs) return true;
    if (getTaipeiDateKey(lastConfirmedAt) !== getTaipeiDateKey(nowMs)) return true;

    return false;
  }

  function evaluateUrlUserConflict(params) {
    const p = params || {};
    const urlUid = String(p.urlUid || '').trim();
    if (!urlUid || !p.isValidUser) return 'none';

    const savedUid = String(p.savedUid || '').trim();
    const lockedUid = String(p.lockedUid || '').trim();

    if (!savedUid) return 'first_bind';
    if ((lockedUid && lockedUid !== urlUid) || savedUid !== urlUid) return 'conflict';
    return 'none';
  }

  /* --------------------------------------------------------------------------
     儲存存取 Helpers（雙站 prefix 隔離）
     -------------------------------------------------------------------------- */
  function safeGetLocal(key) {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function safeSetLocal(key, val) {
    try {
      if (typeof localStorage === 'undefined') return;
      if (val === null || val === undefined || val === '') localStorage.removeItem(key);
      else localStorage.setItem(key, String(val));
    } catch (e) {}
  }

  function safeGetSession(key) {
    try {
      return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function safeSetSession(key, val) {
    try {
      if (typeof sessionStorage === 'undefined') return;
      if (val === null || val === undefined || val === '') sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, String(val));
    } catch (e) {}
  }

  function getDeviceLockUid(prefix) {
    const p = String(prefix || '');
    const raw = safeGetLocal(p + STORAGE_KEYS.lockUid);
    return raw ? String(raw).trim() : '';
  }

  function setDeviceLockUid(prefix, uidOrNull) {
    const p = String(prefix || '');
    const val = uidOrNull ? String(uidOrNull).trim() : '';
    safeSetLocal(p + STORAGE_KEYS.lockUid, val || null);
    return val;
  }

  function getSessionConfirmedUid(prefix) {
    const p = String(prefix || '');
    const raw = safeGetSession(p + STORAGE_KEYS.sessionConfirmedUid);
    return raw ? String(raw).trim() : '';
  }

  function getLastConfirmedMeta(prefix) {
    const p = String(prefix || '');
    const uid = safeGetLocal(p + STORAGE_KEYS.lastConfirmedUid) || '';
    const rawAt = Number(safeGetLocal(p + STORAGE_KEYS.lastConfirmedAt) || 0);
    return {
      uid: String(uid).trim(),
      confirmedAt: Number.isFinite(rawAt) && rawAt > 0 ? rawAt : 0
    };
  }

  function markSessionConfirmed(prefix, uid, nowMs) {
    const p = String(prefix || '');
    const cleanUid = String(uid || '').trim();
    const ts = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    if (!cleanUid) return;
    safeSetSession(p + STORAGE_KEYS.sessionConfirmedUid, cleanUid);
    safeSetLocal(p + STORAGE_KEYS.lastConfirmedUid, cleanUid);
    safeSetLocal(p + STORAGE_KEYS.lastConfirmedAt, String(ts));
  }

  function clearSessionConfirmed(prefix) {
    const p = String(prefix || '');
    safeSetSession(p + STORAGE_KEYS.sessionConfirmedUid, null);
  }

  /* --------------------------------------------------------------------------
     Scoped CSS 自動注入（含 @media print 保護）
     -------------------------------------------------------------------------- */
  function getInjectedCssText() {
    return [
      '.g2-guard-backdrop {',
      '  position: fixed; inset: 0; z-index: 9999;',
      '  display: flex; align-items: center; justify-content: center;',
      '  padding: 16px; box-sizing: border-box;',
      '  background: rgba(15, 23, 42, 0.58);',
      '  backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);',
      '  overflow-y: auto;',
      '}',
      '.g2-guard-card {',
      '  width: 100%; max-width: 440px; box-sizing: border-box;',
      '  background: #ffffff; color: #0f172a;',
      '  border-radius: 24px; overflow: hidden;',
      '  border: 2px solid var(--g2g-border, #cbd5e1);',
      '  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.28);',
      '  font-family: "Noto Sans TC", "PingFang TC", system-ui, sans-serif;',
      '  animation: g2-guard-pop 0.18s ease-out;',
      '}',
      '.g2-guard-strip {',
      '  height: 7px; width: 100%;',
      '  background: var(--g2g-strip, var(--g2g-primary, #5b4bdb));',
      '}',
      '.g2-guard-body { padding: 22px 20px 20px; text-align: center; }',
      '.g2-guard-avatar {',
      '  width: 72px; height: 72px; margin: 0 auto 10px;',
      '  border-radius: 22px; display: flex; align-items: center; justify-content: center;',
      '  font-size: 42px; line-height: 1;',
      '  background: var(--g2g-soft, #eef2ff);',
      '  border: 2px solid var(--g2g-border, #cbd5e1);',
      '}',
      '.g2-guard-title {',
      '  margin: 0; font-size: 21px; font-weight: 900; line-height: 1.35;',
      '  color: #0f172a;',
      '}',
      '.g2-guard-sub {',
      '  margin: 6px 0 0; font-size: 13.5px; line-height: 1.5; color: #475569; font-weight: 500;',
      '}',
      '.g2-guard-theme-chip {',
      '  display: inline-flex; align-items: center; gap: 6px;',
      '  margin-top: 8px; padding: 3px 10px; border-radius: 999px;',
      '  font-size: 12px; font-weight: 800;',
      '  background: var(--g2g-soft, #eef2ff); color: var(--g2g-dark, var(--g2g-primary, #4338ca));',
      '  border: 1px solid var(--g2g-border, #c7d2fe);',
      '}',
      '.g2-guard-target-name {',
      '  display: inline-block; margin-top: 12px; padding: 4px 14px;',
      '  border-radius: 12px; font-family: "Outfit", "Noto Sans TC", sans-serif;',
      '  font-size: 17px; font-weight: 800; letter-spacing: 0.06em;',
      '  background: var(--g2g-soft, #eef2ff); color: var(--g2g-dark, var(--g2g-primary, #3730a3));',
      '  border: 1.5px solid var(--g2g-border, #c7d2fe);',
      '}',
      '.g2-guard-slots {',
      '  display: flex; flex-wrap: wrap; justify-content: center; gap: 8px;',
      '  margin: 14px auto 8px; max-width: 340px;',
      '}',
      '.g2-guard-slot {',
      '  min-width: 34px; height: 42px; padding: 0 4px; box-sizing: border-box;',
      '  border-radius: 10px; border: 2px solid #cbd5e1; background: #f8fafc;',
      '  display: inline-flex; align-items: center; justify-content: center;',
      '  font-family: "Outfit", "Noto Sans TC", sans-serif;',
      '  font-size: 20px; font-weight: 800; color: #94a3b8;',
      '  transition: transform 0.14s ease, border-color 0.14s ease, background 0.14s ease;',
      '}',
      '.g2-guard-slot.is-filled {',
      '  background: var(--g2g-soft, #eef2ff);',
      '  border-color: var(--g2g-primary, #5b4bdb);',
      '  color: var(--g2g-dark, var(--g2g-primary, #3730a3));',
      '}',
      '.g2-guard-slot.is-next {',
      '  border-color: var(--g2g-primary, #5b4bdb);',
      '  background: #ffffff; color: var(--g2g-primary, #5b4bdb);',
      '  box-shadow: 0 0 0 3px rgba(91, 75, 219, 0.12);',
      '  transform: translateY(-1px);',
      '}',
      '.g2-guard-slot.is-done {',
      '  background: #dcfce7; border-color: #16a34a; color: #166534;',
      '}',
      '.g2-guard-feedback {',
      '  min-height: 24px; margin: 6px 0 4px; font-size: 14px; font-weight: 800;',
      '  color: #475569;',
      '}',
      '.g2-guard-feedback.is-wrong { color: #dc2626; }',
      '.g2-guard-feedback.is-ok { color: var(--g2g-dark, var(--g2g-primary, #4338ca)); }',
      '.g2-guard-feedback.is-done { color: #15803d; }',
      '.g2-guard-grid {',
      '  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));',
      '  gap: 12px; max-width: 300px; margin: 12px auto 14px;',
      '}',
      '.g2-guard-key {',
      '  min-height: 64px; border-radius: 16px;',
      '  border: 2px solid var(--g2g-border, #cbd5e1);',
      '  background: #ffffff; color: #0f172a;',
      '  font-family: "Outfit", "Noto Sans TC", system-ui, sans-serif;',
      '  font-size: 26px; font-weight: 800; line-height: 1;',
      '  cursor: pointer; touch-action: manipulation; user-select: none;',
      '  -webkit-tap-highlight-color: transparent;',
      '  box-shadow: 0 3px 0 rgba(15, 23, 42, 0.10);',
      '  transition: transform 0.08s ease, background 0.12s ease, border-color 0.12s ease;',
      '}',
      '.g2-guard-key:hover:not(:disabled) {',
      '  background: var(--g2g-soft, #f1f5f9);',
      '  border-color: var(--g2g-primary, #5b4bdb);',
      '}',
      '.g2-guard-key:active:not(:disabled) { transform: translateY(2px); box-shadow: none; }',
      '.g2-guard-key.is-wrong {',
      '  background: #fee2e2 !important; border-color: #ef4444 !important; color: #b91c1c !important;',
      '  animation: g2-guard-shake 0.34s ease;',
      '}',
      '.g2-guard-key.is-hit {',
      '  background: #dcfce7; border-color: #16a34a; color: #166534;',
      '}',
      '.g2-guard-key:disabled { opacity: 0.72; cursor: default; }',
      '.g2-guard-tools {',
      '  display: flex; justify-content: center; gap: 10px; flex-wrap: wrap;',
      '  margin-top: 4px;',
      '}',
      '.g2-guard-actions {',
      '  display: flex; flex-direction: column; gap: 10px; margin-top: 18px;',
      '}',
      '.g2-guard-actions-row {',
      '  display: flex; justify-content: center; gap: 10px; flex-wrap: wrap; margin-top: 12px;',
      '}',
      '.g2-guard-btn {',
      '  appearance: none; border-radius: 14px; padding: 12px 16px;',
      '  font-family: inherit; font-size: 15px; font-weight: 800;',
      '  cursor: pointer; touch-action: manipulation; border: 2px solid #cbd5e1;',
      '  background: #ffffff; color: #334155; transition: transform 0.08s ease, opacity 0.12s ease;',
      '}',
      '.g2-guard-btn:active { transform: translateY(1px); }',
      '.g2-guard-btn.primary {',
      '  background: var(--g2g-primary, #5b4bdb); border-color: var(--g2g-primary, #5b4bdb);',
      '  color: #ffffff; font-size: 16px; padding: 14px 18px;',
      '  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.14);',
      '}',
      '.g2-guard-btn.soft {',
      '  background: var(--g2g-soft, #f1f5f9); border-color: var(--g2g-border, #cbd5e1);',
      '  color: var(--g2g-dark, #334155);',
      '}',
      '.g2-guard-btn.danger {',
      '  background: #fef2f2; border-color: #fca5a5; color: #b91c1c;',
      '}',
      '.g2-guard-btn.sm { padding: 8px 14px; font-size: 13.5px; border-radius: 10px; }',
      '.g2-guard-btn.link-quiet {',
      '  background: transparent; border-color: #e2e8f0; color: #64748b;',
      '  font-size: 13px; padding: 9px 12px;',
      '}',
      '.g2-guard-conflict-box {',
      '  margin: 14px 0 4px; padding: 12px 14px; border-radius: 16px;',
      '  background: #fff7ed; border: 2px solid #fdba74; text-align: left;',
      '  font-size: 14px; line-height: 1.55; color: #7c2d12;',
      '}',
      '.g2-guard-vs {',
      '  display: flex; align-items: center; justify-content: center; gap: 10px;',
      '  margin: 14px 0 6px; flex-wrap: wrap;',
      '}',
      '.g2-guard-pill {',
      '  display: inline-flex; align-items: center; gap: 6px;',
      '  padding: 8px 12px; border-radius: 14px; font-size: 15px; font-weight: 900;',
      '  border: 2px solid #cbd5e1; background: #f8fafc; color: #0f172a;',
      '}',
      '.g2-guard-vs-arrow { font-size: 18px; font-weight: 900; color: #dc2626; }',
      '.g2-guard-note-chip {',
      '  margin-top: 10px; padding: 8px 12px; border-radius: 12px;',
      '  background: #eff6ff; border: 1.5px solid #93c5fd; color: #1e40af;',
      '  font-size: 13px; font-weight: 700;',
      '}',
      '@keyframes g2-guard-pop {',
      '  from { opacity: 0; transform: scale(0.95) translateY(6px); }',
      '  to { opacity: 1; transform: scale(1) translateY(0); }',
      '}',
      '@keyframes g2-guard-shake {',
      '  0%, 100% { transform: translateX(0); }',
      '  20% { transform: translateX(-6px); }',
      '  40% { transform: translateX(6px); }',
      '  60% { transform: translateX(-4px); }',
      '  80% { transform: translateX(4px); }',
      '}',
      '@media (max-width: 420px) {',
      '  .g2-guard-backdrop { padding: 10px; }',
      '  .g2-guard-body { padding: 18px 14px 16px; }',
      '  .g2-guard-title { font-size: 19px; }',
      '  .g2-guard-grid { gap: 10px; max-width: 276px; }',
      '  .g2-guard-key { min-height: 60px; font-size: 24px; }',
      '  .g2-guard-slot { min-width: 30px; height: 38px; font-size: 18px; }',
      '}',
      '@media print {',
      '  .g2-guard-backdrop { display: none !important; }',
      '}'
    ].join('\n');
  }

  function ensureStyles(doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !d.head) return;
    if (d.getElementById(STYLE_ELEMENT_ID)) return;
    const styleEl = d.createElement('style');
    styleEl.id = STYLE_ELEMENT_ID;
    styleEl.textContent = getInjectedCssText();
    d.head.appendChild(styleEl);
  }

  function themeVarsStyle(theme) {
    const t = theme || {};
    const primary = t.primary || '#5b4bdb';
    const dark = t.primaryDark || primary;
    const soft = t.soft || t.bg || '#eef2ff';
    const border = t.border || '#cbd5e1';
    const strip = t.topbarStrip || t.strip || primary;
    return (
      '--g2g-primary:' + escHtml(primary) + ';' +
      '--g2g-dark:' + escHtml(dark) + ';' +
      '--g2g-soft:' + escHtml(soft) + ';' +
      '--g2g-border:' + escHtml(border) + ';' +
      '--g2g-strip:' + escHtml(strip) + ';'
    );
  }

  function closeModal() {
    if (typeof document === 'undefined') return;
    const existing = document.getElementById(MODAL_ELEMENT_ID);
    if (existing) existing.remove();
  }

  function mountModal(innerHtml, ariaLabel, theme) {
    ensureStyles(document);
    closeModal();
    const backdrop = document.createElement('div');
    backdrop.id = MODAL_ELEMENT_ID;
    backdrop.className = 'g2-guard-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', String(ariaLabel || '帳號確認'));
    backdrop.innerHTML =
      '<div class="g2-guard-card" style="' + themeVarsStyle(theme) + '">' +
        '<div class="g2-guard-strip"></div>' +
        innerHtml +
      '</div>';
    document.body.appendChild(backdrop);
    return backdrop;
  }

  /* --------------------------------------------------------------------------
     防線 1：3×3 英文字母九宮格拼名解鎖
     -------------------------------------------------------------------------- */
  function openLetterPadModal(opts) {
    const options = opts || {};
    const account = options.account || {};
    const displayName = String(account.name || account.id || '').trim();
    const icon = account.icon || '👤';
    const theme = options.theme || account.theme || {};
    const allowCancel = options.allowCancel !== false;
    const gridLetters = buildLetterGrid(displayName);
    let spellState = createSpellState(displayName);
    let busy = false;

    const titleText = options.title || (icon + ' 請依序點出 ' + displayName + ' 的名字');
    const subText = options.subtitle || '看著上面的名字依序按字母，點錯不會重來喔！';

    const backdrop = mountModal(
      '<div class="g2-guard-body">' +
        '<div class="g2-guard-avatar">' + escHtml(icon) + '</div>' +
        '<h3 class="g2-guard-title">' + escHtml(titleText) + '</h3>' +
        '<p class="g2-guard-sub">' + escHtml(subText) + '</p>' +
        '<div class="g2-guard-target-name" aria-label="目標名字">目標：' + escHtml(displayName.toUpperCase()) + '</div>' +
        '<div class="g2-guard-slots" id="g2g-slots"></div>' +
        '<div class="g2-guard-feedback" id="g2g-feedback" aria-live="polite"></div>' +
        '<div class="g2-guard-grid" id="g2g-grid"></div>' +
        '<div class="g2-guard-tools">' +
          '<button type="button" class="g2-guard-btn sm" id="g2g-backspace">⌫ 退格</button>' +
          '<button type="button" class="g2-guard-btn sm" id="g2g-reset">🔄 重來</button>' +
          (allowCancel ? '<button type="button" class="g2-guard-btn sm link-quiet" id="g2g-cancel">取消</button>' : '') +
        '</div>' +
      '</div>',
      '拼名字確認：' + displayName,
      theme
    );

    const slotsEl = backdrop.querySelector('#g2g-slots');
    const feedbackEl = backdrop.querySelector('#g2g-feedback');
    const gridEl = backdrop.querySelector('#g2g-grid');
    const backBtn = backdrop.querySelector('#g2g-backspace');
    const resetBtn = backdrop.querySelector('#g2g-reset');
    const cancelBtn = backdrop.querySelector('#g2g-cancel');

    function renderSlots() {
      slotsEl.innerHTML = spellState.targetLetters.map(function (ch, idx) {
        const isFilled = idx < spellState.index;
        const isNext = !spellState.completed && idx === spellState.index;
        const cls = spellState.completed
          ? 'g2-guard-slot is-done'
          : isFilled
            ? 'g2-guard-slot is-filled'
            : isNext
              ? 'g2-guard-slot is-next'
              : 'g2-guard-slot';
        return '<span class="' + cls + '">' + (isFilled ? escHtml(spellState.entered[idx]) : '_') + '</span>';
      }).join('');
    }

    function setFeedback(text, kind) {
      feedbackEl.textContent = text || '';
      feedbackEl.className = 'g2-guard-feedback' + (kind ? ' ' + kind : '');
    }

    gridEl.innerHTML = gridLetters.map(function (ch) {
      return '<button type="button" class="g2-guard-key" data-g2g-ch="' + escHtml(ch) + '">' + escHtml(ch) + '</button>';
    }).join('');

    renderSlots();
    if (spellState.expectedNext) {
      setFeedback('請點第 1 個字母：' + spellState.expectedNext, 'is-ok');
    }

    gridEl.querySelectorAll('[data-g2g-ch]').forEach(function (btn) {
      btn.onclick = function () {
        if (busy || spellState.completed) return;
        const ch = btn.getAttribute('data-g2g-ch');
        const nextState = applyLetterTap(spellState, ch);
        spellState = nextState;

        if (nextState.lastStatus === 'wrong') {
          btn.classList.remove('is-wrong');
          void btn.offsetWidth;
          btn.classList.add('is-wrong');
          setTimeout(function () { btn.classList.remove('is-wrong'); }, 360);
          setFeedback('點錯囉！下一個字母是 ' + nextState.expectedNext + ' 喔！', 'is-wrong');
          return;
        }

        btn.classList.add('is-hit');
        setTimeout(function () { btn.classList.remove('is-hit'); }, 180);
        renderSlots();

        if (nextState.completed) {
          busy = true;
          gridEl.querySelectorAll('.g2-guard-key').forEach(function (k) { k.disabled = true; });
          if (backBtn) backBtn.disabled = true;
          if (resetBtn) resetBtn.disabled = true;
          if (cancelBtn) cancelBtn.disabled = true;
          setFeedback('🎉 太棒了！歡迎 ' + displayName + '！', 'is-done');
          setTimeout(function () {
            closeModal();
            if (typeof options.onSuccess === 'function') options.onSuccess(account);
          }, 260);
        } else {
          setFeedback('答對了！下一個字母是 ' + nextState.expectedNext, 'is-ok');
        }
      };
    });

    if (backBtn) {
      backBtn.onclick = function () {
        if (busy) return;
        spellState = backspaceSpell(spellState);
        renderSlots();
        setFeedback(
          spellState.expectedNext ? ('請點下一個字母：' + spellState.expectedNext) : '',
          'is-ok'
        );
      };
    }

    if (resetBtn) {
      resetBtn.onclick = function () {
        if (busy) return;
        spellState = resetSpell(spellState);
        renderSlots();
        setFeedback(
          spellState.expectedNext ? ('已重新開始，請點第 1 個字母：' + spellState.expectedNext) : '',
          'is-ok'
        );
      };
    }

    if (cancelBtn) {
      cancelBtn.onclick = function () {
        if (busy) return;
        closeModal();
        if (typeof options.onCancel === 'function') options.onCancel();
      };
    }

    return backdrop;
  }

  /* --------------------------------------------------------------------------
     防線 2：進站全螢幕動物主題迎賓確認卡
     -------------------------------------------------------------------------- */
  function openIdentityConfirmModal(opts) {
    const options = opts || {};
    const account = options.account || {};
    const displayName = String(account.name || account.id || '').trim();
    const icon = account.icon || '👤';
    const theme = options.theme || account.theme || {};
    const themeLabel = theme.label || account.themeLabel || '';

    const backdrop = mountModal(
      '<div class="g2-guard-body">' +
        '<div class="g2-guard-avatar">' + escHtml(icon) + '</div>' +
        '<h3 class="g2-guard-title">現在是 ' + escHtml(displayName) + ' 的帳號，是你本人嗎？</h3>' +
        (themeLabel ? '<div class="g2-guard-theme-chip">' + escHtml(icon) + ' ' + escHtml(themeLabel) + '</div>' : '') +
        '<p class="g2-guard-sub">先確認一次名字，練習紀錄與錯題本才會記在自己名下喔！</p>' +
        '<div class="g2-guard-actions">' +
          '<button type="button" class="g2-guard-btn primary" id="g2g-id-yes">✅ 是我（' + escHtml(displayName) + '），開始練習！</button>' +
          '<button type="button" class="g2-guard-btn soft" id="g2g-id-switch">🔄 不是我，換人</button>' +
        '</div>' +
      '</div>',
      '確認目前學員：' + displayName,
      theme
    );

    backdrop.querySelector('#g2g-id-yes').onclick = function () {
      closeModal();
      if (typeof options.onConfirm === 'function') options.onConfirm(account);
    };

    backdrop.querySelector('#g2g-id-switch').onclick = function () {
      closeModal();
      if (typeof options.onSwitch === 'function') options.onSwitch(account);
    };

    return backdrop;
  }

  /* --------------------------------------------------------------------------
     防線 3A：?user= 連結防劫持衝突卡
     -------------------------------------------------------------------------- */
  function openUrlConflictModal(opts) {
    const options = opts || {};
    const curAcc = options.currentAccount || {};
    const urlAcc = options.urlAccount || {};
    const curName = String(curAcc.name || curAcc.id || '').trim();
    const urlName = String(urlAcc.name || urlAcc.id || '').trim();
    const curIcon = curAcc.icon || '👤';
    const urlIcon = urlAcc.icon || '👤';
    const curTheme = options.currentTheme || curAcc.theme || {};
    const isLocked = !!options.isLocked;
    const hasQuizItems = !!options.hasQuizItems;

    const backdrop = mountModal(
      '<div class="g2-guard-body">' +
        '<h3 class="g2-guard-title" style="color:#b91c1c;">⚠️ 帳號不一樣喔！</h3>' +
        '<div class="g2-guard-vs">' +
          '<span class="g2-guard-pill">' + escHtml(curIcon) + ' 目前：' + escHtml(curName) + (isLocked ? ' 🔒' : '') + '</span>' +
          '<span class="g2-guard-vs-arrow">≠</span>' +
          '<span class="g2-guard-pill">' + escHtml(urlIcon) + ' 連結：' + escHtml(urlName) + '</span>' +
        '</div>' +
        '<div class="g2-guard-conflict-box">' +
          '這台裝置目前是 <b>' + escHtml(curIcon + ' ' + curName) + '</b>，' +
          '但你打開的連結指向 <b>' + escHtml(urlIcon + ' ' + urlName) + '</b>。' +
          '為了不弄亂別人的練習紀錄，我們先停在這裡確認一下！' +
        '</div>' +
        (hasQuizItems
          ? '<div class="g2-guard-note-chip">📱 放心！點「繼續用 ' + escHtml(curName) + '」一樣會幫你打開這份考卷題目！</div>'
          : '') +
        '<div class="g2-guard-actions">' +
          '<button type="button" class="g2-guard-btn primary" id="g2g-conflict-keep">✅ 繼續用 ' + escHtml(curIcon + ' ' + curName) + '</button>' +
          '<button type="button" class="g2-guard-btn danger" id="g2g-conflict-switch">🔄 切換成 ' + escHtml(urlIcon + ' ' + urlName) + '（需拼名字）</button>' +
        '</div>' +
      '</div>',
      '網址帳號衝突提醒',
      curTheme
    );

    backdrop.querySelector('#g2g-conflict-keep').onclick = function () {
      closeModal();
      if (typeof options.onKeepCurrent === 'function') options.onKeepCurrent(curAcc);
    };

    backdrop.querySelector('#g2g-conflict-switch').onclick = function () {
      closeModal();
      if (typeof options.onSwitchToUrl === 'function') options.onSwitchToUrl(urlAcc);
    };

    return backdrop;
  }

  /* --------------------------------------------------------------------------
     防線 3B：本機裝置已鎖定提示卡
     -------------------------------------------------------------------------- */
  function openLockedNoticeModal(opts) {
    const options = opts || {};
    const account = options.account || {};
    const displayName = String(account.name || account.id || '').trim();
    const icon = account.icon || '👤';
    const theme = options.theme || account.theme || {};

    const backdrop = mountModal(
      '<div class="g2-guard-body">' +
        '<div class="g2-guard-avatar">' + escHtml(icon) + '</div>' +
        '<h3 class="g2-guard-title">🔒 這台裝置已鎖定給 ' + escHtml(displayName) + '</h3>' +
        '<p class="g2-guard-sub">已開啟防誤切保護，平常打開就會直接進入 ' + escHtml(displayName) + ' 的練習空間。</p>' +
        '<div class="g2-guard-actions">' +
          '<button type="button" class="g2-guard-btn primary" id="g2g-lock-ok">知道了，繼續練習</button>' +
        '</div>' +
        '<div class="g2-guard-actions-row">' +
          '<button type="button" class="g2-guard-btn link-quiet" id="g2g-lock-remove">🔓 解除本機鎖定</button>' +
          '<button type="button" class="g2-guard-btn link-quiet" id="g2g-lock-switch">👥 解鎖並切換其他帳號</button>' +
        '</div>' +
      '</div>',
      '裝置鎖定提醒',
      theme
    );

    backdrop.querySelector('#g2g-lock-ok').onclick = function () {
      closeModal();
      if (typeof options.onClose === 'function') options.onClose();
    };

    backdrop.querySelector('#g2g-lock-remove').onclick = function () {
      closeModal();
      if (typeof options.onRemoveLock === 'function') options.onRemoveLock();
    };

    backdrop.querySelector('#g2g-lock-switch').onclick = function () {
      closeModal();
      if (typeof options.onUnlockAndSwitch === 'function') options.onUnlockAndSwitch();
    };

    backdrop.onclick = function (e) {
      if (e.target === backdrop) {
        closeModal();
        if (typeof options.onClose === 'function') options.onClose();
      }
    };

    return backdrop;
  }

  return {
    DEFAULT_MAX_IDLE_MS: DEFAULT_MAX_IDLE_MS,
    extractNameLetters: extractNameLetters,
    buildLetterGrid: buildLetterGrid,
    createSpellState: createSpellState,
    applyLetterTap: applyLetterTap,
    backspaceSpell: backspaceSpell,
    resetSpell: resetSpell,
    getTaipeiDateKey: getTaipeiDateKey,
    shouldPromptIdentityConfirm: shouldPromptIdentityConfirm,
    evaluateUrlUserConflict: evaluateUrlUserConflict,
    getDeviceLockUid: getDeviceLockUid,
    setDeviceLockUid: setDeviceLockUid,
    getSessionConfirmedUid: getSessionConfirmedUid,
    getLastConfirmedMeta: getLastConfirmedMeta,
    markSessionConfirmed: markSessionConfirmed,
    clearSessionConfirmed: clearSessionConfirmed,
    getInjectedCssText: getInjectedCssText,
    ensureStyles: ensureStyles,
    closeModal: closeModal,
    openLetterPadModal: openLetterPadModal,
    openIdentityConfirmModal: openIdentityConfirmModal,
    openUrlConflictModal: openUrlConflictModal,
    openLockedNoticeModal: openLockedNoticeModal
  };
});
