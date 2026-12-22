// 兄弟局 · 酒桌游戏联机版 —— 客户端主逻辑（ES Module，无构建步骤）
import { GAMES, GAME_MAP, CATEGORIES, SAFE_NOTE, NICK_POOL } from './shared.mjs';
import { esc, firstChar, Sfx } from './util.mjs';
import { renderGame, gameOnState, gameUi, renderGameSheet } from './games-ui.mjs';

const $ = (s, r = document) => r.querySelector(s);
const SESSION_KEY = 'xjd_mp_session';
const NAME_KEY = 'xjd_mp_name';

const S = {
  ws: null,
  connected: false,
  you: null,
  net: null,
  room: null,
  g: null,
  screen: 'landing',
  ui: {},
  cat: 'all',
  sheet: null,
  name: '',
  joinCode: '',
  invite: false,
  landBusy: false,
  landErr: '',
  landingRendered: false,
  installEvt: null,
  installed: false,
  reconnectTries: 0,
  reconnectTimer: null,
  _curGameId: '',
  _lastPhase: '',
  _lastScreen: '',
  _lastGameId: null
};

// ---------- 小工具 ----------
function randNick(except) {
  for (let i = 0; i < 30; i++) {
    const n = NICK_POOL[Math.floor(Math.random() * NICK_POOL.length)];
    if (n !== except) return n;
  }
  return '兄弟' + (1 + Math.floor(Math.random() * 99));
}
function cleanName(raw) {
  const s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
  return Array.from(s).slice(0, 10).join('');
}
function readSession() {
  try { const v = sessionStorage.getItem(SESSION_KEY); return v ? JSON.parse(v) : null; } catch (e) { return null; }
}
function saveSession(o) { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(o)); } catch (e) {} }
function clearSession() { try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {} }
function saveName(n) { try { localStorage.setItem(NAME_KEY, n); } catch (e) {} }

let toastTimer = null;
function toast(msg, kind) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'toast show' + (kind === 'err' ? ' err' : '');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, kind === 'err' ? 3200 : 2200);
}
function showNetbar(text) {
  const el = $('#netbar'); if (!el) return;
  const t = $('#netbarTxt'); if (t) t.textContent = text || '连接断开，正在重连…';
  el.classList.remove('hidden');
}
function hideNetbar() { const el = $('#netbar'); if (el) el.classList.add('hidden'); }

function nextP(room, id, step = 1) {
  const a = room.players;
  const i = a.findIndex((p) => p.id === id);
  if (i < 0) return a[0] || null;
  return a[((i + step) % a.length + a.length) % a.length];
}
function shareUrl() {
  if (!S.room) return '';
  const code = S.room.code;
  const pub = S.net && S.net.publicUrl;
  if (pub) return pub + '/?room=' + code;
  const host = location.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  if (isLocal && S.net && S.net.lan && S.net.lan.length) return S.net.lan[0].replace(/\/+$/, '') + '/?room=' + code;
  return location.origin + location.pathname + '?room=' + code;
}
async function copyText(text, okMsg) {
  let ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); ok = true; }
  } catch (e) { ok = false; }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      ok = document.execCommand('copy');
      ta.remove();
    } catch (e) { ok = false; }
  }
  if (ok) toast(okMsg || '已复制');
  else toast('复制失败，请手动长按复制：' + text, 'err');
  return ok;
}
function burstConfetti() {
  const fx = $('#fx'); if (!fx) return;
  const colors = ['#e0a938', '#f06135', '#3fa58f', '#5b8fd9', '#ffd16a', '#f6ead4'];
  for (let i = 0; i < 46; i++) {
    const s = document.createElement('span');
    s.className = 'confetti';
    s.style.left = (Math.random() * 100) + 'vw';
    s.style.background = colors[i % colors.length];
    s.style.setProperty('--dur', (1.7 + Math.random() * 1.4).toFixed(2) + 's');
    s.style.setProperty('--dx', (Math.random() * 180 - 90).toFixed(0) + 'px');
    s.style.setProperty('--rot', (Math.random() * 720 - 360).toFixed(0) + 'deg');
    s.style.animationDelay = (Math.random() * 0.35).toFixed(2) + 's';
    fx.appendChild(s);
    setTimeout(() => { try { s.remove(); } catch (e) {} }, 3400);
  }
}

// ---------- 上下文（传给 games-ui） ----------
function makeCtx() {
  const room = S.room || { players: [], code: '' };
  const P = (id) => room.players.find((p) => p.id === id) || null;
  return {
    S, U: S.ui, room, g: S.g, you: S.you || { id: '', isHost: false },
    isHost: !!(S.you && S.you.isHost),
    sheet: S.sheet,
    P,
    nm: (id) => { const p = P(id); return p ? p.name : '?'; },
    av: (id, cls = '') => { const p = P(id); if (!p) return ''; return `<span class="pav ${cls}" style="background:${p.color}">${esc(firstChar(p.name))}</span>`; },
    chip: (id, cls = '') => { const p = P(id); if (!p) return ''; return `<span class="tchip ${cls}" style="--pc:${p.color}"><span class="pav xs" style="background:${p.color}">${esc(firstChar(p.name))}</span><span class="tc-name">${esc(p.name)}</span></span>`; },
    sendAct: (a, payload) => sendAct(a, payload),
    toast, openSheet, closeSheet,
    rerender: () => render(),
    renderSheet: () => renderSheet(),
    confetti: burstConfetti
  };
}
function send(obj) {
  if (!S.ws || S.ws.readyState !== 1) { toast('连接已断开，正在重连…', 'err'); return false; }
  try { S.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
}
function sendAct(a, payload) {
  const msg = Object.assign({ t: 'act', a }, payload || {});
  const sh = S.sheet;
  if (sh && (sh.type === 'ucVote' || sh.type === 'askOpen')) closeSheet();
  Sfx.click();
  return send(msg);
}

// ---------- 连接：WebSocket 优先，握手失败自动降级为 HTTP 长轮询 ----------
// （有些公网隧道/代理不转发 WebSocket Upgrade，只放行普通 HTTP；两种通道协议完全一致）
const POLL_FLAG_KEY = 'xjd_mp_poll';
const POLL_SID_KEY = 'xjd_mp_sid';
function wireSocket(ws) {
  ws.onopen = () => {
    if (S.ws !== ws) return;
    S.connected = true;
    S.reconnectTries = 0;
    hideNetbar();
    const sess = readSession();
    if (sess && sess.code && sess.token) {
      ws.send(JSON.stringify({ t: 'resume', code: sess.code, token: sess.token }));
    } else if (S.screen === 'landing') {
      updateConnUI();
    }
  };
  ws.onmessage = (ev) => {
    if (S.ws !== ws) return;
    let m;
    try { m = JSON.parse(ev.data); } catch (e) { return; }
    onMessage(m);
  };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    S.connected = false;
    if (S.screen === 'landing' && !readSession()) updateConnUI();
    scheduleReconnect();
  };
  ws.onerror = () => {};
}
function pollModeOn() {
  if (S.preferPoll) return true;
  try { return sessionStorage.getItem(POLL_FLAG_KEY) === '1'; } catch (e) { return false; }
}
function setPollMode(on) {
  S.preferPoll = !!on;
  try { if (on) sessionStorage.setItem(POLL_FLAG_KEY, '1'); else sessionStorage.removeItem(POLL_FLAG_KEY); } catch (e) {}
}
function connect() {
  if (pollModeOn()) { connectPoll(); return; }
  let ws;
  try { ws = new WebSocket((location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/ws'); }
  catch (e) { setPollMode(true); connectPoll(); return; }
  S.ws = ws;
  wireSocket(ws);
  let settled = false;
  const fallback = () => {
    if (settled || S.ws !== ws) return;
    settled = true;
    try { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; ws.close(); } catch (e) {}
    S.ws = null;
    setPollMode(true);
    connectPoll();
  };
  ws.onopen = () => {
    if (settled) return;
    settled = true;
    setPollMode(false);
    S.connected = true;
    S.reconnectTries = 0;
    hideNetbar();
    const sess = readSession();
    if (sess && sess.code && sess.token) {
      ws.send(JSON.stringify({ t: 'resume', code: sess.code, token: sess.token }));
    } else if (S.screen === 'landing') {
      updateConnUI();
    }
  };
  ws.onerror = () => { if (!settled) fallback(); };
  ws.onclose = () => {
    if (!settled) { fallback(); return; }
    if (S.ws !== ws) return;
    S.connected = false;
    if (S.screen === 'landing' && !readSession()) updateConnUI();
    scheduleReconnect();
  };
  // 有些代理会把握手请求挂住不返回：3.5 秒还没连上就改走长轮询
  setTimeout(() => { if (!settled) fallback(); }, 3500);
}
function pollSid() {
  let sid = '';
  try { sid = sessionStorage.getItem(POLL_SID_KEY) || ''; } catch (e) {}
  if (!/^[a-z0-9]{16,40}$/.test(sid)) {
    const a = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
    else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    sid = Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
    try { sessionStorage.setItem(POLL_SID_KEY, sid); } catch (e) {}
  }
  return sid;
}
function connectPoll() {
  const sid = pollSid();
  let closed = false, opened = false, fails = 0;
  const sock = {
    _poll: true, readyState: 0, sid,
    send(str) {
      if (closed) return;
      let msg;
      try { msg = JSON.parse(str); } catch (e) { return; }
      fetch('/api/send', {
        method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sid, msg })
      }).catch(() => {});
    },
    close() {
      if (closed) return;
      closed = true;
      sock.readyState = 3;
      setTimeout(() => { try { sock.onclose && sock.onclose(); } catch (e) {} }, 0);
    }
  };
  S.ws = sock;
  wireSocket(sock);
  const emit = (m) => { if (closed || S.ws !== sock) return; try { sock.onmessage({ data: JSON.stringify(m) }); } catch (e) {} };
  const open = () => { if (opened || closed || S.ws !== sock) return; opened = true; sock.readyState = 1; try { sock.onopen(); } catch (e) {} };
  const drop = () => {
    if (closed || S.ws !== sock) return;
    sock.readyState = 3;
    try { sock.onclose(); } catch (e) {}
  };
  (async () => {
    // 第一条短轮询确认 HTTP 通道可用，并让服务器创建会话
    try {
      const r = await fetch('/api/poll?sid=' + sid + '&wait=0', { cache: 'no-store' });
      if (!r.ok) throw new Error('http ' + r.status);
      const j = await r.json();
      open();
      for (const m of (j.events || [])) emit(m);
    } catch (e) { drop(); return; }
    while (!closed && S.ws === sock) {
      try {
        const r = await fetch('/api/poll?sid=' + sid + '&wait=20000', { cache: 'no-store' });
        if (!r.ok) throw new Error('http ' + r.status);
        const j = await r.json();
        fails = 0;
        for (const m of (j.events || [])) emit(m);
      } catch (e) {
        if (closed || S.ws !== sock) break;
        fails++;
        if (fails >= 3) { drop(); break; }
        await new Promise((res) => setTimeout(res, 700));
      }
    }
  })();
}
function scheduleReconnect() {
  if (S.reconnectTimer) return;
  if (readSession() || S.screen !== 'landing') showNetbar('连接断开，正在重连…');
  else showNetbar('连接服务器中…');
  const delay = Math.min(6000, 700 * Math.pow(2, Math.min(S.reconnectTries, 3)));
  S.reconnectTries++;
  S.reconnectTimer = setTimeout(() => { S.reconnectTimer = null; connect(); }, delay);
}

function onMessage(m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === '_replaced') { try { if (S.ws && S.ws.close) S.ws.close(); } catch (e) {} return; }
  if (m.t === 'state') { applyState(m); return; }
  if (m.t === 'toast') { toast(m.msg); return; }
  if (m.t === 'error') {
    S.landBusy = false;
    if (S.screen === 'landing') { S.landErr = m.msg; updateConnUI(); }
    toast(m.msg, 'err');
    Sfx.lose();
    return;
  }
  if (m.t === 'left') { handleLeft(m.reason || ''); return; }
}

function applyState(m) {
  const prevScreen = S.screen, prevGameId = S._curGameId;
  S.you = m.you;
  S.net = m.net;
  S.room = m.room;
  S.g = m.g;
  S.landBusy = false;
  S.landErr = '';
  saveSession({ code: m.room.code, token: m.you.token, name: m.you.name });
  const newScreen = m.room.phase === 'game' && S.g ? 'game' : 'lobby';
  const newGameId = (m.room.gameId && newScreen === 'game') ? m.room.gameId : '';
  if (newGameId !== S._curGameId || S._lastPhase !== m.room.phase) {
    S.ui = {};
    S.sheet = null;
    hideSheetNow();
    const fx = $('#fx'); if (fx) fx.innerHTML = '';
    if (toastTimer) clearTimeout(toastTimer);
    const tst = $('#toast'); if (tst) tst.className = 'toast';
  }
  S._curGameId = newGameId;
  S._lastPhase = m.room.phase;
  S.screen = newScreen;
  S.invite = false;
  if (newScreen === 'game' && S.g) {
    try { gameOnState(makeCtx()); } catch (e) { console.error(e); }
  }
  render({ top: prevScreen !== newScreen || prevGameId !== newGameId });
  hideNetbar();
}

function handleLeft(reason) {
  clearSession();
  S.you = null; S.room = null; S.g = null; S.sheet = null; S.ui = {};
  S.screen = 'landing'; S._curGameId = ''; S._lastPhase = ''; S._lastScreen = '';
  S.landBusy = false; S.landErr = ''; S.joinCode = ''; S.invite = false;
  S.name = S.name || randNick();
  hideSheetNow();
  const fx = $('#fx'); if (fx) fx.innerHTML = '';
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  renderLanding();
  if (reason) toast(reason, 'err');
}

// ---------- 添加到主屏幕（PWA） ----------
function isStandaloneMode() {
  try {
    if (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: minimal-ui)').matches)) return true;
  } catch (e) {}
  return navigator.standalone === true;
}
function isWeChat() { return /MicroMessenger/i.test(navigator.userAgent || ''); }
// 安卓直装版（WebView 壳）会注入 window.XjdApp；普通浏览器/添加到桌面的 PWA 里没有
function isAppShell() {
  try { return !!(window.XjdApp && typeof window.XjdApp.changeServer === 'function'); } catch (e) { return false; }
}
function isIOS() { return /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function isAndroid() { return /Android/i.test(navigator.userAgent || ''); }
function isMobileUA() { return isIOS() || isAndroid() || /Mobile/i.test(navigator.userAgent || ''); }
function updateInstallUI() {
  const btn = $('#btnInstall');
  const lnk = $('#lnkApk');
  const app = isAppShell();
  if (lnk) lnk.hidden = app;
  if (!btn) return;
  if (app) {
    btn.hidden = false;
    btn.textContent = '🔧 当前服务器：' + location.host + ' · 点此更换';
    return;
  }
  S.installed = isStandaloneMode();
  const show = !S.installed && (!!S.installEvt || isWeChat() || isMobileUA());
  btn.hidden = !show;
  btn.textContent = isWeChat() ? '📲 怎么添加到手机桌面？' : '📲 添加到手机桌面，像 App 一样打开';
}
function installSheetHtml() {
  if (isWeChat()) {
    return `<div class="inst-lead">微信里不能直接添加，先在浏览器里打开：</div>
      <ol class="inst-steps"><li>点右上角 <b>「···」</b></li><li>选 <b>「在浏览器中打开」</b>（或“在系统浏览器打开”）</li><li>浏览器打开后，再点页面上的 <b>「📲 添加到手机桌面」</b>，或在浏览器菜单里选「添加到主屏幕 / 安装应用」</li></ol>
      <div class="mini-note">添加到桌面后，会像 App 一样有图标、全屏打开，没有地址栏。</div>`;
  }
  if (isIOS()) {
    return `<div class="inst-lead">用 <b>Safari</b> 打开本页，三步加到主屏幕：</div>
      <ol class="inst-steps"><li>点屏幕底部中间的 <b>「分享」</b> 按钮（方框里向上的箭头）</li><li>在弹出的菜单里往下滑，点 <b>「添加到主屏幕」</b></li><li>点右上角 <b>「添加」</b>，桌面上就多了一个「兄弟局」图标</li></ol>
      <div class="mini-note">如果是在微信里打开的，先点右上角「···」→「在浏览器中打开」，再用 Safari 打开。</div>`;
  }
  if (isAndroid()) {
    return `<div class="inst-lead">在浏览器菜单里添加到桌面：</div>
      <ol class="inst-steps"><li>点浏览器右上角或底部的 <b>「菜单」</b> 按钮（⋮ 或 ≡）</li><li>选 <b>「添加到主屏幕」</b> 或 <b>「安装应用」</b></li><li>确认后，桌面上就多了一个「兄弟局」图标</li></ol>
      <div class="mini-note">Chrome、Edge 和大多数手机自带浏览器都支持；菜单里没有的话，换 Chrome 打开再试。想直接装安装包的话，关掉弹层后点页面上的「安卓手机：直接下载安装包（APK）」。</div>`;
  }
  return `<div class="inst-lead">在电脑浏览器里安装：</div>
    <ol class="inst-steps"><li>看地址栏右侧有没有 <b>安装图标</b>（显示器加向下箭头），点它 →「安装」</li><li>或者点浏览器右上角菜单 →「安装 兄弟局 / 创建快捷方式」</li></ol>
    <div class="mini-note">安装后可以像桌面软件一样单独窗口打开。</div>`;
}
async function doInstallPrompt() {
  const ev = S.installEvt;
  if (!ev) return;
  S.installEvt = null;
  try {
    ev.prompt();
    const choice = await ev.userChoice;
    if (choice && choice.outcome === 'accepted') toast('已添加到主屏幕 🎉');
  } catch (e) {}
  updateInstallUI();
}
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (isAppShell()) return; // App 壳里不需要离线缓存（资源本来就走网络）
  const doReg = () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
      try { if (reg && reg.update) reg.update(); } catch (e) {}
    }).catch(() => {});
  };
  // 稍等 2.5 秒再注册/预缓存：避免首次打开时和“建房/加入”争抢隧道带宽（公网长轮询下首次操作更快）
  const later = () => setTimeout(doReg, 2500);
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
}

// ---------- 落地页 ----------
function updateConnUI() {
  const b1 = $('#btnCreate'), b2 = $('#btnJoin');
  if (b1) {
    const ok = S.connected && !S.landBusy;
    b1.disabled = !ok; b2.disabled = !ok;
    b1.textContent = !S.connected ? '连接服务器中…' : (S.landBusy ? '请稍候…' : '🍻 创建房间（当房主）');
    b1.classList.toggle('loading', !S.connected || S.landBusy);
  }
  const err = $('#landErr');
  if (err) err.textContent = S.landErr || '';
}
function renderLanding() {
  S.landingRendered = true;
  S._lastScreen = 'landing';
  S._lastGameId = null;
  const invite = S.invite && S.joinCode.length === 4;
  const root = $('#root');
  root.innerHTML = `<div class="landing">
    <header class="brand-hero">
      <div class="seal">酒</div>
      <h1>兄弟局</h1>
      <div class="brand-sub">酒桌游戏 · 联机版</div>
      <p class="brand-line">每人一部手机 · 同一个房间号 · 2–8 人开整</p>
    </header>
    <div class="card land-card">
      <label class="field-label" for="nameInput">你的称呼</label>
      <div class="name-row">
        <input id="nameInput" class="input" maxlength="10" placeholder="输入昵称（最多 10 个字）" value="${esc(S.name)}" autocomplete="off" enterkeyhint="done">
        <button class="btn ghost sm" type="button" data-ui="randName">换一个</button>
      </div>
      <button id="btnCreate" class="btn primary big wide" type="button" data-ui="create">🍻 创建房间（当房主）</button>
      <div class="or"><span>或者加入兄弟的房间</span></div>
      <div class="join-row">
        <input id="codeInput" class="input code-input" maxlength="4" placeholder="4 位房间号" value="${esc(S.joinCode)}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go">
        <button id="btnJoin" class="btn gold" type="button" data-ui="join">加入房间</button>
      </div>
      ${invite ? `<div class="invite-tip">📨 你被邀请加入房间 <b>${esc(S.joinCode)}</b>：填好昵称，点「加入房间」</div>` : ''}
      <div class="land-err" id="landErr">${esc(S.landErr)}</div>
      <button id="btnInstall" class="install-btn" type="button" data-ui="installApp" hidden>📲 添加到手机桌面，像 App 一样打开</button>
      <a id="lnkApk" class="apk-link" href="/app.apk" download="xiongdiju-1.0.0.apk">🤖 安卓手机：直接下载安装包（APK）</a>
    </div>
    <div class="how-card">
      <div class="how-title">怎么玩</div>
      <ol>
        <li>一个人点「创建房间」，把房间号或邀请链接发给兄弟们。</li>
        <li>大家用手机打开同一个网址，输入房间号加入；同一 Wi-Fi 直接能连，公网部署后异地也能玩。</li>
        <li>房主选游戏、点开始；之后各人在自己手机上操作——该看词看词、该出拳出拳，罚酒榜实时同步。</li>
      </ol>
    </div>
    <div class="safe-note">🔞 ${esc(SAFE_NOTE)}</div>
    <div class="ver-line">${GAMES.length} 款游戏 · 2–8 人 · 手机网页联机版 v1.0 · 支持添加到手机桌面</div>
  </div>`;
  window.scrollTo(0, 0);
  updateConnUI();
  updateInstallUI();
}
function doCreate() {
  if (S.landBusy) return;
  if (!S.connected) { toast('还在连接服务器，稍等一下', 'err'); return; }
  S.name = cleanName(S.name) || randNick();
  saveName(S.name);
  const inp = $('#nameInput'); if (inp) inp.value = S.name;
  S.landBusy = true; S.landErr = '';
  updateConnUI();
  if (!send({ t: 'create', name: S.name })) { S.landBusy = false; updateConnUI(); return; }
  setTimeout(() => {
    if (S.landBusy && S.screen === 'landing') { S.landBusy = false; S.landErr = '服务器没响应，请再试一次'; updateConnUI(); }
  }, 6000);
}
function doJoin() {
  if (S.landBusy) return;
  if (!S.connected) { toast('还在连接服务器，稍等一下', 'err'); return; }
  const code = String(S.joinCode || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(code)) { S.landErr = '房间号是 4 位字母/数字，看一下房主发的号'; updateConnUI(); return; }
  S.joinCode = code;
  S.name = cleanName(S.name) || randNick();
  saveName(S.name);
  const inp = $('#nameInput'); if (inp) inp.value = S.name;
  S.landBusy = true; S.landErr = '';
  updateConnUI();
  if (!send({ t: 'join', code, name: S.name })) { S.landBusy = false; updateConnUI(); return; }
  setTimeout(() => {
    if (S.landBusy && S.screen === 'landing') { S.landBusy = false; S.landErr = '服务器没响应，请再试一次'; updateConnUI(); }
  }, 6000);
}

// ---------- 大厅 ----------
function joinHintHtml() {
  const code = S.room.code;
  const pub = S.net && S.net.publicUrl;
  const host = location.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  if (pub) return `把房间号 <b>${esc(code)}</b> 发到群里，兄弟们点开邀请链接或打开 <b>${esc(pub)}</b> 输入房间号就能加入。`;
  if (isLocal) {
    const lan = ((S.net && S.net.lan) || [])[0];
    if (lan) return `同一 Wi-Fi 下，让兄弟们打开 <b>${esc(lan)}</b> 输入房间号 <b>${esc(code)}</b>。<br>想让异地兄弟也能玩：需要先把服务部署到公网（见使用说明）。`;
    return `让兄弟们打开同一个网址，输入房间号 <b>${esc(code)}</b>。`;
  }
  return `让兄弟们打开 <b>${esc(location.origin)}</b> 输入房间号 <b>${esc(code)}</b>，或直接点你复制的邀请链接。`;
}
function renderLobby() {
  const room = S.room, you = S.you, isHost = you.isHost;
  const players = room.players, n = players.length;
  const sel = room.selectedGameId ? GAME_MAP[room.selectedGameId] : null;
  const list = GAMES.filter((g) => S.cat === 'all' || g.cat === S.cat);
  const seats = players.map((p) => `<div class="seat ${p.connected ? '' : 'off'} ${p.isHost ? 'host' : ''} ${p.id === you.id ? 'me' : ''}" style="--pc:${p.color}">
      <div class="avatar" style="background:${p.color}">${esc(firstChar(p.name))}</div>
      <div class="seat-name">${esc(p.name)}</div>
      <div class="seat-tags">${p.id === you.id ? '<span class="tag me">我</span>' : ''}${p.isHost ? '<span class="tag gold">房主</span>' : ''}${p.connected ? '' : '<span class="tag off">离线</span>'}</div>
      ${isHost && p.id !== you.id ? `<button class="seat-kick" data-ui="kick" data-id="${esc(p.id)}" data-name="${esc(p.name)}" aria-label="移出房间">✕</button>` : ''}
    </div>`).join('');
  const empties = Array.from({ length: Math.max(0, 4 - n) }, () => `<div class="seat empty"><div class="avatar empty-av">+</div><div class="seat-name">等待加入</div></div>`).join('');
  const gameCards = list.map((g) => {
    const ok = n >= g.min && n <= g.max;
    const selected = room.selectedGameId === g.id;
    const need = n < g.min ? `还差 ${g.min - n} 人` : (n > g.max ? `最多 ${g.max} 人` : '');
    return `<button class="lg-card ${selected ? 'sel' : ''} ${ok ? '' : 'lock'}" data-ui="pickGame" data-game="${g.id}" style="--c1:${g.color};--c2:${g.color2}">
      <div class="lg-ic">${g.icon}</div>
      <div class="lg-info"><div class="lg-title">${esc(g.title)}${g.aiHost ? `<span class="lg-ai">🤖 ${esc(g.aiHost)}</span>` : ''}</div><div class="lg-meta">${g.min}–${g.max} 人 · ${esc(g.time)}</div>${need ? `<div class="lg-need">${esc(need)}</div>` : ''}</div>
      <div class="lg-radio">${selected ? '✓' : (isHost ? '' : '?')}</div>
    </button>`;
  }).join('');
  const bar = isHost
    ? `<button class="btn primary big wide" data-ui="startGame" ${room.canStart ? '' : 'disabled'}>${sel ? `开始 · ${sel.icon} ${esc(sel.title)}` : '先选一款游戏'}</button>
       <div class="bar-hint">${room.startHint ? esc(room.startHint) : '点开始后，所有人手机会一起进入游戏'}</div>
       <button class="link-btn" data-ui="askLeave">退出房间</button>`
    : `<div class="wait-box"><span class="pulse-dot"></span><span>等待房主开始…${sel ? `（已选：${sel.icon} ${esc(sel.title)}）` : ''}</span></div>
       ${room.startHint ? `<div class="bar-hint">${esc(room.startHint)}</div>` : ''}
       <button class="link-btn" data-ui="askLeave">退出房间</button>`;
  return `<div class="lobby-screen">
    <header class="topbar">
      <div class="tb-left"><span class="seal sm">酒</span><span class="tb-brand">兄弟局</span></div>
      <div class="tb-right">
        <span class="room-chip">房间 ${esc(room.code)}</span>
        <button class="icon-btn" data-ui="toggleMute" aria-label="音效">${Sfx.muted ? '🔇' : '🔊'}</button>
        <button class="icon-btn txt-btn" data-ui="openScores" aria-label="罚酒榜">🍺 榜</button>
      </div>
    </header>
    <section class="room-hero">
      <div class="rh-top"><span class="rh-label">房间号</span><span class="rh-count">${n}/8 人</span></div>
      <div class="rh-code" id="roomCode">${esc(room.code)}</div>
      <div class="rh-actions">
        <button class="btn ghost sm" data-ui="copyCode">复制房间号</button>
        <button class="btn gold sm" data-ui="copyLink">复制邀请链接</button>
        <button class="btn ghost sm" data-ui="showJoin">怎么让兄弟进来？</button>
      </div>
      <div class="rh-hint">${joinHintHtml()}</div>
    </section>
    <section class="sec">
      <div class="sec-head"><h2>兄弟名单</h2><span class="sec-sub">${n}/8 · ${n < 2 ? '还差 ' + (2 - n) + ' 人才能开局' : '可以开局'}</span></div>
      <div class="seat-grid">${seats}${empties}</div>
    </section>
    ${sel ? `<div class="picked-banner"><span>已选：<b>${sel.icon} ${esc(sel.title)}</b>${!isHost ? ' · 房主选的' : ''}</span><button class="link-btn" data-ui="pickGame" data-game="${sel.id}">看规则</button></div>` : ''}
    <section class="sec">
      <div class="sec-head"><h2>${isHost ? '选一款游戏' : '游戏列表'}</h2><span class="sec-sub">${isHost ? '只有房主能选 · 再点已选的看规则' : '由房主来选 · 点卡片看规则'}</span></div>
      <div class="cat-row">${CATEGORIES.map((c) => `<button class="chip ${S.cat === c.id ? 'on' : ''}" data-ui="cat" data-cat="${c.id}">${c.label}</button>`).join('')}</div>
      <div class="lobby-games">${gameCards}</div>
    </section>
    <div class="lobby-bar">${bar}</div>
  </div>`;
}

// ---------- 游戏壳 ----------
function renderGameShell(C) {
  const room = S.room, you = S.you;
  const meta = room.gameMeta || GAME_MAP[room.gameId] || {};
  return `<div class="game-screen">
    <header class="topbar game-top">
      <button class="icon-btn tb-back" data-ui="gameBack" aria-label="${you.isHost ? '结束本局' : '退出房间'}">${you.isHost ? '🏁' : '⬅'}</button>
      <div class="tb-title"><span class="tb-ic">${meta.icon || '🎲'}</span><span class="tb-name">${esc(meta.title || '游戏')}</span></div>
      <div class="tb-right">
        <button class="icon-btn" data-ui="toggleMute" aria-label="音效">${Sfx.muted ? '🔇' : '🔊'}</button>
        <button class="icon-btn" data-ui="openRules" aria-label="规则">📖</button>
        <button class="icon-btn" data-ui="openScores" aria-label="罚酒榜">🍺</button>
      </div>
    </header>
    ${renderGame(C)}
    <div class="room-foot">房间 ${esc(room.code)} · ${you.isHost ? '你是房主，点左上角可结束本局' : '游戏中退出会结束本局'} · 喝多喝少随意，饮料也能代酒</div>
  </div>`;
}

function render(opts = {}) {
  const root = $('#root');
  if (!root) return;
  if (S.screen === 'landing') {
    if (!S.landingRendered || opts.forceLanding) renderLanding();
    return;
  }
  S.landingRendered = false;
  const prevTop = S._lastScreen !== S.screen || S._lastGameId !== (S.room && S.room.gameId);
  const y = window.scrollY;
  const C = makeCtx();
  if (S.screen === 'lobby') root.innerHTML = renderLobby();
  else root.innerHTML = renderGameShell(C);
  if (opts.top || prevTop) window.scrollTo(0, 0); else window.scrollTo(0, y);
  S._lastScreen = S.screen;
  S._lastGameId = S.room && S.room.gameId;
  if (S.sheet) renderSheet();
}

// ---------- 弹层 ----------
let sheetSeq = 0;
function sheetTitle(sh) {
  switch (sh.type) {
    case 'rules': { const g = GAME_MAP[sh.gameId]; return g ? `${g.icon} ${esc(g.title)} · 规则` : '规则'; }
    case 'scores': return '🍺 罚酒榜';
    case 'confirm': return esc(sh.title || '确认');
    case 'ucVote': return '🗳️ 确认投票';
    case 'askOpen': return '🔓 确认开盅？';
    case 'bid': return '📣 叫骰';
    case 'joinHelp': return '📨 怎么让兄弟进来？';
    case 'install': return '📲 添加到手机桌面';
    default: return '';
  }
}
function rulesSheetBody(gameId) {
  const g = GAME_MAP[gameId];
  if (!g) return '';
  return `<div class="rules-meta"><span class="tag gold">${g.icon} ${esc(g.title)}</span><span class="tag">${g.min}–${g.max} 人</span><span class="tag">${esc(g.time)}</span></div>
    <p class="rules-desc">${esc(g.desc)}</p>
    <ol class="rules-list">${(g.rules || []).map((r) => `<li>${esc(r)}</li>`).join('')}</ol>
    <div class="rules-safe">🔞 ${esc(SAFE_NOTE)}</div>`;
}
function scoresSheetBody() {
  const ps = S.room.players.slice().sort((a, b) => b.score - a.score);
  const isHost = S.you.isHost;
  let html = `<div class="score-list">` + ps.map((p, i) => {
    const medal = (p.score > 0 && i === 0) ? '🥇' : (p.score > 0 && i === 1) ? '🥈' : (p.score > 0 && i === 2) ? '🥉' : String(i + 1);
    const canMinus = isHost;
    const canPlus = isHost || p.id === S.you.id;
    return `<div class="score-row ${p.id === S.you.id ? 'me' : ''}">
      <span class="sc-rank">${medal}</span>
      <span class="pav" style="background:${p.color}">${esc(firstChar(p.name))}</span>
      <span class="sc-name">${esc(p.name)}${p.id === S.you.id ? '<small>（我）</small>' : ''}${p.isHost ? '<small> 房主</small>' : ''}</span>
      <span class="sc-score">${p.score}</span>
      <span class="sc-btns">${canMinus ? `<button class="sc-btn minus" data-ui="scoreMinus" data-id="${esc(p.id)}" ${p.score <= 0 ? 'disabled' : ''} aria-label="减一">−</button>` : ''}${canPlus ? `<button class="sc-btn plus" data-ui="scorePlus" data-id="${esc(p.id)}" aria-label="加一">+1</button>` : ''}</span>
    </div>`;
  }).join('') + `</div>
  <div class="mini-note">罚酒榜 = 被罚次数，实时同步。游戏里自动记分；陪酒、连坐等场外罚酒可以在这里手动加减。</div>
  ${isHost ? `<button class="btn ghost wide" data-ui="askResetScores">清空罚酒榜</button>` : ''}`;
  return html;
}
function sheetBody(sh) {
  switch (sh.type) {
    case 'rules': return rulesSheetBody(sh.gameId);
    case 'scores': return scoresSheetBody();
    case 'confirm': return `<div class="confirm-text">${esc(sh.text || '')}</div><div class="btn-row two"><button class="btn ghost big" data-ui="closeSheet">取消</button><button class="btn ${sh.danger ? 'danger' : 'primary'} big" data-ui="confirmOk">${esc(sh.okLabel || '确定')}</button></div>`;
    case 'ucVote': {
      const p = S.room.players.find((x) => x.id === sh.target);
      if (!p) return '';
      return `<div class="vote-confirm"><span class="pav lg" style="background:${p.color}">${esc(firstChar(p.name))}</span><div class="vc-name">确定投给 <b>${esc(p.name)}</b>？</div><div class="mini-note">投出后不能改票；票数最多者出局并公开身份。</div></div><div class="btn-row two"><button class="btn ghost big" data-ui="closeSheet">再想想</button><button class="btn danger big" data-act="vote" data-target="${esc(p.id)}">确认投票</button></div>`;
    }
    case 'askOpen': {
      const g = S.g; const b = g && g.bid;
      const by = b ? (S.room.players.find((x) => x.id === b.by) || {}).name : '';
      return `<div class="confirm-text">确定开盅？<br>当前叫法：<b>${b ? `${b.q} 个 ${b.f}（${esc(by)} 叫的）` : '—'}</b><br><small>开盅后立刻揭晓，不能反悔。</small></div><div class="btn-row two"><button class="btn ghost big" data-ui="closeSheet">再想想</button><button class="btn danger big" data-act="open">开！</button></div>`;
    }
    case 'bid': return renderGameSheet(makeCtx());
    case 'install': return installSheetHtml();
    case 'joinHelp': {
      const code = S.room.code; const url = shareUrl();
      const lan = ((S.net && S.net.lan) || [])[0];
      const pub = S.net && S.net.publicUrl;
      return `<div class="jh-code">${esc(code)}</div>
        <div class="jh-row"><span class="jh-label">邀请链接</span><code class="jh-url">${esc(url)}</code></div>
        <div class="btn-row two"><button class="btn gold" data-ui="copyLink">复制邀请链接</button><button class="btn ghost" data-ui="copyCode">复制房间号</button></div>
        <div class="jh-steps"><b>怎么让兄弟进来？</b><ol>
          <li>把房间号 <b>${esc(code)}</b> 和邀请链接发到群里；点开链接会自动填好房间号。</li>
          ${pub ? `<li>公网地址：<b>${esc(pub)}</b>，异地兄弟也能直接打开。</li>` : (lan ? `<li>同一 Wi-Fi：让兄弟们连同一个网络，浏览器打开 <b>${esc(lan)}</b>，输入房间号加入。</li>` : `<li>让兄弟们打开同一个网址，输入房间号加入。</li>`)}
          <li>${pub ? '游戏进行中暂时不能加入，等房主结束这局或回大厅再进。' : '想让异地兄弟也能玩：需要把联机服务部署到公网（见使用说明）。'}</li>
          <li>局域网打不开时：检查手机和电脑是否在同一 Wi-Fi，并允许 Node.js 通过电脑防火墙，或改用手机热点。</li>
        </ol></div>
        <button class="link-btn danger-link" data-ui="askLeave">退出房间</button>`;
    }
    default: return '';
  }
}
function renderSheet() {
  const sh = S.sheet;
  if (!sh) return;
  const t = $('#sheetTitle'), b = $('#sheetBody');
  if (t) t.innerHTML = sheetTitle(sh);
  if (b) b.innerHTML = sheetBody(sh);
}
function openSheet(sh) {
  S.sheet = sh;
  renderSheet();
  const el = $('#sheet'); if (!el) return;
  sheetSeq++;
  el.classList.remove('hidden');
  el.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => { if (S.sheet) el.classList.add('open'); });
}
function hideSheetNow() {
  sheetSeq++;
  const el = $('#sheet'); if (!el) return;
  el.classList.remove('open');
  el.classList.add('hidden');
  el.setAttribute('aria-hidden', 'true');
  const b = $('#sheetBody'); if (b) b.innerHTML = '';
  const t = $('#sheetTitle'); if (t) t.innerHTML = '';
}
function closeSheet() {
  if (!S.sheet) return;
  S.sheet = null;
  const el = $('#sheet'); if (!el) return;
  const seq = ++sheetSeq;
  el.classList.remove('open');
  el.setAttribute('aria-hidden', 'true');
  setTimeout(() => {
    if (sheetSeq === seq) {
      el.classList.add('hidden');
      const b = $('#sheetBody'); if (b) b.innerHTML = '';
      const t = $('#sheetTitle'); if (t) t.innerHTML = '';
    }
  }, 260);
}

// ---------- 交互分发 ----------
function handleUi(name, el) {
  switch (name) {
    case 'create': doCreate(); return;
    case 'join': doJoin(); return;
    case 'randName': {
      S.name = randNick(S.name); saveName(S.name);
      const inp = $('#nameInput'); if (inp) inp.value = S.name;
      return;
    }
    case 'closeSheet': closeSheet(); return;
    case 'toggleMute': Sfx.toggle(); render(); return;
    case 'openScores': openSheet({ type: 'scores' }); return;
    case 'openRules': openSheet({ type: 'rules', gameId: (S.room && (S.room.gameId || S.room.selectedGameId)) || 'wheel' }); return;
    case 'copyCode': copyText(S.room.code, '房间号已复制：' + S.room.code); return;
    case 'copyLink': copyText(shareUrl(), '邀请链接已复制'); return;
    case 'showJoin': openSheet({ type: 'joinHelp' }); return;
    case 'installApp':
      if (isAppShell()) { try { window.XjdApp.changeServer(); } catch (e) {} return; }
      if (S.installEvt) doInstallPrompt();
      else openSheet({ type: 'install' });
      return;
    case 'cat': S.cat = el.dataset.cat || 'all'; render(); return;
    case 'pickGame': {
      const id = el.dataset.game; const meta = GAME_MAP[id]; if (!meta) return;
      if (!S.you.isHost) { openSheet({ type: 'rules', gameId: id }); return; }
      if (S.room.selectedGameId === id) { openSheet({ type: 'rules', gameId: id }); return; }
      const n = S.room.players.length;
      if (n < meta.min) { toast(`「${meta.title}」至少需要 ${meta.min} 人，还差 ${meta.min - n} 人`); return; }
      if (n > meta.max) { toast(`「${meta.title}」最多 ${meta.max} 人`); return; }
      send({ t: 'select', gameId: id });
      return;
    }
    case 'startGame': {
      if (!S.room.canStart) { toast(S.room.startHint || '还不能开始'); return; }
      send({ t: 'start' });
      return;
    }
    case 'kick': {
      openSheet({ type: 'confirm', title: '移出房间', text: `把「${el.dataset.name || ''}」移出房间？`, okLabel: '移出', danger: true, kind: 'kick', id: el.dataset.id });
      return;
    }
    case 'askLeave':
      openSheet({ type: 'confirm', title: '退出房间', text: S.room.phase === 'game' ? '游戏进行中退出会结束本局，你回到首页。' : '退出后你的罚酒记录会清空，确定退出？', okLabel: '退出房间', danger: true, kind: 'leave' });
      return;
    case 'gameBack': {
      if (S.you.isHost) openSheet({ type: 'confirm', title: '结束本局？', text: '所有人会回到大厅，罚酒榜保留。', okLabel: '结束本局', danger: false, kind: 'endGame' });
      else openSheet({ type: 'confirm', title: '退出房间？', text: '游戏进行中退出会结束本局，其他兄弟回大厅，你回到首页。', okLabel: '退出房间', danger: true, kind: 'leave' });
      return;
    }
    case 'askEndGame':
      openSheet({ type: 'confirm', title: '结束本局？', text: '所有人会回到大厅，罚酒榜保留。', okLabel: '结束本局', danger: false, kind: 'endGame' });
      return;
    case 'askNextRound':
      openSheet({ type: 'confirm', title: '直接开下一局？', text: '当前这一局会立刻结束，换成全新的一局重新开始（罚酒榜分数保留）。线下已经玩完这一轮、懒得在手机上走完流程时点这里，任意玩家都能点。', okLabel: '开下一局', danger: false, kind: 'nextGame' });
      return;
    case 'confirmOk': {
      const sh = S.sheet; if (!sh) return;
      const kind = sh.kind; const id = sh.id;
      closeSheet();
      if (kind === 'endGame') send({ t: 'endGame' });
      else if (kind === 'nextGame') send({ t: 'act', a: 'nextGame' });
      else if (kind === 'leave') send({ t: 'leave' });
      else if (kind === 'kick') send({ t: 'kick', id });
      else if (kind === 'resetScores') send({ t: 'resetScores' });
      return;
    }
    case 'askResetScores':
      openSheet({ type: 'confirm', title: '清空罚酒榜', text: '所有人分数归零，确定清空？', okLabel: '清空', danger: true, kind: 'resetScores' });
      return;
    case 'scorePlus': send({ t: 'score', id: el.dataset.id, delta: 1 }); return;
    case 'scoreMinus': send({ t: 'score', id: el.dataset.id, delta: -1 }); return;
    case 'askVote': {
      const t = el.dataset.target; if (!t) return;
      openSheet({ type: 'ucVote', target: t });
      return;
    }
    case 'askOpen': openSheet({ type: 'askOpen' }); return;
    default: break;
  }
  if (S.room && S.room.phase === 'game' && gameUi(makeCtx(), name, el)) return;
}

document.addEventListener('click', (e) => {
  Sfx.unlock();
  const t = e.target;
  if (!(t instanceof Element)) return;
  const actEl = t.closest('[data-act]');
  if (actEl) {
    if (actEl.disabled) return;
    const a = actEl.dataset.act;
    const payload = {};
    Object.keys(actEl.dataset).forEach((k) => { if (k !== 'act') payload[k] = actEl.dataset[k]; });
    sendAct(a, payload);
    return;
  }
  const uiEl = t.closest('[data-ui]');
  if (uiEl) {
    if (uiEl.disabled) return;
    handleUi(uiEl.dataset.ui, uiEl);
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (!(t instanceof HTMLElement)) return;
  if (t.id === 'nameInput') { S.name = t.value; return; }
  if (t.id === 'codeInput') {
    const v = String(t.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (t.value !== v) t.value = v;
    S.joinCode = v;
    return;
  }
  // 游戏内输入框：值存进 S.ui，重绘后由 value="..." 回填（不触发重绘，避免输入法被打断）
  if (t.dataset && t.dataset.ui === 'gin' && t.dataset.k) {
    if (S.room && S.room.phase === 'game') {
      S.ui[t.dataset.k] = t.value;
      const ck = t.dataset.cnt;
      if (ck) { const c = document.querySelector(`[data-cnt="${ck}"]`); if (c) c.textContent = String(Array.from(t.value).length); }
      if (t.dataset.live) { try { gameUi(makeCtx(), 'liveInput', t); } catch (e) {} }
    }
    return;
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const t = e.target;
  if (!(t instanceof HTMLElement)) return;
  if (t.id === 'codeInput') { e.preventDefault(); t.blur(); doJoin(); }
  else if (t.id === 'nameInput') { e.preventDefault(); t.blur(); }
  else if (t.dataset && t.dataset.enter && t.dataset.ui === 'gin' && S.room && S.room.phase === 'game') {
    e.preventDefault();
    handleUi(t.dataset.enter, t);
  }
});

// ---------- 启动 ----------
function boot() {
  try { S.name = localStorage.getItem(NAME_KEY) || ''; } catch (e) {}
  if (!S.name) S.name = randNick();
  const q = new URLSearchParams(location.search);
  const room = String(q.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (room) { S.joinCode = room; S.invite = true; }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installEvt = e; updateInstallUI(); });
  window.addEventListener('appinstalled', () => { S.installEvt = null; S.installed = true; updateInstallUI(); toast('已添加到主屏幕 🎉'); });
  try {
    const mq = window.matchMedia('(display-mode: standalone)');
    if (mq && mq.addEventListener) mq.addEventListener('change', updateInstallUI);
  } catch (e) {}
  renderLanding();
  connect();
  registerSW();
  window.__BOOTED__ = true;
}
boot();

// 调试/自动化测试用钩子（只读）
window.__mp = { S, send, sendAct };
