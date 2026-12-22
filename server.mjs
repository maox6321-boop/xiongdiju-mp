// 兄弟局 · 酒桌游戏联机版 —— 零数据库单进程服务端
// HTTP 静态资源 + 同源 WebSocket(/ws)，内存房间，掉线重连，房主自动转移
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { GAMES, GAME_MAP, COLORS, NICK_POOL } from './shared.mjs';
import { GAME_SRV } from './games.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_URL = String(process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const GRACE_MS = Number(process.env.GRACE_MS) || 90000; // 掉线保留座位时长
const MAX_PLAYERS = 8;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
  '.txt': 'text/plain; charset=utf-8'
};

function lanUrls() {
  const out = [];
  try {
    const ifs = os.networkInterfaces();
    for (const k of Object.keys(ifs)) {
      for (const a of ifs[k] || []) {
        if (a.family === 'IPv4' && !a.internal) out.push('http://' + a.address + ':' + PORT);
      }
    }
  } catch (e) {}
  return out;
}
const LAN = lanUrls();

// ---------- 静态文件 ----------
const STATIC_FILES = {
  '/': path.join(PUBLIC_DIR, 'index.html'),
  '/index.html': path.join(PUBLIC_DIR, 'index.html'),
  '/mp.css': path.join(PUBLIC_DIR, 'mp.css'),
  '/client.mjs': path.join(PUBLIC_DIR, 'client.mjs'),
  '/games-ui.mjs': path.join(PUBLIC_DIR, 'games-ui.mjs'),
  '/util.mjs': path.join(PUBLIC_DIR, 'util.mjs'),
  '/shared.mjs': path.join(__dirname, 'shared.mjs'),
  '/icon-192.png': path.join(__dirname, 'public', 'icon-192.png'),
  '/icon-180.png': path.join(__dirname, 'public', 'icon-180.png'),
  '/icon-512.png': path.join(__dirname, 'public', 'icon-512.png'),
  '/manifest.webmanifest': path.join(PUBLIC_DIR, 'manifest.webmanifest'),
  '/sw.js': path.join(PUBLIC_DIR, 'sw.js'),
  '/app.apk': path.join(PUBLIC_DIR, 'app.apk'),
  '/favicon.ico': path.join(__dirname, 'public', 'icon-192.png')
};

const server = http.createServer((req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    let p = u.pathname;
    if (p === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: totalPlayers(), pollSessions: httpSessions.size }));
      return;
    }
    // HTTP 长轮询兜底通道（给不转发 WebSocket Upgrade 的隧道/代理用）
    if (p === '/api/poll' && req.method === 'GET') { httpApiPoll(req, res, u); return; }
    if (p === '/api/send' && req.method === 'POST') { httpApiSend(req, res); return; }
    const file = STATIC_FILES[p];
    if (!file) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const data = fs.readFileSync(file);
    const ext = path.extname(file);
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    };
    if (ext === '.apk') headers['Content-Disposition'] = 'attachment; filename="xiongdiju-1.0.0.apk"';
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('500 Server Error');
  }
});

// ---------- 房间管理 ----------
/** @type {Map<string, any>} */
const rooms = new Map();
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 2000;

function totalPlayers() {
  let n = 0;
  for (const r of rooms.values()) n += r.players.length;
  return n;
}
function newCode() {
  for (let tries = 0; tries < 50; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
  return 'X' + crypto.randomBytes(2).toString('hex').toUpperCase().slice(0, 3);
}
function sanitizeName(raw) {
  let s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
  s = Array.from(s).slice(0, 10).join('');
  if (!s) s = NICK_POOL[crypto.randomInt(NICK_POOL.length)];
  return s;
}
function pickColorIdx(room) {
  const used = new Set(room.players.map((p) => p.colorIdx));
  for (let i = 0; i < COLORS.length; i++) if (!used.has(i)) return i;
  return room.players.length % COLORS.length;
}

function createRoom() {
  if (rooms.size >= MAX_ROOMS) {
    // 清理最久无人的房间
    for (const [code, r] of rooms) {
      if (!r.players.some((p) => p.connected) && Date.now() - r.lastActive > 60000) {
        clearRoomTimers(r);
        rooms.delete(code);
      }
    }
    if (rooms.size >= MAX_ROOMS) return null;
  }
  const code = newCode();
  const room = {
    code,
    createdAt: Date.now(),
    lastActive: Date.now(),
    hostId: null,
    phase: 'lobby',
    selectedGameId: null,
    players: [],
    nextPid: 1,
    game: null,
    timers: new Set()
  };
  rooms.set(code, room);
  return room;
}

function later(room, ms, fn) {
  const t = setTimeout(() => {
    room.timers.delete(t);
    try {
      fn();
    } catch (e) {
      console.error('[timer error]', e);
    }
  }, ms);
  room.timers.add(t);
  return t;
}
function clearRoomTimers(room) {
  for (const t of room.timers) clearTimeout(t);
  room.timers.clear();
}
function destroyRoom(room) {
  clearRoomTimers(room);
  if (room.game && GAME_SRV[room.game.id] && GAME_SRV[room.game.id].destroy) {
    try { GAME_SRV[room.game.id].destroy(room.game); } catch (e) {}
  }
  room.game = null;
  rooms.delete(room.code);
}

function addPlayer(room, name, token) {
  const colorIdx = pickColorIdx(room);
  const p = {
    id: 'p' + room.nextPid++,
    token: token || crypto.randomBytes(12).toString('hex'),
    name: sanitizeName(name),
    colorIdx,
    color: COLORS[colorIdx],
    connected: false,
    score: 0,
    joinedAt: Date.now(),
    ws: null,
    graceTimer: null
  };
  room.players.push(p);
  return p;
}
function transferHostIfNeeded(room) {
  if (room.players.some((p) => p.id === room.hostId && p.connected)) return;
  const next = room.players.find((p) => p.connected);
  room.hostId = next ? next.id : (room.players[0] ? room.players[0].id : null);
}

function abortGame(room, notice) {
  if (!room.game) return;
  const id = room.game.id;
  if (GAME_SRV[id] && GAME_SRV[id].destroy) {
    try { GAME_SRV[id].destroy(room.game); } catch (e) {}
  }
  clearRoomTimers(room);
  room.game = null;
  room.phase = 'lobby';
  if (notice) toastAll(room, notice);
}

function canPlay(gameId, n) {
  const meta = GAME_MAP[gameId];
  if (!meta) return false;
  return n >= meta.min && n <= meta.max;
}
function startHint(room) {
  const n = room.players.length;
  if (!room.selectedGameId) return '先选一款游戏';
  const meta = GAME_MAP[room.selectedGameId];
  if (!meta) return '先选一款游戏';
  if (n < meta.min) return '「' + meta.title + '」至少 ' + meta.min + ' 人（当前 ' + n + ' 人）';
  if (n > meta.max) return '「' + meta.title + '」最多 ' + meta.max + ' 人';
  return '';
}

// ---------- 视图与广播 ----------
function stateFor(room, viewer) {
  const isHost = room.hostId === viewer.id;
  const meta = room.phase === 'game' && room.game ? GAME_MAP[room.game.id] : null;
  let g = null;
  if (room.game) {
    try {
      g = Object.assign({ id: room.game.id }, GAME_SRV[room.game.id].view(room, room.game, viewer.id));
    } catch (e) {
      console.error('[view error]', room.game.id, e);
      g = { id: room.game.id, error: true };
    }
  }
  return {
    t: 'state',
    you: { id: viewer.id, token: viewer.token, isHost, name: viewer.name },
    net: { lan: LAN, port: PORT, publicUrl: PUBLIC_URL },
    room: {
      code: room.code,
      hostId: room.hostId,
      phase: room.phase,
      selectedGameId: room.selectedGameId,
      gameId: room.game ? room.game.id : null,
      gameMeta: meta ? { id: meta.id, title: meta.title, icon: meta.icon, min: meta.min, max: meta.max, time: meta.time } : null,
      players: room.players.map((p) => ({
        id: p.id, name: p.name, color: p.color, connected: p.connected, score: p.score, isHost: p.id === room.hostId
      })),
      canStart: isHost && !!room.selectedGameId && canPlay(room.selectedGameId, room.players.length),
      startHint: startHint(room)
    },
    g
  };
}
function sendJson(ws, obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch (e) {}
  }
}
function broadcast(room) {
  room.lastActive = Date.now();
  for (const p of room.players) {
    if (p.connected && p.ws) sendJson(p.ws, stateFor(room, p));
  }
}
function toastAll(room, msg, exceptPid) {
  for (const p of room.players) {
    if (p.connected && p.ws && p.id !== exceptPid) sendJson(p.ws, { t: 'toast', msg });
  }
}

const ctx = {
  later,
  broadcast: (room) => broadcast(room),
  addScore(room, pid, delta) {
    const p = room.players.find((x) => x.id === pid);
    if (!p) return;
    p.score = Math.max(0, Math.min(999, (p.score || 0) + (delta == null ? 1 : delta)));
  },
  toastAll,
  now: () => Date.now()
};
// 通用「直接开下一局」时，这几款游戏重新 init 后还要替房主自动点一下开始，否则会停在那里等人
const NEXT_GAME_AUTO = { hot: 'start', alarm: 'start', liar: 'begin' };

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });

function bind(room, player, ws) {
  // 同一玩家旧连接顶掉
  if (player.ws && player.ws !== ws) {
    const old = player.ws;
    old._ctx = null;
    try { old.close(4001, 'replaced'); } catch (e) {}
  }
  if (player.graceTimer) {
    clearTimeout(player.graceTimer);
    room.timers.delete(player.graceTimer);
    player.graceTimer = null;
  }
  player.ws = ws;
  player.connected = true;
  ws._ctx = { roomCode: room.code, pid: player.id };
  room.lastActive = Date.now();
}
function detachSocket(ws) {
  const c = ws._ctx;
  ws._ctx = null;
  if (!c) return;
  const room = rooms.get(c.roomCode);
  if (!room) return;
  const p = room.players.find((x) => x.id === c.pid);
  if (!p || p.ws !== ws) return;
  p.ws = null;
  p.connected = false;
  room.lastActive = Date.now();
  if (room.hostId === p.id) {
    transferHostIfNeeded(room);
    const nh = room.players.find((x) => x.id === room.hostId);
    if (nh && nh.id !== p.id) toastAll(room, p.name + ' 掉线了，房主转给 ' + nh.name);
  }
  broadcast(room);
  // 宽限期后仍未回来 → 移出房间
  p.graceTimer = later(room, GRACE_MS, () => {
    p.graceTimer = null;
    if (p.connected) return;
    const idx = room.players.indexOf(p);
    if (idx < 0) return;
    if (room.phase === 'game') abortGame(room, p.name + ' 掉线太久，本局结束，回到大厅');
    room.players.splice(idx, 1);
    if (!room.players.length) {
      destroyRoom(room);
      return;
    }
    if (room.hostId === p.id) transferHostIfNeeded(room);
    toastAll(room, p.name + ' 离开了房间');
    broadcast(room);
  });
}

function unbindAndLeave(room, p) {
  if (p.graceTimer) {
    clearTimeout(p.graceTimer);
    room.timers.delete(p.graceTimer);
    p.graceTimer = null;
  }
  if (p.ws) {
    const ws = p.ws;
    ws._ctx = null;
    p.ws = null;
    p.connected = false;
    sendJson(ws, { t: 'left', reason: '' });
  }
}

function removePlayer(room, p, notice) {
  const idx = room.players.indexOf(p);
  if (idx < 0) return;
  if (room.phase === 'game') abortGame(room, p.name + (notice || ' 离开了，本局结束'));
  room.players.splice(idx, 1);
  if (!room.players.length) {
    destroyRoom(room);
    return;
  }
  if (room.hostId === p.id) {
    transferHostIfNeeded(room);
    const nh = room.players.find((x) => x.id === room.hostId);
    if (nh) toastAll(room, '新房主：' + nh.name);
  }
  broadcast(room);
}

function playerOf(ws) {
  const c = ws._ctx;
  if (!c) return null;
  const room = rooms.get(c.roomCode);
  if (!room) return null;
  const p = room.players.find((x) => x.id === c.pid);
  if (!p) return null;
  return { room, p };
}

wss.on('connection', (ws) => {
  ws._alive = true;
  ws.on('pong', () => { ws._alive = true; });
  ws.on('message', (buf) => {
    let msg;
    try {
      msg = JSON.parse(String(buf));
    } catch (e) {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    try {
      handleMessage(ws, msg);
    } catch (e) {
      console.error('[handle error]', e);
      sendJson(ws, { t: 'error', msg: '服务器开小差了，再试一次' });
    }
  });
  ws.on('close', () => detachSocket(ws));
  ws.on('error', () => {});
});

function handleMessage(ws, msg) {
  const t = msg.t;

  if (t === 'ping') {
    sendJson(ws, { t: 'pong', c: msg.c });
    return;
  }

  if (t === 'create') {
    const cur = playerOf(ws);
    if (cur) return sendJson(ws, { t: 'error', msg: '你已经在房间里了' });
    const room = createRoom();
    if (!room) return sendJson(ws, { t: 'error', msg: '房间太多啦，稍后再试' });
    const p = addPlayer(room, msg.name);
    room.hostId = p.id;
    bind(room, p, ws);
    broadcast(room);
    return;
  }

  if (t === 'join') {
    const code = String(msg.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return sendJson(ws, { t: 'error', msg: '房间号不存在，检查一下是不是输错了' });
    // 带 token 的视为重连
    const tk = String(msg.token || '');
    if (tk) {
      const ex = room.players.find((x) => x.token === tk);
      if (ex) {
        if (msg.name) ex.name = sanitizeName(msg.name);
        bind(room, ex, ws);
        broadcast(room);
        return;
      }
    }
    const cur = playerOf(ws);
    if (cur && cur.room === room) {
      // 已在该房间
      broadcast(room);
      return;
    }
    if (room.phase !== 'lobby') return sendJson(ws, { t: 'error', msg: '这局游戏正在进行，等房主结束这局再加入' });
    if (room.players.length >= MAX_PLAYERS) return sendJson(ws, { t: 'error', msg: '房间满了（最多 8 人）' });
    if (cur) {
      // 从别的房间过来：先退出旧房间
      const oldP = cur.p;
      unbindAndLeave(cur.room, oldP);
      removePlayer(cur.room, oldP, ' 离开了，本局结束');
    }
    const p = addPlayer(room, msg.name);
    bind(room, p, ws);
    toastAll(room, p.name + ' 加入了房间', p.id);
    broadcast(room);
    return;
  }

  if (t === 'resume') {
    const code = String(msg.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    const tk = String(msg.token || '');
    const p = room && room.players.find((x) => x.token === tk);
    if (!room || !p) {
      sendJson(ws, { t: 'left', reason: '房间已解散或已过期' });
      return;
    }
    bind(room, p, ws);
    broadcast(room);
    return;
  }

  const cur = playerOf(ws);
  if (!cur) return sendJson(ws, { t: 'error', msg: '你还没加入房间' });
  const { room, p } = cur;
  const isHost = room.hostId === p.id;

  switch (t) {
    case 'leave': {
      unbindAndLeave(room, p);
      removePlayer(room, p, ' 离开了，本局结束');
      return;
    }
    case 'rename': {
      p.name = sanitizeName(msg.name);
      broadcast(room);
      return;
    }
    case 'select': {
      if (!isHost) return sendJson(ws, { t: 'error', msg: '只有房主能选游戏' });
      if (room.phase !== 'lobby') return;
      const id = String(msg.gameId || '');
      if (!GAME_MAP[id]) return sendJson(ws, { t: 'error', msg: '没有这款游戏' });
      room.selectedGameId = id;
      broadcast(room);
      return;
    }
    case 'start': {
      if (!isHost) return sendJson(ws, { t: 'error', msg: '只有房主能开始游戏' });
      if (room.phase !== 'lobby') return;
      const id = room.selectedGameId;
      const meta = GAME_MAP[id];
      if (!meta) return sendJson(ws, { t: 'error', msg: '先选一款游戏' });
      const n = room.players.length;
      if (n < meta.min) return sendJson(ws, { t: 'error', msg: '「' + meta.title + '」至少需要 ' + meta.min + ' 人' });
      if (n > meta.max) return sendJson(ws, { t: 'error', msg: '「' + meta.title + '」最多 ' + meta.max + ' 人' });
      const srv = GAME_SRV[id];
      if (!srv) return sendJson(ws, { t: 'error', msg: '这款游戏暂时不可用' });
      clearRoomTimers(room);
      // 保留 init 返回的对象本身作为房间游戏状态（AI 主持人在 init 里挂的定时器闭包引用同一对象）
      const g = srv.init(room, ctx);
      g.id = id;
      room.game = g;
      room.phase = 'game';
      broadcast(room);
      return;
    }
    case 'act': {
      if (room.phase !== 'game' || !room.game) return sendJson(ws, { t: 'error', msg: '当前没有进行中的游戏' });
      if (msg.a === 'nextGame') {
        // 通用「直接开下一局」：任意玩家都能点，不用把当前这局在手机上走完，立刻重新 init 开新的一局（罚酒榜分数挂在 players 上，自然保留）
        const id = room.game.id;
        const srv = GAME_SRV[id];
        if (!srv) return;
        const prev = room.game;
        clearRoomTimers(room);
        const ng = srv.init(room, ctx);
        ng.id = id;
        // 炸弹传递 / 闹钟炸弹的难度模式，重开时沿用上一局的选择
        if (typeof prev.mode === 'string' && typeof ng.mode === 'string') ng.mode = prev.mode;
        room.game = ng;
        // 需要房主点一下「开始」的游戏（炸弹传递 / 闹钟炸弹点火、大话骰开始摇骰），自动替房主点掉，大家直接进入新一局
        const auto = NEXT_GAME_AUTO[id];
        if (auto) {
          const hostP = room.players.find((x) => x.id === room.hostId) || p;
          try { srv.action(room, room.game, hostP, { a: auto }, ctx); } catch (e) {}
        }
        toastAll(room, '⏭ ' + p.name + ' 直接开了下一局');
        broadcast(room);
        return;
      }
      const srv = GAME_SRV[room.game.id];
      if (!srv) return;
      const res = srv.action(room, room.game, p, msg, ctx);
      if (typeof res === 'string') {
        sendJson(ws, { t: 'error', msg: res });
        return;
      }
      if (res === false) return;
      broadcast(room);
      return;
    }
    case 'endGame': {
      if (!isHost) return sendJson(ws, { t: 'error', msg: '只有房主能结束本局' });
      if (room.phase !== 'game') return;
      abortGame(room, '房主结束了本局，回到大厅');
      broadcast(room);
      return;
    }
    case 'score': {
      const id = String(msg.id || '');
      const delta = msg.delta === -1 ? -1 : 1;
      if (id !== p.id && !isHost) return sendJson(ws, { t: 'error', msg: '只能给自己加罚，改别人的分找房主' });
      if (delta === -1 && !isHost) return sendJson(ws, { t: 'error', msg: '只有房主能减分' });
      const target = room.players.find((x) => x.id === id);
      if (!target) return;
      target.score = Math.max(0, Math.min(999, (target.score || 0) + delta));
      broadcast(room);
      return;
    }
    case 'resetScores': {
      if (!isHost) return sendJson(ws, { t: 'error', msg: '只有房主能清零罚酒榜' });
      for (const x of room.players) x.score = 0;
      broadcast(room);
      return;
    }
    case 'kick': {
      if (!isHost) return sendJson(ws, { t: 'error', msg: '只有房主能移出玩家' });
      if (room.phase !== 'lobby') return sendJson(ws, { t: 'error', msg: '游戏进行中不能移出玩家' });
      const target = room.players.find((x) => x.id === String(msg.id || ''));
      if (!target || target.id === p.id) return;
      unbindAndLeave(room, target);
      removePlayer(room, target, '');
      return;
    }
    default:
      sendJson(ws, { t: 'error', msg: '未知操作' });
  }
}

// ---------- HTTP 长轮询兜底通道 ----------
// 协议与 /ws 完全一致：POST /api/send {sid, msg} 发送；GET /api/poll?sid=..&wait=ms 取事件。
// 某些隧道/代理不转发 WebSocket Upgrade，客户端会自动降级到这里，房间逻辑零改动。
const httpSessions = new Map();
const SID_RE = /^[a-z0-9]{16,64}$/;
const POLL_MAX_WAIT = 25000;
const POLL_IDLE_MS = Number(process.env.POLL_IDLE_MS) || 15000;
const POLL_KEEP_MS = Number(process.env.POLL_KEEP_MS) || 60000;
const POLL_QUEUE_MAX = 400;

function httpJson(res, code, obj) {
  if (res.writableEnded) return;
  try {
    const body = JSON.stringify(obj);
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(body);
  } catch (e) {}
}
function newHttpSession(sid) {
  const sess = { sid, queue: [], waiter: null, lastSeen: Date.now(), sock: null };
  const vs = {
    _http: true, sid, readyState: 1, _alive: true, _ctx: null,
    send(text) { httpPush(sess, text); },
    close() {
      // 被同一玩家的新连接顶掉：通知旧标签页重连（与 WebSocket 的 close(4001) 对应）
      if (vs.readyState !== 1) return;
      vs.readyState = 3;
      httpPush(sess, JSON.stringify({ t: '_replaced' }));
    }
  };
  sess.sock = vs;
  httpSessions.set(sid, sess);
  return sess;
}
function httpSess(sid) {
  let sess = httpSessions.get(sid);
  if (!sess || sess.sock.readyState !== 1) sess = newHttpSession(sid);
  sess.lastSeen = Date.now();
  return sess;
}
function httpPush(sess, text) {
  let obj;
  try { obj = JSON.parse(text); } catch (e) { return; }
  sess.queue.push(obj);
  if (sess.queue.length > POLL_QUEUE_MAX) sess.queue.splice(0, sess.queue.length - POLL_QUEUE_MAX);
  const w = sess.waiter;
  if (w) {
    sess.waiter = null;
    clearTimeout(w.timer);
    w.finish(sess.queue.splice(0));
  }
}
function httpReadBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too large')); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
function httpApiSend(req, res) {
  httpReadBody(req, 9000).then((body) => {
    let data;
    try { data = JSON.parse(body); } catch (e) { return httpJson(res, 400, { error: 'bad json' }); }
    const sid = String((data && data.sid) || '');
    if (!SID_RE.test(sid)) return httpJson(res, 400, { error: 'bad sid' });
    const msg = data && data.msg;
    if (!msg || typeof msg !== 'object') return httpJson(res, 400, { error: 'bad msg' });
    const sess = httpSess(sid);
    try {
      handleMessage(sess.sock, msg);
    } catch (e) {
      console.error('[handle error]', e);
      httpPush(sess, JSON.stringify({ t: 'error', msg: '服务器开小差了，再试一次' }));
    }
    httpJson(res, 200, { ok: true });
  }).catch(() => {
    try { httpJson(res, 413, { error: 'too large' }); } catch (e) {}
  });
}
function httpApiPoll(req, res, u) {
  const sid = String(u.searchParams.get('sid') || '');
  if (!SID_RE.test(sid)) return httpJson(res, 400, { error: 'bad sid' });
  const wait = Math.max(0, Math.min(POLL_MAX_WAIT, Math.floor(Number(u.searchParams.get('wait')) || 0)));
  const sess = httpSess(sid);
  // 同一会话有旧的长轮询还挂着（页面刷新/网络重试留下的），先让它带着已有事件结束
  if (sess.waiter) {
    const old = sess.waiter;
    sess.waiter = null;
    clearTimeout(old.timer);
    old.finish(sess.queue.splice(0));
  }
  if (sess.queue.length || wait === 0) return httpJson(res, 200, { events: sess.queue.splice(0) });
  let done = false;
  const finish = (events) => {
    if (done) return;
    done = true;
    httpJson(res, 200, { events });
  };
  const timer = setTimeout(() => {
    if (sess.waiter && sess.waiter.timer === timer) sess.waiter = null;
    finish([]);
  }, wait);
  sess.waiter = { timer, finish };
  const clear = () => {
    if (sess.waiter && sess.waiter.timer === timer) { sess.waiter = null; clearTimeout(timer); }
    done = true;
  };
  // 用 res 的 close 事件感知客户端断开（长轮询期间 req 本身早已读完）
  res.on('close', clear);
}
// 长时间没有轮询/发送 → 视为掉线（走与 WebSocket 断线相同的宽限逻辑）
const pollGc = setInterval(() => {
  const now = Date.now();
  for (const [sid, sess] of httpSessions) {
    if (sess.waiter) continue;
    const vs = sess.sock;
    const idle = now - sess.lastSeen;
    if (vs.readyState === 1 && vs._ctx && idle > POLL_IDLE_MS) {
      vs.readyState = 3;
      detachSocket(vs);
    }
    if (!vs._ctx && idle > POLL_KEEP_MS) httpSessions.delete(sid);
  }
}, Math.max(200, Math.min(5000, Math.floor(POLL_IDLE_MS / 3))));
pollGc.unref();

// 心跳保活（清理半开连接）
const hb = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws._alive === false) {
      try { ws.terminate(); } catch (e) {}
      continue;
    }
    ws._alive = false;
    try { ws.ping(); } catch (e) {}
  }
}, 30000);
hb.unref();

// 过期房间清理
const gc = setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    const anyConnected = r.players.some((p) => p.connected);
    if (!anyConnected && now - r.lastActive > 10 * 60 * 1000) destroyRoom(r);
    else if (now - r.createdAt > 12 * 60 * 60 * 1000) destroyRoom(r);
  }
}, 60000);
gc.unref();

server.listen(PORT, HOST, () => {
  const lan = LAN.length ? LAN.join('  ') : '(未检测到局域网 IP)';
  console.log('');
  console.log('  🍻 兄弟局 · 酒桌游戏联机版已启动');
  console.log('  ─────────────────────────────────────────────');
  console.log('  本机访问 : http://localhost:' + PORT);
  console.log('  局域网   : ' + lan);
  if (PUBLIC_URL) console.log('  公网地址 : ' + PUBLIC_URL);
  console.log('  同一 Wi-Fi 下的兄弟打开上面的局域网地址，输入房间号即可加入。');
  console.log('  按 Ctrl+C 停止服务。');
  console.log('');
});

process.on('SIGTERM', () => { try { server.close(); process.exit(0); } catch (e) {} });
process.on('SIGINT', () => { try { server.close(); process.exit(0); } catch (e) {} });

export { GAMES, MAX_PLAYERS };
