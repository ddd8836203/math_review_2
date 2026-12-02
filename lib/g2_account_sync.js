/* ==========================================================================
   國小二年級學習網頁 — Lan 帳號保護鎖、命名空間隔離與 Firebase 雲端同步引擎
   (g2_account_sync.js)
   支援瀏覽器 (window.G2AccountSync) 與 Node.js 測試 (module.exports)
   ========================================================================== */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.G2AccountSync = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const FIREBASE_DB_URL = 'https://math-review-6-default-rtdb.asia-southeast1.firebasedatabase.app';
  const DEFAULT_USER_ID = 'Lan';
  const LEGACY_USER_IDS = ['hugo_bro', 'lan'];

  const ACCOUNTS = [
    { id: 'Lan',      name: 'Ian',      icon: '🦁', isTest: false, protected: true },
    { id: 'Ben',      name: 'Ben',      icon: '🐯', isTest: false, protected: true },
    { id: 'Henry',    name: 'Henry',    icon: '🦖', isTest: false, protected: true },
    { id: 'Enoch',    name: 'Enoch',    icon: '🚀', isTest: false, protected: true },
    { id: 'Doo',      name: 'Doo',      icon: '🐼', isTest: false, protected: true },
    { id: 'Margaret', name: 'Margaret', icon: '🦄', isTest: false, protected: true },
    { id: 'test1',    name: 'Test 1',   icon: '🧪', isTest: true,  protected: false },
    { id: 'test2',    name: 'Test 2',   icon: '🔬', isTest: true,  protected: false },
    { id: 'test3',    name: 'Test 3',   icon: '🤖', isTest: true,  protected: false }
  ];

  function normalizeUserId(uid) {
    const raw = String(uid || '').trim();
    if (!raw) return DEFAULT_USER_ID;
    const lower = raw.toLowerCase();
    if (lower === 'lan' || lower === 'ian' || lower === 'hugo_bro') return 'Lan';
    const matched = ACCOUNTS.find(function (u) {
      return u.id.toLowerCase() === lower || u.name.toLowerCase() === lower;
    });
    return matched ? matched.id : raw;
  }

  function getAccount(uid) {
    const norm = normalizeUserId(uid);
    return ACCOUNTS.find(function (u) { return u.id === norm; }) || null;
  }

  function isProtectedAccount(uid) {
    const acc = getAccount(uid);
    return !!(acc && (acc.protected || !acc.isTest));
  }

  function canResetUser(uid) {
    const acc = getAccount(uid);
    return !!(acc && acc.isTest === true && !acc.protected);
  }

  function getFirebasePaths(subject, uid) {
    const cleanUid = String(uid || DEFAULT_USER_ID).replace(/[^a-zA-Z0-9_-]/g, '');
    if (subject === 'chinese') {
      return {
        userPath: '/g2_chinese_users/' + cleanUid + '.json',
        logPath: '/g2_chinese_logs/' + cleanUid
      };
    }
    if (subject === 'math') {
      return {
        userPath: '/g2_math_users/' + cleanUid + '.json',
        logPath: '/g2_math_logs/' + cleanUid
      };
    }
    throw new Error('Unsupported subject for Firebase paths: ' + subject);
  }

  function createEmptyUserData(resetAt) {
    return {
      errorCounts: {},
      correctCounts: {},
      errorBook: [],
      masteredIds: [],
      uncertainIds: [],
      unitProgress: {},
      updatedAt: resetAt || 0,
      resetAt: resetAt || 0
    };
  }

  function isLocalStateEffectivelyEmpty(data) {
    if (!data || typeof data !== 'object') return true;
    const hasErr = data.errorCounts && Object.keys(data.errorCounts).length > 0;
    const hasOk = data.correctCounts && Object.keys(data.correctCounts).length > 0;
    const hasBook = Array.isArray(data.errorBook) && data.errorBook.length > 0;
    const hasMaster = Array.isArray(data.masteredIds) && data.masteredIds.length > 0;
    const hasProg = data.unitProgress && Object.keys(data.unitProgress).length > 0;
    return !(hasErr || hasOk || hasBook || hasMaster || hasProg);
  }

  /**
   * 空本機防覆蓋守衛：防止新開裝置未下載雲端紀錄前就把遠端資料洗白
   */
  function shouldBlockEmptyPush(localData, remoteData, allowEmptyPush) {
    if (allowEmptyPush === true) return false;
    const localEmpty = isLocalStateEffectivelyEmpty(localData);
    const remoteHasData = remoteData && !isLocalStateEffectivelyEmpty(remoteData);
    return !!(localEmpty && remoteHasData);
  }

  function mergeCountsMax(a, b) {
    const out = Object.assign({}, a || {});
    const srcB = b || {};
    Object.keys(srcB).forEach(function (k) {
      const va = Number(out[k]) || 0;
      const vb = Number(srcB[k]) || 0;
      out[k] = Math.max(va, vb);
    });
    return out;
  }

  function unionStrings(arrA, arrB) {
    const s = new Set();
    (Array.isArray(arrA) ? arrA : []).forEach(function (x) { if (x) s.add(x); });
    (Array.isArray(arrB) ? arrB : []).forEach(function (x) { if (x) s.add(x); });
    return Array.from(s);
  }

  /**
   * 雙向合併本機與遠端學習紀錄（嚴格採 Math.max 計數與 resetAt 仲裁）
   */
  function mergeUserStats(localData, remoteData) {
    const loc = localData || createEmptyUserData(0);
    const rem = remoteData || createEmptyUserData(0);

    const locReset = Number(loc.resetAt) || 0;
    const remReset = Number(rem.resetAt) || 0;

    if (remReset > locReset) {
      return Object.assign(createEmptyUserData(remReset), rem);
    }
    if (locReset > remReset) {
      return Object.assign(createEmptyUserData(locReset), loc);
    }

    const mergedErrCounts = mergeCountsMax(loc.errorCounts, rem.errorCounts);
    const mergedOkCounts = mergeCountsMax(loc.correctCounts, rem.correctCounts);
    const mastered = unionStrings(loc.masteredIds, rem.masteredIds);
    const uncertain = unionStrings(loc.uncertainIds, rem.uncertainIds);

    // 錯題本保留任一端存在且未被雙端同時標為純熟的題目（以最新時間戳端為主）
    const useRemBookFirst = (Number(rem.updatedAt) || 0) > (Number(loc.updatedAt) || 0);
    const mergedBook = unionStrings(loc.errorBook, rem.errorBook);
    const masteredSet = new Set(mastered);
    const finalBook = useRemBookFirst
      ? (Array.isArray(rem.errorBook) ? rem.errorBook.slice() : mergedBook)
      : mergedBook.filter(function (id) { return !masteredSet.has(id) || (mergedErrCounts[id] || 0) > (mergedOkCounts[id] || 0); });

    const mergedProgress = Object.assign({}, loc.unitProgress || {});
    Object.keys(rem.unitProgress || {}).forEach(function (k) {
      const rp = rem.unitProgress[k];
      const lp = mergedProgress[k];
      if (!lp || (Number(rp && rp.updatedAt) || 0) >= (Number(lp && lp.updatedAt) || 0)) {
        mergedProgress[k] = rp;
      }
    });

    return {
      errorCounts: mergedErrCounts,
      correctCounts: mergedOkCounts,
      errorBook: finalBook,
      masteredIds: mastered,
      uncertainIds: uncertain,
      unitProgress: mergedProgress,
      updatedAt: Math.max(Number(loc.updatedAt) || 0, Number(rem.updatedAt) || 0),
      resetAt: Math.max(locReset, remReset)
    };
  }

  function resetUser(uid, options) {
    if (!canResetUser(uid)) {
      throw new Error('保護帳號 ' + (getAccount(uid) ? getAccount(uid).name : uid) + ' 禁止重置或清除！');
    }
    const opts = options || {};
    const now = Date.now();
    const emptyState = createEmptyUserData(now);
    if (opts.storage && opts.storageKey) {
      try {
        opts.storage.setItem(opts.storageKey, JSON.stringify(emptyState));
      } catch (e) {}
    }
    return emptyState;
  }

  /**
   * 建立瀏覽器端非同步 Firebase 同步客戶端
   */
  function createCloudClient(config) {
    const cfg = config || {};
    const subject = cfg.subject || 'chinese';
    const dbUrl = cfg.dbUrl || FIREBASE_DB_URL;
    let pushTimer = null;

    async function fetchRemoteUser(uid) {
      if (typeof fetch !== 'function') return null;
      const paths = getFirebasePaths(subject, uid);
      try {
        const res = await fetch(dbUrl + paths.userPath, { method: 'GET' });
        if (!res.ok) return null;
        return await res.json();
      } catch (e) {
        return null;
      }
    }

    async function pushUser(uid, localData, options) {
      if (typeof fetch !== 'function') return { ok: false, reason: 'no_fetch' };
      const opts = options || {};
      const paths = getFirebasePaths(subject, uid);
      try {
        const remote = await fetchRemoteUser(uid);
        if (shouldBlockEmptyPush(localData, remote, opts.allowEmptyPush)) {
          return { ok: false, reason: 'blocked_empty_push', remote: remote };
        }
        const payload = opts.allowEmptyPush ? localData : mergeUserStats(localData, remote);
        const res = await fetch(dbUrl + paths.userPath, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        return { ok: res.ok, merged: payload };
      } catch (e) {
        return { ok: false, reason: e.message };
      }
    }

    function schedulePush(uid, getLocalData) {
      if (pushTimer) clearTimeout(pushTimer);
      pushTimer = setTimeout(function () {
        const data = typeof getLocalData === 'function' ? getLocalData() : getLocalData;
        pushUser(uid, data, { allowEmptyPush: false });
      }, 450);
    }

    async function pushAnswerLog(uid, logKey, slimEntry) {
      if (typeof fetch !== 'function') return false;
      const paths = getFirebasePaths(subject, uid);
      try {
        const cleanKey = String(logKey || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_');
        const res = await fetch(dbUrl + paths.logPath + '/' + cleanKey + '.json', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(slimEntry)
        });
        return res.ok;
      } catch (e) {
        return false;
      }
    }

    return {
      fetchRemoteUser: fetchRemoteUser,
      pushUser: pushUser,
      schedulePush: schedulePush,
      pushAnswerLog: pushAnswerLog
    };
  }

  return {
    FIREBASE_DB_URL: FIREBASE_DB_URL,
    DEFAULT_USER_ID: DEFAULT_USER_ID,
    LEGACY_USER_IDS: LEGACY_USER_IDS,
    ACCOUNTS: ACCOUNTS,
    normalizeUserId: normalizeUserId,
    getAccount: getAccount,
    isProtectedAccount: isProtectedAccount,
    canResetUser: canResetUser,
    resetUser: resetUser,
    getFirebasePaths: getFirebasePaths,
    createEmptyUserData: createEmptyUserData,
    isLocalStateEffectivelyEmpty: isLocalStateEffectivelyEmpty,
    shouldBlockEmptyPush: shouldBlockEmptyPush,
    mergeUserStats: mergeUserStats,
    createCloudClient: createCloudClient
  };
});
