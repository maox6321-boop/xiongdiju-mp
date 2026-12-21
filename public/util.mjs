// 客户端通用小工具：转义、骰子、扑克、音效
export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function firstChar(name) {
  const a = Array.from(String(name || '?').trim());
  return a.length ? a[0] : '?';
}

// ---------- 骰子 ----------
const PIP_POS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
export function dieHtml(v, cls = '') {
  const on = PIP_POS[v] || [];
  let cells = '';
  for (let i = 0; i < 9; i++) cells += `<i class="${on.includes(i) ? 'on' : ''}"></i>`;
  return `<div class="die ${cls}" aria-label="${v}点">${cells}</div>`;
}
export function dieUnknown(cls = '') {
  return `<div class="die unknown ${cls}">?</div>`;
}

// ---------- 猜拳 ----------
export const HAND_LABEL = { rock: '石头', scissors: '剪刀', paper: '布' };
export const HAND_EMOJI = { rock: '✊', scissors: '✌️', paper: '🖐️' };
export function handEmoji(h) { return HAND_EMOJI[h] || '❔'; }
export function handLabel(h) { return HAND_LABEL[h] || '?'; }

// ---------- 扑克 ----------
export function isRedCard(card) {
  return card && (card.s === '♥' || card.s === '♦');
}
export function cardHtml(card, extra = '') {
  const red = isRedCard(card) ? 'red' : '';
  return `<div class="pcard ${red} ${extra}">
    <div class="pc-corner tl"><b>${esc(card.r)}</b><span>${esc(card.s)}</span></div>
    <div class="pc-center">${esc(card.s)}</div>
    <div class="pc-corner br"><b>${esc(card.r)}</b><span>${esc(card.s)}</span></div>
  </div>`;
}

// ---------- 音效（WebAudio 合成，无外链） ----------
let _ac = null;
let _muted = false;
try { _muted = localStorage.getItem('xjd_mp_mute') === '1'; } catch (e) {}
function ac() {
  try {
    if (!_ac) {
      const A = window.AudioContext || window.webkitAudioContext;
      if (A) _ac = new A();
    }
    if (_ac && _ac.state === 'suspended') _ac.resume().catch(() => {});
  } catch (e) {}
  return _ac;
}
function tone(freq, delay, dur, type = 'sine', vol = 0.06, slideTo) {
  const c = ac();
  if (!c) return;
  try {
    const t0 = c.currentTime + (delay || 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(c.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.04);
  } catch (e) {}
}
export const Sfx = {
  get muted() { return _muted; },
  toggle() {
    _muted = !_muted;
    try { localStorage.setItem('xjd_mp_mute', _muted ? '1' : '0'); } catch (e) {}
    if (!_muted) this.click();
    return _muted;
  },
  unlock() { ac(); },
  click() { if (!_muted) tone(640, 0, 0.045, 'triangle', 0.045, 520); },
  pop() { if (!_muted) tone(420, 0, 0.09, 'triangle', 0.07, 920); },
  dice() {
    if (_muted) return;
    for (let i = 0; i < 5; i++) tone(180 + Math.random() * 320, i * 0.07, 0.05, 'square', 0.028);
  },
  tick() { if (!_muted) tone(880, 0, 0.04, 'square', 0.03); },
  reveal() { if (!_muted) [523, 659, 784].forEach((f, i) => tone(f, i * 0.09, 0.17, 'triangle', 0.06)); },
  win() { if (!_muted) [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.1, 0.24, 'triangle', 0.07)); },
  lose() { if (!_muted) tone(340, 0, 0.24, 'sawtooth', 0.045, 140); },
  bang() {
    if (_muted) return;
    const c = ac();
    if (!c) return;
    try {
      const len = Math.floor(c.sampleRate * 0.38);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
      const src = c.createBufferSource();
      src.buffer = buf;
      const flt = c.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = 950;
      const g = c.createGain();
      g.gain.value = 0.2;
      src.connect(flt);
      flt.connect(g);
      g.connect(c.destination);
      src.start();
      tone(75, 0, 0.32, 'sine', 0.18, 32);
    } catch (e) {}
  }
};
