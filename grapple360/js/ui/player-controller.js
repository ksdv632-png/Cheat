// Контролер програвача сторінки техніки: єдиний стан + дії (їх викликають і кнопки, і клавіатура).
// Інтерфейс (js/ui/player-*.js) лише читає ctrl.state і викликає ctrl.<дія>().
import { toast } from '../core/dom.js';
import { store } from '../core/store.js';
import { setQuery } from '../core/router.js';
import { speak, stopSpeak, voiceSupported, voiceInfo, initVoice } from '../core/voice.js';
import { launchConfetti } from './player-confetti.js';

export const SPEEDS = [0.25, 0.5, 1, 1.5];
export const VIEW_PRESETS = [
  { id: 'iso', label: '3D', key: '1', title: 'Об’ємний ракурс' },
  { id: 'low', label: 'Збоку', key: '2', title: 'Збоку, на рівні татамі' },
  { id: 'front', label: 'Спереду', key: '3', title: 'Спереду' },
  { id: 'back', label: 'Ззаду', key: '4', title: 'Ззаду' },
  { id: 'left', label: 'Зліва', key: '5', title: 'Зліва' },
  { id: 'right', label: 'Справа', key: '6', title: 'Справа' },
  { id: 'top', label: 'Зверху', key: '7', title: 'Зверху' },
];
export const POV_VIEWS = [
  { id: 'povA', label: 'Очима тебе', title: 'Вид від першої особи: очима того, хто виконує прийом (синій)' },
  { id: 'povB', label: 'Очима суперника', title: 'Вид від першої особи: очима суперника (червоний)' },
];
export const VALID_VIEWS = [...VIEW_PRESETS.map((v) => v.id), ...POV_VIEWS.map((v) => v.id)];
export const GHOST_MODES = ['next', 'prev', false];
export const TRAIL_MODES = {
  off: { label: 'Вимк.', list: [] },
  hands: { label: 'Руки', list: ['A.handL', 'A.handR'] },
  legs: { label: 'Ноги', list: ['A.ankleL', 'A.ankleR'] },
  all: { label: 'Усе', list: ['A.handL', 'A.handR', 'A.ankleL', 'A.ankleR'] },
};

const clean = (s) => String(s || '').trim().replace(/[.!?…]+$/, '');
const S = (k, d) => { const v = store.setting(k); return v === undefined || v === null ? d : v; };

export class Controller {
  /**
   * @param {{tech:object, stage:object, player:object, host:HTMLElement, fxHost?:HTMLElement}} o
   *   host — елемент, який розгортається на весь екран; fxHost — де показувати конфеті.
   */
  constructor({ tech, stage, player, host, fxHost }) {
    this.tech = tech; this.stage = stage; this.player = player; this.host = host; this.fxHost = fxHost || host;
    this.listeners = new Set(); this.timeListeners = new Set();
    this.offs = []; this.disposed = false; this.ready = false;
    this.speaking = null; this.spokenStep = -1; this._speakT = 0; this._urlT = 0;
    this.celebrated = false; this._stopFx = null; this.lastView = 'iso';
    this.n = tech.steps.length;
    this.state = {
      playing: false, active: 0, time: 0, duration: 0, scrubbing: false, heldForVoice: false,
      mode: 'auto', speed: S('speed', 1), loop: !!S('loop', false), view: 'iso', mirror: false,
      ghost: S('ghost', 'next'), xray: !!S('xray', false), labels: S('labels', true) !== false, arrows: S('arrows', true) !== false,
      highlights: S('highlights', true) !== false, follow: S('follow', true) !== false, autoRotate: !!S('autoRotate', false),
      trails: S('trails', 'off'), voice: !!S('voice', false) && voiceSupported(), fullscreen: false, hintVisible: true,
    };
    if (!TRAIL_MODES[this.state.trails]) this.state.trails = 'off';
    if (!GHOST_MODES.includes(this.state.ghost)) this.state.ghost = 'next';
    if (!SPEEDS.includes(this.state.speed)) this.state.speed = 1;
    this.mem = this._freshMem();
    this._wire();
  }

  // ---------- підписки ----------
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  onTime(fn) { this.timeListeners.add(fn); return () => this.timeListeners.delete(fn); }
  _emit() { if (!this.disposed) this.listeners.forEach((f) => { try { f(this.state); } catch (e) { console.error('[ctrl]', e); } }); }
  _emitTime() { this.timeListeners.forEach((f) => { try { f(this.state); } catch (e) { console.error('[ctrl]', e); } }); }
  get playing() { return this.state.playing || this.state.heldForVoice; }

  _wire() {
    const p = this.player, s = this.state;
    this.offs.push(
      p.on('step', (i) => this._onStep(i)),
      p.on('time', (e) => { s.time = e.t; s.duration = e.duration; this._emitTime(); this._checkVoiceHold(); }),
      p.on('play', () => { s.playing = true; this._emit(); }),
      p.on('pause', () => { s.playing = false; this._emit(); }),
      p.on('end', () => this._onEnd()),
      p.on('view', (v) => { s.view = v; if (!String(v).startsWith('pov')) this.lastView = v; this._emit(); if (this.ready) this.syncUrl(); }),
      p.on('speed', (v) => { s.speed = v; this._emit(); }),
      p.on('mode', (v) => { s.mode = v; this._emit(); }),
    );
    this.stage.onUserInteract(() => { if (s.hintVisible) { s.hintVisible = false; this._emit(); } });
    this._onFs = () => {
      const fe = document.fullscreenElement || document.webkitFullscreenElement;
      s.fullscreen = fe === this.host || this.host.classList.contains('tp-pseudo-fs');
      this.host.classList.toggle('tp-fs', s.fullscreen);
      this._emit();
    };
    document.addEventListener('fullscreenchange', this._onFs);
    document.addEventListener('webkitfullscreenchange', this._onFs);
  }

  /** Початкове завантаження: застосовує збережені налаштування й параметри URL. */
  start(query = {}) {
    const p = this.player, s = this.state;
    const mirror = query.mirror != null && query.mirror !== '' ? query.mirror === '1' || query.mirror === 'true' : !!S('mirror', false);
    let step = parseInt(query.step, 10);
    step = Number.isFinite(step) ? Math.min(Math.max(step - 1, 0), this.n - 1) : 0;
    const view = VALID_VIEWS.includes(query.view) ? query.view : null;
    p.setOption('ghost', s.ghost); p.setOption('xray', s.xray); p.setOption('labels', s.labels);
    p.setOption('arrows', s.arrows); p.setOption('highlights', s.highlights); p.setOption('follow', s.follow);
    p.setSpeed(s.speed); p.setLoop(s.loop); p.setMode('auto');
    p.load(this.tech, { mirror, step, view });
    p.setTrails(TRAIL_MODES[s.trails].list);
    this.stage.controls.autoRotate = s.autoRotate;
    s.mirror = mirror; s.active = p.active < 0 ? step : p.active; s.duration = p.duration; s.time = p.time;
    s.view = p.povMode || view || this.tech.view || 'iso';
    if (!String(s.view).startsWith('pov')) this.lastView = s.view;
    s.playing = false;
    this.spokenStep = s.active;
    this.ready = true;
    this._emit(); this._emitTime();
  }

  // ---------- крок змінився ----------
  _onStep(i) {
    const s = this.state;
    s.active = i;
    this._emit();
    if (!this.ready || this._silent) return;
    this.syncUrl();
    if (s.voice && !s.scrubbing && !this.mem.on) { stopSpeak(); this.speaking = null; this._scheduleSpeak(i); }
  }

  // ---------- керування відтворенням ----------
  togglePlay() {
    const s = this.state, p = this.player;
    if (s.heldForVoice) { s.heldForVoice = false; stopSpeak(); this.speaking = null; this._emit(); return; }
    if (p.playing) { p.pause(); return; }
    p.play();
    if (s.voice && !this.mem.on && this.spokenStep !== s.active) this._scheduleSpeak(s.active);
  }
  _interrupt() { const s = this.state; s.heldForVoice = false; if (this.speaking != null) { stopSpeak(); this.speaking = null; } clearTimeout(this._speakT); }
  next() { this._interrupt(); this.player.next(); }
  prev() { this._interrupt(); this.player.prev(); }
  restart() { this._interrupt(); this.player.pause(); this.player.goToStep(0, { instant: true }); }
  goToStep(i) {
    i = Math.min(Math.max(i, 0), this.n - 1);
    this._interrupt();
    const dist = Math.abs(i - this.state.active);
    this.player.goToStep(i, { instant: dist > 1 });
    if (this.state.voice && !this.mem.on && dist > 1) this._scheduleSpeak(i);
  }
  scrubStart() { const s = this.state; s.scrubbing = true; this._interrupt(); this._wasPlaying = this.player.playing; if (this.player.playing) this.player.pause(); }
  scrubTo(t) { this.player.setTime(t); }
  scrubEnd() {
    const s = this.state; s.scrubbing = false;
    if (this._wasPlaying) { this._wasPlaying = false; this.player.play(); this.spokenStep = s.active; }
    this._emit();
  }

  setSpeed(v) { this.player.setSpeed(v); store.setSetting('speed', v); }
  cycleSpeed(dir = 1) {
    const i = SPEEDS.indexOf(this.state.speed);
    const v = SPEEDS[Math.min(Math.max(i + dir, 0), SPEEDS.length - 1)];
    if (v !== this.state.speed) { this.setSpeed(v); toast(`Швидкість ×${v}`, { icon: 'gauge', ms: 1200 }); }
  }
  toggleLoop() { const v = !this.state.loop; this.state.loop = v; this.player.setLoop(v); store.setSetting('loop', v); this._emit(); toast(v ? 'Повтор увімкнено' : 'Повтор вимкнено', { icon: 'repeat', ms: 1200 }); }
  setMode(m) { this.player.setMode(m); if (m === 'step' && this.player.playing) { /* дограє до наступного кроку й зупиниться */ } }

  // ---------- камера ----------
  setView(name) {
    if (this.state.autoRotate && !name.startsWith('pov')) this.setAutoRotate(false, { quiet: true });
    this.player.setView(name);
  }
  togglePov(id) { this.state.view === id ? this.setView(this.lastView || 'iso') : this.setView(id); }
  cyclePov() { const v = this.state.view; this.setView(v === 'povA' ? 'povB' : v === 'povB' ? (this.lastView || 'iso') : 'povA'); }
  setAutoRotate(on, { quiet = false } = {}) {
    this.state.autoRotate = on; this.stage.controls.autoRotate = on; store.setSetting('autoRotate', on);
    if (on && this.state.view.startsWith('pov')) this.setView(this.lastView || 'iso');
    this._emit();
    if (!quiet) toast(on ? 'Авто-обертання увімкнено' : 'Авто-обертання вимкнено', { icon: 'orbit', ms: 1200 });
  }
  toggleAutoRotate() { this.setAutoRotate(!this.state.autoRotate); }
  toggleFollow() { this._opt('follow', !this.state.follow); }

  // ---------- перемикачі ----------
  _opt(key, v) { this.state[key] = v; this.player.setOption(key, v); store.setSetting(key, v); this._emit(); }
  toggleXray() { this._opt('xray', !this.state.xray); }
  toggleLabels() { this._opt('labels', !this.state.labels); }
  toggleArrows() { this._opt('arrows', !this.state.arrows); }
  toggleHighlights() { this._opt('highlights', !this.state.highlights); }
  setGhost(v) { this._opt('ghost', v); }
  cycleGhost() {
    const i = GHOST_MODES.indexOf(this.state.ghost);
    const v = GHOST_MODES[(i + 1) % GHOST_MODES.length];
    this.setGhost(v);
    toast(v === 'next' ? 'Привид: наступний крок' : v === 'prev' ? 'Привид: попередній крок' : 'Привид вимкнено', { icon: 'ghost', ms: 1300 });
  }
  setMirror(on) {
    if (on === this.state.mirror) return;
    const p = this.player, was = p.playing, view = this.state.view;
    this._interrupt();
    this._silent = true;
    try { p.setMirror(on); p.setView(view, { animate: false }); } finally { this._silent = false; }
    this.state.mirror = on; this.state.playing = false;
    if (was) p.play();
    store.setSetting('mirror', on);
    this._emit(); this.syncUrl();
    toast(on ? 'Дзеркало: техніка показана для лівші' : 'Дзеркало вимкнено', { icon: 'mirror', ms: 1500 });
  }
  toggleMirror() { this.setMirror(!this.state.mirror); }
  setTrails(mode) {
    if (!TRAIL_MODES[mode]) mode = 'off';
    this.state.trails = mode; this.player.setTrails(TRAIL_MODES[mode].list); store.setSetting('trails', mode); this._emit();
  }
  toggleTrails() { this.setTrails(this.state.trails === 'off' ? 'hands' : 'off'); }

  // ---------- повний екран ----------
  async toggleFullscreen() {
    const el = this.host, d = document;
    const cur = d.fullscreenElement || d.webkitFullscreenElement;
    try {
      if (el.classList.contains('tp-pseudo-fs')) { this._pseudoFs(false); return; }
      if (cur) { await (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) await req.call(el); else this._pseudoFs(true);
    } catch { this._pseudoFs(!el.classList.contains('tp-pseudo-fs')); }
  }
  _pseudoFs(on) { this.host.classList.toggle('tp-pseudo-fs', on); document.documentElement.classList.toggle('tp-lock', on); this._onFs(); }
  exitFullscreen() {
    if (this.host.classList.contains('tp-pseudo-fs')) { this._pseudoFs(false); return true; }
    if (document.fullscreenElement) { document.exitFullscreen?.(); return true; }
    return false;
  }

  // ---------- знімок кадру ----------
  snapshot() {
    const { stage, tech } = this;
    try {
      stage.render();                       // той самий кадр: буфер ще не очищено
      const src = stage.canvas, w = src.width, h = src.height;
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d');
      const bg = g.createRadialGradient(w / 2, 0, 0, w / 2, 0, Math.max(w, h) * 0.95);
      bg.addColorStop(0, '#1a2a47'); bg.addColorStop(1, '#0b1220');
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.drawImage(src, 0, 0);
      const fs = Math.max(13, Math.round(h * 0.034));
      g.font = `700 ${fs}px system-ui, "Segoe UI", Roboto, sans-serif`;
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, h - fs * 2.3, w, fs * 2.3);
      g.fillStyle = '#e9eefa'; g.textBaseline = 'middle';
      g.fillText(`${tech.name.uk} · крок ${this.state.active + 1}/${this.n}`, fs * 0.8, h - fs * 1.15);
      g.textAlign = 'right'; g.fillStyle = '#ff7a3d';
      g.fillText('Grapple360', w - fs * 0.8, h - fs * 1.15);
      const url = c.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url; a.download = `grapple360-${tech.id}-krok-${this.state.active + 1}.png`;
      document.body.append(a); a.click(); a.remove();
      toast('Знімок кадру збережено (PNG)', { icon: 'camera', tone: 'good' });
    } catch (e) {
      console.error('[snapshot]', e);
      toast('Не вдалося зробити знімок', { icon: 'info', tone: 'bad' });
    }
  }

  // ---------- поділитися ----------
  shareUrl() {
    const s = this.state;
    const q = new URLSearchParams({ step: String(s.active + 1), view: s.view });
    if (s.mirror) q.set('mirror', '1');
    return `${location.href.split('#')[0]}#/technique/${encodeURIComponent(this.tech.id)}?${q}`;
  }
  async share() {
    const url = this.shareUrl();
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = url; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
        document.body.append(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
      } catch { ok = false; }
    }
    toast(ok ? 'Посилання скопійовано — відкриє цей крок і ракурс' : 'Не вдалося скопіювати: ' + url, { icon: ok ? 'copy' : 'info', tone: ok ? 'good' : 'bad', ms: ok ? 2600 : 6000 });
    return ok;
  }
  syncUrl() {
    clearTimeout(this._urlT);
    this._urlT = setTimeout(() => {
      if (this.disposed) return;
      const base = '#/technique/' + this.tech.id;
      if (!location.hash.startsWith(base) && !location.hash.startsWith('#/technique/' + encodeURIComponent(this.tech.id))) return;
      const s = this.state;
      setQuery({ step: s.active + 1, view: s.view, mirror: s.mirror ? '1' : '' });
    }, 500);
  }

  // ---------- озвучення ----------
  setVoice(on) {
    const s = this.state;
    if (on && !voiceSupported()) { toast('Цей браузер не підтримує голосове озвучення', { icon: 'volumeOff', tone: 'bad' }); return; }
    s.voice = on; store.setSetting('voice', on);
    if (on) {
      initVoice();
      if (!voiceInfo().hasUk) toast('Українського голосу в системі не знайдено — буде голос за замовчуванням', { icon: 'info', ms: 4200 });
      else toast('Озвучення кроків увімкнено', { icon: 'volume', ms: 1400 });
      if (!this.mem.on) this._scheduleSpeak(s.active, 0);
    } else {
      const held = s.heldForVoice;
      this._interrupt();
      if (held) this.player.play();
      toast('Озвучення вимкнено', { icon: 'volumeOff', ms: 1200 });
    }
    this._emit();
  }
  toggleVoice() { this.setVoice(!this.state.voice); }

  stepText(i) {
    const st = this.tech.steps[i];
    return `Крок ${i + 1}. ${clean(st.title)}. ${clean(st.text)}.${st.key ? ` Головне: ${clean(st.key)}.` : ''}`;
  }
  _scheduleSpeak(i, delay = 280) {
    clearTimeout(this._speakT);
    this.speaking = i;
    this._speakT = setTimeout(() => this.speakStep(i), delay);
  }
  /** Озвучити крок (force — навіть коли озвучення вимкнене: кнопка «прослухати»). */
  speakStep(i, { force = false } = {}) {
    if (this.disposed || (!this.state.voice && !force)) return;
    this.spokenStep = i;
    this.speaking = force && !this.state.voice ? null : i;
    const ok = speak(this.stepText(i), { onend: () => this._onSpeakEnd(i) });
    if (!ok) { this.speaking = null; if (force) toast('Цей браузер не підтримує голосове озвучення', { icon: 'volumeOff', tone: 'bad' }); this._release(); }
  }
  _onSpeakEnd() { this.speaking = null; this._release(); this._emit(); }
  _release() { const s = this.state; if (s.heldForVoice) { s.heldForVoice = false; if (!this.disposed) this.player.play(); } }
  /** Під час автовідтворення чекаємо, поки диктор договорить крок. */
  _checkVoiceHold() {
    const s = this.state, p = this.player;
    if (!s.voice || this.speaking == null || !s.playing || s.heldForVoice || s.scrubbing || p.mode !== 'auto') return;
    if (this.speaking !== s.active) return;
    const seg = p.timeline[s.active];
    if (seg && p.time >= seg.arrive + 0.05) { s.heldForVoice = true; p.pause(); }
  }

  // ---------- кінець перегляду ----------
  _onEnd() {
    if (this.celebrated || this.disposed) return;
    this.celebrated = true;
    const id = this.tech.id;
    const pr = store.getProgress(id);
    let bonus = false;
    if (!pr.finished) {
      store.update('progress', (all) => ({ ...all, [id]: { ...store.getProgress(id), finished: Date.now() } }));
      store.addXP(5, 'Перегляд техніки до кінця');
      bonus = true;
    }
    this._stopFx?.();
    this._stopFx = launchConfetti(this.fxHost);
    toast(bonus ? 'Техніку переглянуто до кінця · +5 XP' : 'Техніку переглянуто до кінця', { icon: 'sparkles', tone: 'gold' });
  }

  // ---------- тренування пам'яті ----------
  _freshMem() { return { on: false, revealed: new Set(), results: [], finished: false, prevMode: 'auto', score: 0 }; }
  setMemory(on) {
    const p = this.player;
    if (on === this.mem.on) return;
    if (on) {
      this._interrupt();
      const prevMode = p.mode;
      this.mem = { ...this._freshMem(), on: true, prevMode };
      p.pause(); p.setMode('step');
      p.goToStep(0, { instant: true });
      toast('Тренування пам’яті: дивись на позу й згадуй, що робити', { icon: 'brain', ms: 3000 });
    } else {
      p.setMode(this.mem.prevMode || 'auto');
      this.mem = this._freshMem();
    }
    this._emit();
  }
  toggleMemory() { this.setMemory(!this.mem.on); }
  memReveal() { this.mem.revealed.add(this.state.active); this._emit(); }
  memAnswer(ok) {
    const m = this.mem, i = this.state.active;
    m.revealed.add(i); m.results[i] = !!ok;
    if (i < this.n - 1) this.player.next(); else this._finishMemory();
    this._emit();
  }
  _finishMemory() {
    const m = this.mem;
    m.finished = true;
    m.score = m.results.filter(Boolean).length;
    if (m.score / this.n >= 0.8) {
      const id = this.tech.id, day = new Date().toISOString().slice(0, 10), pr = store.getProgress(id);
      if (pr.memDay !== day) {
        store.update('progress', (all) => ({ ...all, [id]: { ...store.getProgress(id), memDay: day } }));
        store.addXP(10, 'Тренування пам’яті');
        toast('Відмінна пам’ять! +10 XP', { icon: 'sparkles', tone: 'gold' });
      }
      this._stopFx?.();
      this._stopFx = launchConfetti(this.fxHost);
    }
  }
  memRestart() { const prev = this.mem.prevMode; this.mem = { ...this._freshMem(), on: true, prevMode: prev }; this.player.pause(); this.player.goToStep(0, { instant: true }); this._emit(); }

  // ---------- знищення ----------
  dispose() {
    this.disposed = true;
    clearTimeout(this._speakT); clearTimeout(this._urlT);
    stopSpeak();
    this.offs.forEach((f) => f?.()); this.offs = [];
    document.removeEventListener('fullscreenchange', this._onFs);
    document.removeEventListener('webkitfullscreenchange', this._onFs);
    this._stopFx?.();
    if (this.host.classList.contains('tp-pseudo-fs')) this._pseudoFs(false);
    if (document.fullscreenElement === this.host) { try { document.exitFullscreen(); } catch { /* ignore */ } }
    this.listeners.clear(); this.timeListeners.clear();
  }
}
