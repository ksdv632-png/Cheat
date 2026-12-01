// Голосове озвучення кроків (Web Speech API, uk-UA). Без залежностей; безпечно працює там, де API немає.
//   initVoice()      — викликається з main.js при старті: підхоплює список голосів
//   speak(text, {onend, onstart, rate})  — озвучити текст (попереднє озвучення скасовується)
//   stopSpeak()      — зупинити озвучення (onend скасованого НЕ викликається)
//   voiceSupported() — чи є speechSynthesis
//   voiceInfo()      — { supported, hasUk, name } — для підказок в інтерфейсі
//   isSpeaking()     — чи триває озвучення

let synth = null;
let ukVoice = null;
let inited = false;
let token = 0;       // збільшується при кожному speak/stop — застарілі колбеки ігноруються
let safety = 0;      // таймер-страховка, якщо браузер не надішле onend
let kick = 0;        // таймер старту (обхід Chrome-багу cancel→speak)
let speaking = false;

export function voiceSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
}

function pickVoice() {
  if (!synth) return;
  let list = [];
  try { list = synth.getVoices() || []; } catch { list = []; }
  ukVoice = list.find((v) => /^uk([-_]|$)/i.test(v.lang))
    || list.find((v) => /ukrain|українськ/i.test(v.name))
    || null;
}

/** Ініціалізація: безпечно викликати багаторазово. */
export function initVoice() {
  if (inited || !voiceSupported()) return;
  inited = true;
  synth = window.speechSynthesis;
  pickVoice();
  try { synth.addEventListener('voiceschanged', pickVoice); } catch { synth.onvoiceschanged = pickVoice; }
  window.addEventListener('pagehide', stopSpeak);
}

export function voiceInfo() {
  if (!voiceSupported()) return { supported: false, hasUk: false, name: '' };
  if (!inited) initVoice();
  return { supported: true, hasUk: !!ukVoice, name: ukVoice ? ukVoice.name : '' };
}

export function isSpeaking() { return speaking; }

/** Розбиває текст на фрази ≤ ~170 символів (довгі висловлювання Chrome обриває). */
function chunk(text) {
  const sentences = String(text).replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/);
  const out = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + ' ' + s).trim().length > 170 && cur) { out.push(cur); cur = s; } else cur = (cur + ' ' + s).trim();
  }
  if (cur) out.push(cur);
  return out;
}

export function stopSpeak() {
  token++;
  clearTimeout(safety); clearTimeout(kick);
  speaking = false;
  if (synth) { try { synth.cancel(); } catch { /* ignore */ } }
}

/**
 * Озвучити текст. Повертає false, якщо озвучення недоступне.
 * @param {string} text
 * @param {{onend?:Function, onstart?:Function, rate?:number, pitch?:number}} o
 */
export function speak(text, { onend, onstart, rate = 1, pitch = 1 } = {}) {
  if (!voiceSupported()) return false;
  if (!inited) initVoice();
  const parts = chunk(text);
  if (!parts.length) return false;
  stopSpeak();
  const my = token;
  speaking = true;
  let finished = false;
  const done = () => {
    if (finished || my !== token) return;
    finished = true; speaking = false;
    clearTimeout(safety);
    try { onend?.(); } catch (e) { console.error('[voice]', e); }
  };
  // страховка: орієнтовно ~75 мс на символ + запас
  safety = setTimeout(done, Math.max(1500, String(text).length * 75 / Math.max(rate, 0.5) + 2500));

  kick = setTimeout(() => {
    if (my !== token) return;
    parts.forEach((p, idx) => {
      const u = new SpeechSynthesisUtterance(p);
      u.lang = 'uk-UA';
      if (ukVoice) u.voice = ukVoice;
      u.rate = rate; u.pitch = pitch;
      if (idx === 0) u.onstart = () => { if (my === token) { try { onstart?.(); } catch { /* ignore */ } } };
      if (idx === parts.length - 1) u.onend = done;
      u.onerror = (e) => {
        if (e && (e.error === 'canceled' || e.error === 'interrupted')) return;
        done();
      };
      try { synth.speak(u); } catch { done(); }
    });
  }, 40);
  return true;
}
