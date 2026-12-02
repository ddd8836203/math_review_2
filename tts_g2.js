/* ==========================================================================
   國小二年級數學學習網頁 — 「🔊 念題目給我聽」語音報讀引擎 (tts_g2.js)
   支援瀏覽器 (window.G2TTS) 與 Node.js 測試 (module.exports)
   ========================================================================== */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.G2TTS = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  let activeBtn = null;

  function isSupported() {
    return typeof window !== 'undefined' &&
      typeof window.speechSynthesis !== 'undefined' &&
      typeof window.SpeechSynthesisUtterance !== 'undefined';
  }

  function stripHtmlToPlainText(rawHtml) {
    const str = String(rawHtml || '');
    if (!str) return '';

    // 1. 先移除 <svg>...</svg> 與注音標籤 <rt>...</rt> / .zy-rt
    let cleaned = str
      .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/gi, '')
      .replace(/<span[^>]*class="[^"]*\bzy-(?:rt|col|syms|tone|neutral)\b[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '');

    // 2. 移除其餘 HTML 標籤與常用實體
    cleaned = cleaned
      .replace(/<br\s*\/?>/gi, '，')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '小於')
      .replace(/&gt;/gi, '大於')
      .replace(/&amp;/gi, ' ')
      .replace(/&quot;/gi, '');

    return cleaned;
  }

  function normalizeMathSpeech(text) {
    let s = String(text || '');
    if (!s) return '';

    // 報讀時刻如 2:37 或 11:55 ➔ 2 點 37 分
    s = s.replace(/(\d{1,2})\s*[:：]\s*(\d{2})/g, function (_, h, m) {
      return h + '點' + parseInt(m, 10) + '分';
    });

    // 長空白底線或括號填空 ➔ 「幾」或「多少」
    s = s
      .replace(/[＿_]{2,}/g, '多少')
      .replace(/（\s*）/g, '多少')
      .replace(/\(\s*\)/g, '多少');

    // 數學符號口語化
    s = s
      .replace(/×/g, '乘以')
      .replace(/÷/g, '除以')
      .replace(/[＋+]/g, '加')
      .replace(/[－−-]/g, '減')
      .replace(/[＝=]/g, '等於')
      .replace(/[＞>]/g, '大於')
      .replace(/[＜<]/g, '小於')
      .replace(/\bcm\b/gi, '公分')
      .replace(/\bm\b/gi, '公尺')
      .replace(/□/g, '正方形方格')
      .replace(/△/g, '三角形半格')
      .replace(/[①②③④⑤]/g, '');

    // 清理多餘空白與注音符號殘留
    s = s.replace(/[\u3105-\u312f\u02ca\u02c7\u02cb\u02d9]/g, '');
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  function extractSpeakableText(htmlOrEl) {
    if (!htmlOrEl) return '';
    let raw = '';
    if (typeof htmlOrEl === 'string') {
      raw = htmlOrEl;
    } else if (typeof htmlOrEl.cloneNode === 'function') {
      const clone = htmlOrEl.cloneNode(true);
      if (typeof clone.querySelectorAll === 'function') {
        clone.querySelectorAll('rt, .zy-rt, svg, .no-tts').forEach(function (n) {
          n.remove();
        });
      }
      raw = clone.textContent || '';
    } else if (typeof htmlOrEl.textContent === 'string') {
      raw = htmlOrEl.textContent;
    }
    const plain = stripHtmlToPlainText(raw);
    return normalizeMathSpeech(plain);
  }

  function pickZhTwVoice(synth) {
    try {
      const voices = synth.getVoices ? synth.getVoices() : [];
      if (!Array.isArray(voices) || voices.length === 0) return null;
      return (
        voices.find(function (v) { return /^zh[-_]TW$/i.test(v.lang); }) ||
        voices.find(function (v) { return /^zh[-_]Hant/i.test(v.lang); }) ||
        voices.find(function (v) { return /^zh/i.test(v.lang); }) ||
        null
      );
    } catch (e) {
      return null;
    }
  }

  function resetBtnState() {
    if (activeBtn) {
      activeBtn.classList.remove('is-speaking');
      if (activeBtn.dataset && activeBtn.dataset.idleLabel) {
        activeBtn.textContent = activeBtn.dataset.idleLabel;
      }
      activeBtn = null;
    }
  }

  function stop() {
    if (isSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }
    resetBtnState();
  }

  function speak(htmlOrEl, btnEl) {
    if (!isSupported()) return false;
    const synth = window.speechSynthesis;

    // 若同一顆按鈕正在播報，再點一次即停止
    if (btnEl && activeBtn === btnEl && synth.speaking) {
      stop();
      return false;
    }

    stop();

    const text = extractSpeakableText(htmlOrEl);
    if (!text) return false;

    try {
      const utter = new window.SpeechSynthesisUtterance(text);
      utter.lang = 'zh-TW';
      utter.rate = 0.9;
      utter.pitch = 1.05;
      const voice = pickZhTwVoice(synth);
      if (voice) utter.voice = voice;

      if (btnEl) {
        activeBtn = btnEl;
        if (!btnEl.dataset.idleLabel) {
          btnEl.dataset.idleLabel = btnEl.textContent || '🔊 念題目';
        }
        btnEl.classList.add('is-speaking');
        btnEl.textContent = '⏹️ 停止念題';
      }

      utter.onend = resetBtnState;
      utter.onerror = resetBtnState;
      synth.speak(utter);
      return true;
    } catch (e) {
      resetBtnState();
      return false;
    }
  }

  return {
    isSupported: isSupported,
    stripHtmlToPlainText: stripHtmlToPlainText,
    normalizeMathSpeech: normalizeMathSpeech,
    extractSpeakableText: extractSpeakableText,
    speak: speak,
    stop: stop
  };
});
