// 24 款游戏的联机界面：每个函数返回 HTML 字符串；所有私密信息（卧底词/骰子/暗选/投票/身份/词卡）都来自服务端个性化视图
import { esc, firstChar, dieHtml, dieUnknown, handEmoji, handLabel, cardHtml, isRedCard, Sfx } from './util.mjs';
import { WHEEL_ITEMS, NEVER_CARDS, ADDWORD_BAN, MONOPOLY_BOARD } from './shared.mjs';

function waitBox(text, extra = '') {
  return `<div class="wait-zone"><span class="wait-dots"><i></i><i></i><i></i></span><span>${text}</span>${extra}</div>`;
}
// 内置 AI 主持人播报条（AI 汤主 / AI 拍卖师 / AI 主持 / AI 法官）
function aiBar(label, msg) {
  if (!msg) return '';
  return `<div class="ai-bar"><span class="ai-badge">🤖 ${esc(label)}</span><span class="ai-msg">${esc(msg)}</span></div>`;
}
function pickGrid(C, ids, act, argName = 'target') {
  return `<div class="pick-grid">` + ids.map((id) => {
    const p = C.P(id);
    if (!p) return '';
    const attr = act === 'askVote' ? 'data-ui' : 'data-act'; // 投票只弹确认层，不直接发给服务端
    return `<button class="pick-btn" ${attr}="${act}" data-${argName}="${esc(p.id)}" style="--pc:${p.color}"><span class="pav" style="background:${p.color}">${esc(firstChar(p.name))}</span><span class="pick-name">${esc(p.name)}</span></button>`;
  }).join('') + `</div>`;
}
function nextP(room, id, step = 1) {
  const a = room.players;
  const i = a.findIndex((p) => p.id === id);
  if (i < 0) return a[0] || null;
  return a[((i + step) % a.length + a.length) % a.length];
}
function playerStrip(C, activeIds) {
  const act = activeIds || [];
  return `<div class="pstrip" aria-label="玩家">` + C.room.players.map((p) => {
    const on = act.includes(p.id);
    return `<div class="pchip ${on ? 'on' : ''} ${p.connected ? '' : 'off'} ${p.id === C.you.id ? 'me' : ''}" style="--pc:${p.color}" title="被罚 ${p.score} 次">
      <span class="pav" style="background:${p.color}">${esc(firstChar(p.name))}</span>
      <span class="pchip-txt"><span class="pname">${esc(p.name)}</span><span class="pscore">🍺 ${p.score}</span></span>
    </div>`;
  }).join('') + `</div>`;
}

// ---------- 骰盅（大话骰 / 骰子 789 通用）：蓝色骰盅 + 红色「摇」按钮 + 摇动/揭盅动画 ----------
const CUP_SVG = `<svg class="cup-svg" viewBox="0 0 200 236" aria-hidden="true">
  <defs>
    <linearGradient id="xjdCupBody" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#123f86"/>
      <stop offset=".14" stop-color="#5aa8f5"/>
      <stop offset=".32" stop-color="#2f7ad8"/>
      <stop offset=".58" stop-color="#1f5fbd"/>
      <stop offset=".84" stop-color="#123f86"/>
      <stop offset="1" stop-color="#0b2a5c"/>
    </linearGradient>
    <linearGradient id="xjdCupFoot" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#0f3573"/>
      <stop offset=".2" stop-color="#3f8ee6"/>
      <stop offset=".55" stop-color="#1c56ad"/>
      <stop offset="1" stop-color="#0b2a5c"/>
    </linearGradient>
    <radialGradient id="xjdCupIn" cx=".42" cy=".3" r=".9">
      <stop offset="0" stop-color="#f2e8d2"/>
      <stop offset=".55" stop-color="#cdbb98"/>
      <stop offset="1" stop-color="#8a785b"/>
    </radialGradient>
    <linearGradient id="xjdCupTop" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2a6fca"/>
      <stop offset="1" stop-color="#0f3573"/>
    </linearGradient>
  </defs>
  <ellipse cx="100" cy="226" rx="84" ry="8" fill="rgba(0,0,0,.5)"/>
  <path d="M36 40 C35 106 32 158 22 194 C50 212 150 212 178 194 C168 158 165 106 164 40 Z" fill="url(#xjdCupBody)"/>
  <path d="M46 54 C45 104 42 148 33 182" fill="none" stroke="rgba(190,225,255,.5)" stroke-width="5" stroke-linecap="round"/>
  <path d="M157 56 C158 104 161 148 169 180" fill="none" stroke="rgba(8,28,64,.45)" stroke-width="4" stroke-linecap="round"/>
  <ellipse cx="100" cy="204" rx="88" ry="17" fill="url(#xjdCupFoot)"/>
  <ellipse cx="100" cy="200" rx="84" ry="14" fill="none" stroke="rgba(160,210,255,.35)" stroke-width="2"/>
  <path d="M66 92 C66 80 80 72 100 72 C120 72 134 80 134 92 L134 150 C134 162 120 170 100 170 C80 170 66 162 66 150 Z" fill="url(#xjdCupIn)" stroke="#0b2a5c" stroke-width="5"/>
  <path d="M74 98 C74 88 85 82 100 82 C115 82 126 88 126 98" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="3" stroke-linecap="round"/>
  <ellipse cx="100" cy="40" rx="64" ry="15" fill="url(#xjdCupTop)"/>
  <ellipse cx="100" cy="39" rx="55" ry="10.5" fill="url(#xjdCupIn)"/>
</svg>`;
function cupStage({ state = 'idle', inner = '', caption = '', hint = '', btn = '' } = {}) {
  // state: idle 待摇 | shaking 摇动中 | lifted 揭盅（骰盅掀到一边，露出 inner 里的骰子）
  const rattle = `<div class="cup-rattle">${dieHtml(5, 'die-xs')}${dieHtml(3, 'die-xs')}</div>`;
  return `<div class="cup-stage cup-${state}">
    <div class="cup-scene">
      <div class="cup-figure">${CUP_SVG}${rattle}</div>
      ${state === 'lifted' ? `<div class="cup-out">${inner}</div>` : ''}
    </div>
    ${caption ? `<div class="cup-caption">${caption}</div>` : ''}
    ${btn ? `<div class="cup-ctrl">${btn}</div>` : ''}
    ${hint ? `<div class="cup-hint">${hint}</div>` : ''}
  </div>`;
}
const SHAKE_BTN = `<button class="shake-btn" data-act="roll" aria-label="摇骰子">摇</button>`;

// =====================================================================
// 1. 命运转盘
// =====================================================================
function polarXY(cx, cy, r, deg) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}
function wheelSvg() {
  const cx = 160, cy = 160, R = 146;
  let s = '<svg viewBox="0 0 320 320" class="wheel-svg" aria-hidden="true">';
  s += '<circle cx="160" cy="160" r="158" fill="#1a1410"/>';
  for (let k = 0; k < 16; k++) {
    const p = polarXY(cx, cy, 154, k * 22.5 + 11.25);
    s += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.3" fill="${k % 2 ? '#ffd77a' : '#f06135'}"/>`;
  }
  s += '<circle cx="160" cy="160" r="148" fill="#0f0c0a"/>';
  WHEEL_ITEMS.forEach((it, i) => {
    const p0 = polarXY(cx, cy, R, i * 45), p1 = polarXY(cx, cy, R, (i + 1) * 45);
    s += `<path d="M${cx} ${cy} L${p0[0].toFixed(2)} ${p0[1].toFixed(2)} A${R} ${R} 0 0 1 ${p1[0].toFixed(2)} ${p1[1].toFixed(2)} Z" fill="${it.color}" stroke="#17110d" stroke-width="2.5" stroke-linejoin="round"/>`;
  });
  WHEEL_ITEMS.forEach((it, i) => {
    const a = (i + 0.5) * 45;
    const flip = a > 180;
    const rot = flip ? a + 90 : a - 90;
    const tx = flip ? -88 : 88;
    s += `<g transform="translate(${cx},${cy}) rotate(${rot})" pointer-events="none"><text x="${tx}" y="-5" text-anchor="middle" font-size="18.5" font-weight="900" fill="${it.text}" font-family="PingFang SC, Microsoft YaHei, sans-serif"><tspan x="${tx}" dy="0">${esc(it.lines[0])}</tspan><tspan x="${tx}" dy="21">${esc(it.lines[1])}</tspan></text></g>`;
  });
  s += '<circle cx="160" cy="160" r="42" fill="#17110d"/><circle cx="160" cy="160" r="39" fill="none" stroke="#e0a938" stroke-width="2" stroke-dasharray="4 5"/>';
  s += '<text x="160" y="169" text-anchor="middle" font-size="30" font-weight="900" fill="#ffd16a" font-family="PingFang SC, Microsoft YaHei, sans-serif">酒</text>';
  s += '</svg>';
  return s;
}
const wheelUI = {
  active(g) {
    if (g.phase === 'ready') return [g.turn];
    if (g.phase === 'spinning') return [g.spin.by];
    if (g.phase === 'pick') return [g.pick.by];
    if (g.result) return [g.result.who];
    return [];
  },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== g.phase) {
      if (g.phase === 'result' || g.phase === 'pick') Sfx.reveal();
      U.phase = g.phase;
    }
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const landed = g.phase === 'result' || g.phase === 'pick';
    const idx = g.phase === 'pick' ? g.pick.idx : (g.result ? g.result.idx : 0);
    const land = 360 * 5 - (idx + 0.5) * 45;
    let html = `<div class="wheel-stage">
      <div class="wheel-pointer"></div>
      <div class="wheel-rotor ${g.phase === 'spinning' ? 'fast' : ''} ${landed ? 'land' : ''}" style="--land:${land}deg">${wheelSvg()}</div>
    </div>`;
    if (g.phase === 'ready') {
      if (g.turn === me) html += `<div class="act-zone"><div class="az-title">🎡 轮到你了</div><button class="btn primary big wide" data-act="spin">转动命运转盘</button></div>`;
      else html += waitBox(`等 <b>${esc(nm(g.turn))}</b> 转动转盘…`);
    } else if (g.phase === 'spinning') {
      html += `<div class="wait-zone big">转盘飞速旋转中… 结果马上揭晓</div>`;
    } else if (g.phase === 'pick') {
      const pk = g.pick;
      html += `<div class="result-card tone-gold deal-in"><div class="rc-kicker">🎯 点将！</div><div class="rc-title">${esc(pk.label)}</div><div class="rc-sub">${esc(nm(pk.by))} 正在指定一位兄弟…</div></div>`;
      if (pk.by === me) html += `<div class="act-zone"><div class="az-title">选一位兄弟替你喝（不能选自己）：</div>${pickGrid(C, pk.targets, 'pickTarget')}</div>`;
      else html += waitBox(`等 <b>${esc(nm(pk.by))}</b> 点将…`);
    } else if (g.phase === 'result' && g.result) {
      const r = g.result;
      const tone = r.type === 'safe' ? 'safe' : (r.type === 'all' ? 'danger' : 'warn');
      html += `<div class="result-card tone-${tone} deal-in"><div class="rc-kicker">🎡 转盘结果</div><div class="rc-title">${esc(r.label)}</div><div class="rc-sub">${esc(r.detail)}</div>${r.targets.length ? `<div class="rc-targets">${r.targets.map((id) => C.chip(id, 'hit')).join('')}</div>` : ''}</div>
        <button class="btn gold big wide" data-act="next">继续 →</button>
        <div class="mini-note">下一位：${esc(nm(g.turn))}</div>`;
    }
    return html;
  }
};

// =====================================================================
// 2. 数字炸弹
// =====================================================================
const numberUI = {
  active(g) { return g.phase === 'play' ? [g.turn] : (g.last ? [g.last.by] : []); },
  onState(C) {
    const g = C.g, U = C.U;
    const key = g.round + ':' + g.turn + ':' + g.log.length;
    if (U.key !== key) { U.key = key; U.num = ''; }
    if (U.phase !== 'boom' && g.phase === 'boom') Sfx.bang();
    else if (U.phase === 'play' && g.phase === 'play' && U.turn !== g.turn) Sfx.click();
    U.phase = g.phase; U.turn = g.turn;
  },
  ui(C, act, el) {
    if (act !== 'nb-key') return false;
    const U = C.U; const k = el.dataset.k;
    if (k === 'C') U.num = '';
    else if (k === 'B') U.num = (U.num || '').slice(0, -1);
    else if ((U.num || '').length < 3) {
      const nv = (U.num === '0' ? '' : (U.num || '')) + k;
      if (Number(nv) <= 100) U.num = nv;
    }
    C.rerender();
    return true;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const lo = g.lo + 1, hi = g.hi - 1;
    let html = `<div class="nb-range panel">
      <div class="nb-bounds"><span class="nb-bound">${lo}</span><span class="nb-dash">—</span><span class="nb-bound">${hi}</span></div>
      <div class="nb-meta">安全区还剩 <b>${g.remain}</b> 个数字 · 炸弹就藏在里面</div>
    </div>`;
    if (g.log.length) {
      html += `<div class="nb-log">` + g.log.slice(-8).map((x) => {
        const cls = x.hit ? 'hit' : (x.dir === 'up' ? 'up' : 'down');
        const mark = x.hit ? '💥' : (x.dir === 'up' ? '↑' : '↓');
        return `<span class="nb-chip ${cls}">${esc(nm(x.by))} <b>${x.n}</b> ${mark}</span>`;
      }).join('') + `</div>`;
    }
    if (g.phase === 'play') {
      if (g.last && !g.last.hit) {
        html += `<div class="nb-last">${esc(nm(g.last.by))} 猜了 <b>${g.last.n}</b>：${g.last.dir === 'up' ? '炸弹更大 ↑' : '炸弹更小 ↓'}</div>`;
      }
      if (g.turn === me) {
        const num = C.U.num || '';
        const ok = num !== '' && Number(num) >= lo && Number(num) <= hi;
        const hint = num === '' ? `输入 ${lo}–${hi} 之间的整数` : (ok ? '就猜这个？' : (Number(num) <= g.lo || Number(num) >= g.hi) ? `必须落在 ${lo}–${hi} 内` : `请输入 ${lo}–${hi} 之间的整数`);
        html += `<div class="act-zone nb-act">
          <div class="az-title">💣 轮到你猜了</div>
          <div class="nb-display ${num === '' ? 'empty' : ''}">${num === '' ? '?' : esc(num)}</div>
          <div class="nb-hint ${ok ? 'ok' : ''}">${esc(hint)}</div>
          <div class="nb-keypad">
            ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => `<button class="nb-key" type="button" data-ui="nb-key" data-k="${k}">${k}</button>`).join('')}
            <button class="nb-key alt" type="button" data-ui="nb-key" data-k="C">清空</button>
            <button class="nb-key" type="button" data-ui="nb-key" data-k="0">0</button>
            <button class="nb-key alt" type="button" data-ui="nb-key" data-k="B">⌫</button>
          </div>
          <button class="btn primary big wide" data-act="guess" data-n="${esc(num)}" ${ok ? '' : 'disabled'}>就猜 ${num === '' ? '…' : esc(num)} ！</button>
        </div>`;
      } else {
        html += waitBox(`等 <b>${esc(nm(g.turn))}</b> 猜数字…`);
      }
    } else if (g.phase === 'boom') {
      html += `<div class="result-card tone-danger big-boom deal-in">
        <div class="boom-ic">💥</div>
        <div class="rc-title">BOOM！炸弹是 ${g.bomb}</div>
        <div class="rc-sub">${esc(nm(g.last.by))} 猜中了 ${g.bomb}，喝一口！</div>
      </div>
      <button class="btn gold big wide" data-act="restart">🔄 再来一局</button>`;
    }
    return html;
  }
};

// =====================================================================
// 3. 炸弹传递
// =====================================================================
const hotUI = {
  active(g) { return [g.turn]; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== 'boom' && g.phase === 'boom') Sfx.bang();
    else if (U.phase === 'running' && g.phase === 'running' && U.turn !== g.turn) { Sfx.dice(); Sfx.tick(); }
    else if (U.phase !== 'running' && g.phase === 'running') Sfx.pop();
    U.phase = g.phase; U.turn = g.turn;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const modeTxt = g.mode === 'spicy' ? '刺激 5–15 秒' : '标准 10–30 秒';
    if (g.phase === 'idle') {
      const modeRow = C.isHost
        ? `<div class="mode-row"><button class="seg-btn ${g.mode === 'normal' ? 'on' : ''}" data-act="setMode" data-mode="normal">标准 10–30 秒</button><button class="seg-btn ${g.mode === 'spicy' ? 'on' : ''}" data-act="setMode" data-mode="spicy">刺激 5–15 秒</button></div>`
        : `<div class="mode-row"><span class="mode-tag">模式：${modeTxt}</span></div>`;
      return `<div class="panel hot-hero">
        <div class="hot-bomb-idle">💣</div>
        <h3 class="hot-title">炸弹传递 · 联机版</h3>
        <p class="mini-note">点火后炸弹进入隐藏倒计时，轮到谁谁在自己手机上点「传给下一位」。倒计时归零时炸弹在谁手上，谁喝一口。</p>
        ${modeRow}
        ${C.isHost ? `<button class="btn danger big wide" data-act="start">🔥 点火开始</button>` : waitBox('等房主点火…')}
      </div>`;
    }
    if (g.phase === 'running') {
      const nx = nextP(C.room, g.turn, 1);
      return `<div class="panel hot-running">
        <div class="hot-bomb-live"><span class="hot-spark">✦</span><span class="hot-bomb-emoji">💣</span><span class="hot-spark s2">✦</span></div>
        <div class="hot-holder">炸弹在 <b style="color:${(C.P(g.turn) || {}).color || '#ffd16a'}">${esc(nm(g.turn))}</b> 手上！</div>
        <div class="hot-sub">已传递 ${g.passes} 次 · 没有倒计时，快传！</div>
        ${g.turn === me
          ? `<button class="btn danger big wide hot-pass" data-act="pass">传给下一位 👉 ${esc(nx ? nx.name : '')}</button>`
          : waitBox(`等 <b>${esc(nm(g.turn))}</b> 传给下一位…`)}
        ${C.isHost ? `<button class="link-btn" data-act="reset">收起炸弹（重来）</button>` : ''}
      </div>`;
    }
    return `<div class="result-card tone-danger deal-in">
        <div class="boom-ic">💥</div>
        <div class="rc-title">炸了！</div>
        <div class="rc-sub">${esc(nm(g.turn))} 手上爆炸，喝一口！</div>
        <div class="rc-sub small">这一轮传递了 ${g.passes} 次</div>
      </div>
      ${C.isHost
        ? `<div class="btn-row two"><button class="btn primary big" data-act="again">再来一轮</button><button class="btn ghost big" data-act="reset">收起</button></div>`
        : waitBox('等房主再来一轮或收起…')}`;
  }
};

// =====================================================================
// 4. 骰子 789
// =====================================================================
const dice789UI = {
  active(g) { return [g.turn]; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== g.phase) {
      if (g.phase === 'rolling') Sfx.dice();
      else if (g.phase === 'pick') Sfx.reveal();
      else if (g.phase === 'result' && g.outcome) {
        if (g.outcome.type === 'drink' || g.outcome.type === 'pick') Sfx.lose(); else Sfx.reveal();
      }
      U.phase = g.phase;
    }
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const nx = nextP(C.room, g.turn, 1);
    if (g.phase === 'ready') {
      return `<div class="panel d789-idle">
        <div class="d789-tip">摇两粒骰子：<b>7</b> 加酒 · <b>8</b> 半杯 · <b>9</b> 一杯 · <b>对子点将</b>（双 1 一杯 / 其他对子半杯）</div>
        ${g.turn === me
          ? cupStage({ state: 'idle', caption: '🎲 轮到你了', btn: SHAKE_BTN, hint: '点红色「摇」按钮，摇两粒骰子' })
          : cupStage({ state: 'idle', caption: `等 <b>${esc(nm(g.turn))}</b> 摇骰子…` })}
      </div>`;
    }
    if (g.phase === 'rolling') {
      return `<div class="panel d789-idle">${cupStage({ state: 'shaking', caption: `${esc(nm(g.turn))} 的骰子飞舞中…`, hint: '骰盅摇一摇，马上揭晓' })}</div>`;
    }
    const o = g.outcome || {};
    const diceRow = `<div class="dice-row">${(g.dice || []).map((d) => dieHtml(d, 'die-lg')).join('')}</div>`;
    const cupLifted = cupStage({ state: 'lifted', inner: diceRow });
    if (g.phase === 'pick') {
      const targets = C.room.players.filter((p) => p.id !== g.turn).map((p) => p.id);
      return `<div class="panel d789-res">
        ${cupLifted}
        <div class="result-card tone-gold"><div class="rc-kicker">🎯 ${esc(o.title || '')}</div><div class="rc-sub">${esc(o.desc || '')}</div></div>
        ${g.turn === me ? `<div class="act-zone"><div class="az-title">选一位兄弟（不能选自己）：</div>${pickGrid(C, targets, 'pickTarget')}</div>` : waitBox(`等 <b>${esc(nm(g.turn))}</b> 点将…`)}
      </div>`;
    }
    return `<div class="panel d789-res">
      ${cupLifted}
      <div class="result-card tone-${o.tone || 'safe'} deal-in">
        <div class="rc-title">${esc(o.title || '')}</div>
        <div class="rc-sub">${esc(o.desc || '')}</div>
        ${o.target ? `<div class="rc-targets">${C.chip(o.target, 'hit')}</div>` : ''}
      </div>
      <button class="btn gold big wide" data-act="next">下一位 →</button>
      <div class="mini-note">下一位：${esc(nx ? nx.name : '')} · 第 ${g.round + 1} 轮</div>
    </div>`;
  }
};

// =====================================================================
// 5. 俄罗斯轮盘
// =====================================================================
function cylSvg(g) {
  const cx = 110, cy = 110;
  const showBullets = g.phase === 'bang' && Array.isArray(g.chambers);
  let s = '<svg viewBox="0 0 220 220" class="cyl-svg" aria-hidden="true">';
  s += '<circle cx="110" cy="110" r="104" fill="#221c18" stroke="#3a2e24" stroke-width="6"/>';
  s += '<circle cx="110" cy="110" r="92" fill="none" stroke="rgba(244,226,196,.12)" stroke-width="2"/>';
  for (let k = 0; k < 6; k++) {
    const p = polarXY(cx, cy, 58, k * 60);
    let cls = 'ch';
    if (showBullets) {
      if (g.chambers[k]) cls += ' live';
      if (k === g.fired) cls += ' fired';
    }
    s += `<circle class="${cls}" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="21" fill="${showBullets && g.chambers[k] ? '#e24b2c' : '#120e0b'}" stroke="${showBullets && g.chambers[k] ? '#ffb199' : 'rgba(244,226,196,.25)'}" stroke-width="2.5"/>`;
    if (showBullets && g.chambers[k]) {
      s += `<text x="${p[0].toFixed(1)}" y="${(p[1] + 6).toFixed(1)}" text-anchor="middle" font-size="20" fill="#fff3df">●</text>`;
    }
  }
  s += '<circle cx="110" cy="110" r="22" fill="#17110d" stroke="#e0a938" stroke-width="3"/>';
  s += '<circle cx="110" cy="110" r="7" fill="#e0a938"/>';
  s += '</svg>';
  return s;
}
const revolverUI = {
  active(g) { return g.phase === 'spinning' ? [g.spin.by] : [g.turn]; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== g.phase) {
      if (g.phase === 'spinning') Sfx.tick();
      else if (g.phase === 'bang') Sfx.bang();
      else if (U.phase === 'spinning' && g.phase === 'ready') Sfx.click();
      U.phase = g.phase;
    }
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const fresh = g.idx === 0 && !g.chambers;
    const canSet = fresh && (g.turn === me || C.isHost);
    const bulletsRow = canSet
      ? `<div class="mode-row"><span class="mode-tag">装弹：</span>${[1, 2, 3].map((n) => `<button class="seg-btn ${g.bullets === n ? 'on' : ''}" data-act="setBullets" data-n="${n}">${n} 发</button>`).join('')}</div>`
      : `<div class="rev-pills"><span class="pill">🔴 ${g.bullets} 发子弹</span><span class="pill">空枪 ${g.idx} 次</span></div>`;
    let body = '';
    if (g.phase === 'ready') {
      if (g.last && g.last.type === 'empty') body += `<div class="nb-last">咔哒！<b>${esc(nm(g.last.who))}</b> 空枪，虚惊一场</div>`;
      if (g.turn === me) body += `<div class="act-zone"><div class="az-title">😨 轮到你了，敢扣吗？</div><button class="btn danger big wide" data-act="trigger">扣扳机</button></div>`;
      else body += waitBox(`等 <b>${esc(nm(g.turn))}</b> 扣扳机…`);
    } else if (g.phase === 'spinning') {
      body += `<div class="wait-zone big">屏住呼吸… ${esc(nm(g.spin.by))} 正在扣扳机</div>`;
    } else if (g.phase === 'bang') {
      body += `<div class="result-card tone-danger deal-in"><div class="boom-ic">💥</div><div class="rc-title">砰！！</div><div class="rc-sub">${esc(nm(g.last.who))} 中弹，喝一杯！</div></div>
        <button class="btn gold big wide" data-act="restart">🔄 重新装弹（${esc(nm(g.last.who))} 先手）</button>`;
    }
    return `<div class="panel rev-panel">
      <div class="cyl-wrap"><div class="cyl-rot ${g.phase === 'spinning' ? 'spinning' : ''}">${cylSvg(g)}</div><div class="cyl-muzzle"></div></div>
      ${bulletsRow}
      ${body}
    </div>`;
  }
};

// =====================================================================
// 6. 猜拳擂台
// =====================================================================
const rpsUI = {
  active(g) { return g.queue && g.queue.length ? [g.champ, g.queue[0]] : [g.champ]; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== 'reveal' && g.phase === 'reveal' && g.result) {
      if (g.result.type === 'tie') Sfx.pop();
      else if (g.result.loser === C.you.id) Sfx.lose();
      else Sfx.win();
    } else if (U.phase === 'pick' && g.phase === 'pick' && U.champPicked !== g.champPicked) {
      Sfx.click();
    }
    U.phase = g.phase; U.champPicked = g.champPicked;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const chal = g.challenger;
    const revealed = g.phase === 'reveal' && g.result;
    const side = (id, isChamp) => {
      const p = C.P(id) || { color: '#888', name: '?' };
      const picked = isChamp ? g.champPicked : g.chalPicked;
      let slot;
      if (revealed) {
        slot = `<div class="rps-hand deal-in">${handEmoji(isChamp ? g.result.champHand : g.result.chalHand)}</div>`;
      } else if (picked) {
        slot = `<div class="rps-lock on">已暗选 ✅</div>`;
      } else {
        slot = `<div class="rps-lock">${isChamp ? '思考中…' : (g.champPicked ? '出拳中…' : '等待中…')}</div>`;
      }
      return `<div class="rps-side ${id === me ? 'me' : ''}">
        ${isChamp ? '<div class="crown">👑</div>' : ''}
        <span class="pav lg" style="background:${p.color}">${esc(firstChar(p.name))}</span>
        <div class="rps-name">${esc(p.name)}</div>
        <div class="rps-role">${isChamp ? '擂主 · 连庄 ' + g.streak : '挑战者'}</div>
        ${slot}
      </div>`;
    };
    let html = `<div class="panel rps-panel">
      <div class="round-pill">第 ${g.roundNo} 轮</div>
      <div class="rps-arena">${side(g.champ, true)}<div class="rps-vs">VS</div>${side(chal, false)}</div>`;
    if (!revealed) {
      if (g.yourStep === 'champ') {
        html += `<div class="act-zone"><div class="az-title">你是擂主，先暗选一拳</div><div class="az-sub">挑战者看不到你选什么，选完他才出拳</div>
          <div class="hand-row">${['rock', 'scissors', 'paper'].map((h) => `<button class="hand-btn" data-act="pick" data-hand="${h}"><span class="hand-emoji">${handEmoji(h)}</span><span>${handLabel(h)}</span></button>`).join('')}</div></div>`;
      } else if (g.yourStep === 'chal') {
        html += `<div class="act-zone"><div class="az-title">擂主已暗选，轮到你出拳</div><div class="az-sub">你选完立即同时揭晓</div>
          <div class="hand-row">${['rock', 'scissors', 'paper'].map((h) => `<button class="hand-btn" data-act="pick" data-hand="${h}"><span class="hand-emoji">${handEmoji(h)}</span><span>${handLabel(h)}</span></button>`).join('')}</div></div>`;
      } else if (g.yourPick) {
        html += `<div class="act-zone done"><div class="az-title">你已出拳（已锁定，别告诉别人）</div><div class="your-pick">${handEmoji(g.yourPick)} ${handLabel(g.yourPick)}</div><div class="az-sub">等挑战者出拳…</div></div>`;
      } else {
        const t = g.champPicked ? `等挑战者 <b>${esc(nm(chal))}</b> 出拳…` : `等擂主 <b>${esc(nm(g.champ))}</b> 暗选，再轮到挑战者…`;
        html += waitBox(t);
      }
    } else {
      const r = g.result;
      let card = '';
      if (r.type === 'tie') card = `<div class="result-card tone-gold deal-in"><div class="rc-title">平局！</div><div class="rc-sub">重猜，不罚酒。</div></div>`;
      else if (r.type === 'champ') card = `<div class="result-card tone-warn deal-in"><div class="rc-title">👑 擂主守擂成功！</div><div class="rc-sub">挑战者 ${esc(nm(r.challenger))} 喝半杯，排到队尾。</div></div>`;
      else card = `<div class="result-card tone-gold deal-in"><div class="rc-title">🎉 新擂主上位！</div><div class="rc-sub">${esc(nm(r.challenger))} 挑战成功；老擂主 ${esc(nm(r.champ))} 喝半杯，排到队尾。</div></div>`;
      html += card + `<button class="btn gold big wide" data-act="next">下一轮 →</button>`;
    }
    html += `</div>`;
    if (g.queue.length > 1) {
      html += `<div class="queue-row"><span class="qr-label">排队挑战：</span>${g.queue.slice(1).map((id) => C.chip(id)).join('')}</div>`;
    } else {
      html += `<div class="queue-row"><span class="qr-label">排队挑战：暂时没人了</span></div>`;
    }
    return html;
  }
};

// =====================================================================
// 7. 我有你没有
// =====================================================================
const neverUI = {
  active(g) { return [g.turn]; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== 'reveal' && g.phase === 'reveal') {
      if (g.result && g.result.none) Sfx.lose(); else Sfx.reveal();
    }
    U.phase = g.phase;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const others = C.room.players.filter((p) => p.id !== g.turn).map((p) => p.id);
    const answered = g.answered || [];
    const nx = nextP(C.room, g.turn, 1);
    const chips = others.map((id) => {
      const p = C.P(id); if (!p) return '';
      const done = answered.includes(id);
      return `<span class="ans-chip ${done ? 'on' : ''}">${C.av(id)}<span>${esc(p.name)}</span><span class="ans-mark">${done ? '✓' : '…'}</span></span>`;
    }).join('');
    let html = `<div class="never-card deal-in">
      <div class="nc-tag">我有你没有 · ${esc(g.card.c)} · 第 ${g.round} 题</div>
      <div class="nc-text">${esc(g.card.t)}</div>
      <div class="nc-drawer">${C.chip(g.turn)} 抽到，请大声念出来</div>
    </div>`;
    if (g.phase === 'ask') {
      html += `<div class="ans-row">${chips}</div>`;
      if (g.turn === me) {
        html += `<div class="act-zone"><div class="az-title">🗣️ 轮到 ${esc(nm(g.turn))}（你）抽卡</div><div class="az-sub">大声念出来，等兄弟们回答：${answered.length}/${g.total} 已作答</div>${C.isHost ? `<button class="btn ghost" data-act="forceReveal">不等了，提前揭晓</button>` : ''}</div>`;
      } else if (g.myAnswer === null) {
        html += `<div class="act-zone"><div class="az-title">你做过这件事吗？</div>
          <div class="btn-row two"><button class="btn primary big" data-act="answer" data-did="1">做过 🙋</button><button class="btn ghost big" data-act="answer" data-did="0">没做过 🙅</button></div>
          <div class="az-sub">诚实点，兄弟们盯着呢</div></div>`;
      } else {
        html += `<div class="act-zone done"><div class="az-title">你选了：${g.myAnswer ? '做过 🙋' : '没做过 🙅'}</div><div class="az-sub">已保密，等其他人回答…（${answered.length}/${g.total}）</div>${C.isHost ? `<button class="btn ghost" data-act="forceReveal">不等了，提前揭晓</button>` : ''}</div>`;
      }
    } else if (g.phase === 'reveal' && g.result) {
      const r = g.result;
      if (r.none) {
        html += `<div class="result-card tone-gold deal-in"><div class="rc-kicker">全场都没做过</div><div class="rc-title">${esc(nm(g.turn))} 抽卡自罚一口！</div><div class="rc-targets">${C.chip(g.turn, 'hit')}</div></div>`;
      } else {
        html += `<div class="result-card tone-warn deal-in"><div class="rc-kicker">做过的兄弟喝一口！</div><div class="rc-title">共 ${r.ids.length} 位勇士</div><div class="rc-targets">${r.ids.map((id) => C.chip(id, 'hit')).join('')}</div></div>`;
      }
      html += `<button class="btn gold big wide" data-act="next">下一题（${esc(nx ? nx.name : '')} 抽）→</button>`;
    }
    return html;
  }
};

// =====================================================================
// 8. 真心话大冒险
// =====================================================================
const truthUI = {
  active(g) { return [g.turn]; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== 'show' && g.phase === 'show') Sfx.reveal();
    else if (U.phase === 'show' && g.phase === 'pick' && g.last) { if (g.last.ok) Sfx.win(); else Sfx.lose(); }
    U.phase = g.phase;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const p = C.P(g.turn) || { color: '#888', name: '?' };
    let html = `<div class="truth-head panel"><span class="pav lg" style="background:${p.color}">${esc(firstChar(p.name))}</span>
      <div><div class="th-name">${esc(p.name)} 的回合</div><div class="th-sub">第 ${g.round} 回合 · ${g.turn === me ? '是你！' : '看他的表现'}</div></div></div>`;
    if (g.phase === 'pick') {
      if (g.turn === me) {
        html += `<div class="act-zone"><div class="az-title">选一个吧</div>
          <div class="td-opts">
            <button class="td-opt truth" data-act="draw" data-kind="truth"><span class="td-opt-ic">🫢</span><span class="td-opt-t">真心话</span><span class="td-opt-d">抽一张题，如实回答 · 剩 ${g.deckCounts.truth}</span></button>
            <button class="td-opt dare" data-act="draw" data-kind="dare"><span class="td-opt-ic">🔥</span><span class="td-opt-t">大冒险</span><span class="td-opt-d">抽一个挑战，现场完成 · 剩 ${g.deckCounts.dare}</span></button>
            <button class="td-opt random" data-act="draw" data-kind="random"><span class="td-opt-ic">🎲</span><span class="td-opt-t">随机抽</span><span class="td-opt-d">交给命运决定</span></button>
          </div></div>`;
      } else {
        html += waitBox(`等 <b>${esc(nm(g.turn))}</b> 选真心话还是大冒险…`);
      }
    } else if (g.phase === 'show' && g.card) {
      html += `<div class="td-card ${g.card.kind} deal-in"><div class="td-kind">${g.card.kind === 'truth' ? '🫢 真心话' : '🔥 大冒险'}</div><div class="td-text">${esc(g.card.text)}</div><div class="td-by">${esc(nm(g.turn))} 请大声念出来</div></div>`;
      if (g.turn === me) {
        html += `<div class="btn-row"><button class="btn primary big" data-act="ok">✅ 完成了</button><button class="btn ghost big" data-act="surrender">🍺 认怂喝一口</button></div>
          <div class="mini-note">做不到、不想答就认怂，喝一口也算过关</div>`;
      } else {
        html += waitBox(`等 <b>${esc(nm(g.turn))}</b> 完成或认怂…`);
      }
    }
    if (g.last) {
      html += `<div class="last-strip">上一回合：${esc(nm(g.last.who))} · ${g.last.kind === 'truth' ? '真心话' : '大冒险'} · ${g.last.ok ? '✅ 完成' : '🍺 认怂 +1'}</div>`;
    }
    return html;
  }
};

// =====================================================================
// 9. 谁是卧底
// =====================================================================
const UC_STEPS = ['看词', '描述', '投票', '揭晓', '结算'];
function ucStepIndex(phase) {
  return { deal: 0, discuss: 1, vote: 2, reveal: 3, final: 4 }[phase] || 0;
}
const ucUI = {
  ui(C, act) {
    if (act === 'ucPeek') { C.U.peek = !C.U.peek; C.rerender(); return true; }
    return false;
  },
  active(g) {
    if (g.phase === 'vote') return g.alive.slice();
    if (g.phase === 'reveal' && g.eliminated) return [g.eliminated.id];
    if (g.phase === 'final') return (g.losers || []).slice();
    return [];
  },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== g.phase) {
      if (g.phase === 'final') { Sfx.win(); C.confetti(); }
      else if (g.phase === 'reveal') Sfx.lose();
      else if (g.phase === 'vote') Sfx.pop();
      else if (g.phase === 'discuss') Sfx.reveal();
      U.phase = g.phase;
      U.peek = false;
      if (C.sheet && C.sheet.type === 'ucVote') C.closeSheet();
    }
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const step = ucStepIndex(g.phase);
    let html = aiBar('AI 主持', g.ai);
    html += `<div class="uc-steps">` + UC_STEPS.map((s, i) => `<div class="uc-step ${i === step ? 'on' : ''} ${i < step ? 'done' : ''}"><span class="us-dot">${i < step ? '✓' : i + 1}</span><span>${s}</span></div>`).join('') + `</div>`;
    const roleTxt = (r) => (r === 'spy' ? '卧底' : '平民');
    const lastElimHtml = g.lastElim ? `<div class="uc-last">上一轮出局：${C.chip(g.lastElim.id)} 身份 <b class="role-${g.lastElim.role}">${roleTxt(g.lastElim.role)}</b></div>` : '';
    const logHtml = g.voteLog && g.voteLog.length
      ? `<div class="log-list">${g.voteLog.map((v) => `<div class="log-item"><span>第 ${v.round} 轮</span><b>${esc(v.name)}</b><span class="role-${v.role}">${roleTxt(v.role)}</span><span>${v.votes} 票出局</span></div>`).join('')}</div>`
      : '';

    if (g.phase === 'deal') {
      if (!g.yourWord) {
        html += `<div class="panel uc-secret"><div class="uc-eye">🤫</div><div class="uc-sec-title">私密看词</div><div class="uc-sec-sub">用手挡一下屏幕，别让旁边兄弟瞄到</div>
          <button class="btn primary big wide" data-act="revealWord">点我查看我的词</button>
          <div class="uc-prog">已看词 ${g.readyCount}/${g.alive.length} · 全部看完 AI 主持自动开始发言</div>
          ${C.isHost ? `<button class="link-btn" data-act="skipDeal">不等了，直接开始描述</button>` : ''}</div>`;
      } else {
        html += `<div class="uc-word-card deal-in"><div class="uc-wc-label">🤫 你的词是</div><div class="uc-wc-word">${esc(g.yourWord)}</div><div class="uc-wc-note">记住它，别让别人看到。卧底自己也不知道自己是卧底。</div></div>
          <div class="uc-prog">已看词 ${g.readyCount}/${g.alive.length} · 等其他人看完，全部看完 AI 主持自动开始…</div>
          ${C.isHost ? `<button class="btn ghost wide" data-act="skipDeal">不等了，直接开始描述</button>` : ''}`;
      }
      return html;
    }

    if (g.phase === 'final') {
      const w = g.winner;
      html += `<div class="uc-winner ${w} deal-in"><div class="uw-kicker">${w === 'civil' ? '🎉 平民胜利！' : '🕵️ 卧底胜利！'}</div>
        <div class="uw-sub">${w === 'civil' ? '所有卧底都被揪出来了，演技还得练。全体卧底各喝一口！' : '卧底撑到了最后！全体平民各喝一口！'}</div>
        <div class="uw-losers">喝一口：${(g.losers || []).map((id) => C.chip(id, 'hit')).join('')}</div></div>`;
      html += `<div class="uc-words"><div class="uw-cell civil"><span>平民词</span><b>${esc(g.words.civil)}</b></div><div class="uw-cell spy"><span>卧底词</span><b>${esc(g.words.spy)}</b></div></div>`;
      html += `<div class="uc-roles">${C.room.players.map((p) => {
        const isSpy = g.roles[p.id] === 'spy';
        const dead = !g.alive.includes(p.id);
        const vr = g.voteLog.find((v) => v.id === p.id);
        return `<div class="uc-role-row ${isSpy ? 'spy' : 'civ'} ${dead ? 'dead' : ''}">${C.av(p.id)}<span class="ur-name">${esc(p.name)}${p.id === me ? '（我）' : ''}</span><span class="ur-role">${isSpy ? '卧底' : '平民'}</span><span class="ur-state">${dead ? '第 ' + (vr ? vr.round : '?') + ' 轮出局' : '存活'}</span></div>`;
      }).join('')}</div>`;
      html += logHtml;
      html += C.isHost
        ? `<div class="btn-row"><button class="btn primary big" data-act="restart">🔄 再来一局（换词）</button><button class="btn ghost big" data-ui="askEndGame">结束回大厅</button></div><div class="mini-note">本局共 ${g.spyCount} 名卧底</div>`
        : waitBox('等房主再来一局或结束本局…');
      return html;
    }

    // 通用：词条偷看
    const peek = C.U.peek
      ? `<div class="uc-word-mini" data-ui="ucPeek"><span>你的词：<b>${esc(g.yourWord || '—')}</b></span><span class="peek-hide">收起 🙈</span></div>`
      : `<button class="peek-btn" data-ui="ucPeek">🙈 点一下偷看我的词</button>`;

    if (g.phase === 'discuss') {
      html += peek;
      html += lastElimHtml;
      html += `<div class="panel"><div class="p-title">🗣️ 发言顺序 · 第 ${g.round} 轮</div>
        <ol class="uc-order">${g.order.map((id) => `<li class="${id === me ? 'me' : ''}">${C.av(id)}<span class="uo-name">${esc(nm(id))}</span>${id === me ? '<span class="tag me">我</span>' : ''}</li>`).join('')}</ol>
        <p class="mini-note">每人一句话描述自己的词：不能说出词本身，也不能太直白。AI 主持倒计时结束会自动开始投票。</p></div>`;
      html += `<button class="btn primary big wide" data-act="toVote">全部发言完毕，开始投票 →</button>`;
      html += `<p class="mini-note">任意玩家都可以提前结束发言；不点的话，AI 主持到点也会自动开投票。</p>`;
      html += logHtml;
      return html;
    }

    if (g.phase === 'vote') {
      html += peek;
      if (g.notice) html += `<div class="uc-notice">⚖️ ${esc(g.notice)}</div>`;
      const prog = `<div class="uc-prog">已投票 ${g.votesIn}/${g.totalVoters}（投票内容保密）· 全部投完或 AI 主持倒计时结束自动计票</div>`;
      if (!g.youAlive) {
        html += waitBox('你已经出局，安静看戏…') + prog;
      } else if (g.myVote) {
        html += `<div class="act-zone done"><div class="az-title">🗳️ 你已投票给 <b>${esc(nm(g.myVote))}</b></div><div class="az-sub">已保密，不能改票 · 等其他人投票…</div></div>` + prog;
      } else {
        const targets = g.alive.filter((id) => id !== me);
        html += `<div class="act-zone"><div class="az-title">🗳️ 秘密投票：淘汰谁？</div><div class="az-sub">点选后还要确认一次；投出后不能改票，票数最多者出局</div>${pickGrid(C, targets, 'askVote')}</div>` + prog;
      }
      if (C.isHost && g.votesIn > 0 && g.votesIn < g.totalVoters) {
        html += `<button class="btn ghost wide" data-act="forceTally">房主代拍：不等了，按已投票数计票</button>`;
      } else if (g.votesIn >= g.totalVoters) {
        html += `<div class="mini-note">全部投完会自动计票</div>`;
      }
      html += lastElimHtml + logHtml;
      return html;
    }

    if (g.phase === 'reveal' && g.eliminated) {
      const e = g.eliminated;
      html += `<div class="uc-elim role-${e.role} deal-in">
        <div class="ue-kicker">第 ${e.round} 轮出局</div>
        <div class="ue-name">${esc(nm(e.id))}</div>
        <div class="ue-role">${e.role === 'spy' ? '🕵️ 卧底' : '🙂 平民'}</div>
        <div class="ue-votes">以 ${e.votes} 票被投出</div>
      </div>`;
      html += `<div class="uc-alive">还在场：${g.alive.map((id) => C.chip(id)).join('')}</div>`;
      html += `<button class="btn primary big wide" data-act="continue">继续描述 → 第 ${g.round + 1} 轮</button>`;
      html += `<p class="mini-note">AI 主持马上自动进入下一轮；任意玩家也可以点按钮立即继续。</p>`;
      html += logHtml;
      return html;
    }
    return html;
  }
};

// =====================================================================
// 10. 大话骰
// =====================================================================
function liarValid(g, q, f) {
  if (!Number.isInteger(q) || !Number.isInteger(f)) return false;
  if (q < g.minQ || q > g.maxQ) return false;
  if (!g.faces.includes(f)) return false;
  const b = g.bid;
  if (b) {
    if (q < b.q) return false;
    if (q === b.q && f <= b.f) return false;
  }
  return true;
}
function liarMinRaise(g) {
  const b = g.bid;
  if (!b) return { q: g.minQ, f: g.faces[0] };
  const bigger = g.faces.find((f) => f > b.f);
  if (bigger !== undefined) return { q: b.q, f: bigger };
  if (b.q < g.maxQ) return { q: b.q + 1, f: g.faces[0] };
  return null; // 已叫到顶，只能开
}
const liarUI = {
  active(g) {
    if (g.phase === 'bid' && g.current) return [g.current];
    if (g.phase === 'reveal' && g.loser) return [g.loser];
    return [];
  },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== g.phase) {
      if (g.phase === 'roll') Sfx.dice();
      else if (g.phase === 'bid') Sfx.pop();
      else if (g.phase === 'reveal') Sfx.reveal();
      U.phase = g.phase;
      U.hideDice = false;
      U.bid = null;
    }
    // 骰盅：服务端一收到 roll 就返回点数，这里补一段本地的摇盅动画（约 0.95 秒）再揭盅亮出自己的骰子
    if (g.phase === 'roll') {
      if (U.cupRound !== g.round) {
        // 新的一轮摇骰（或刚进入摇骰阶段）：已经摇过的（例如刷新重连）直接揭盅，不再摇一遍
        U.cupRound = g.round;
        U.wasRolled = !!g.yourRolled;
        U.cup = g.yourRolled ? 'lifted' : 'idle';
      }
      if (!g.yourRolled) {
        U.wasRolled = false;
        U.cup = 'idle';
      } else if (!U.wasRolled) {
        U.wasRolled = true;
        U.cup = 'shaking';
        Sfx.dice();
        if (U.cupTimer) clearTimeout(U.cupTimer);
        U.cupTimer = setTimeout(() => {
          U.cupTimer = null;
          if (U.cup === 'shaking') { U.cup = 'lifted'; Sfx.reveal(); C.rerender(); }
        }, 950);
        C.rerender();
      }
    } else if (U.cupTimer) {
      clearTimeout(U.cupTimer);
      U.cupTimer = null;
    }
    if (C.sheet && C.sheet.type === 'bid' && (g.phase !== 'bid' || g.current !== C.you.id)) C.closeSheet();
    if (C.sheet && C.sheet.type === 'askOpen' && g.phase !== 'bid') C.closeSheet();
  },
  ui(C, act, el) {
    const g = C.g, U = C.U;
    if (act === 'toggleHideDice') { U.hideDice = !U.hideDice; C.rerender(); return true; }
    if (act === 'openBid') {
      const d = liarMinRaise(g);
      if (!d) { C.toast('已经叫到顶了，只能开！'); return true; }
      U.bid = d;
      C.openSheet({ type: 'bid' });
      return true;
    }
    if (act === 'bidQ') {
      const d = U.bid; if (!d) return true;
      const dir = Number(el.dataset.d);
      let q = d.q + dir;
      if (q < g.minQ) q = g.minQ;
      if (q > g.maxQ) q = g.maxQ;
      d.q = q;
      if (!liarValid(g, d.q, d.f)) {
        const ok = g.faces.find((f) => liarValid(g, d.q, f));
        if (ok !== undefined) d.f = ok;
      }
      C.renderSheet();
      return true;
    }
    if (act === 'bidF') {
      const d = U.bid; if (!d) return true;
      const f = Number(el.dataset.f);
      if (liarValid(g, d.q, f)) d.f = f;
      C.renderSheet();
      return true;
    }
    if (act === 'bidConfirm') {
      const d = U.bid; if (!d) return true;
      if (!liarValid(g, d.q, d.f)) { C.toast('这个叫法不合法'); return true; }
      C.closeSheet();
      C.sendAct('bid', { q: d.q, f: d.f });
      return true;
    }
    return false;
  },
  sheet(C) {
    const g = C.g, U = C.U, d = U.bid;
    if (!d) return `<div class="mini-note">没有可用的叫法</div>`;
    const dice = (g.yourDice || []);
    const b = g.bid;
    const maxed = !liarValid(g, d.q, d.f) && !liarMinRaise(g);
    let html = `<div class="bid-sheet">`;
    html += `<div class="bs-dice"><span class="bs-label">你的骰子</span><div class="dice-row sm">${dice.map((v) => dieHtml(v, 'die-sm')).join('')}</div></div>`;
    if (b) html += `<div class="bs-last">上一个叫法：<b>${b.q} 个 ${b.f}</b>（${esc(C.nm(b.by))}）</div>`;
    else html += `<div class="bs-last">还没人叫 · ${g.minQ} 个起叫，最多 ${g.maxQ} 个</div>`;
    html += `<div class="bs-row"><span class="bs-label">个数</span><div class="stepper"><button class="st-btn" data-ui="bidQ" data-d="-1" ${d.q <= g.minQ ? 'disabled' : ''}>−</button><span class="st-val">${d.q} 个</span><button class="st-btn" data-ui="bidQ" data-d="1" ${d.q >= g.maxQ ? 'disabled' : ''}>+</button></div></div>`;
    html += `<div class="bs-row"><span class="bs-label">点数</span><div class="face-row">${g.faces.map((f) => `<button class="face-btn ${d.f === f ? 'on' : ''}" data-ui="bidF" data-f="${f}" ${liarValid(g, d.q, f) ? '' : 'disabled'}>${f}</button>`).join('')}</div></div>`;
    html += `<div class="bs-preview ${liarValid(g, d.q, d.f) ? '' : 'bad'}">我叫：<b>${d.q} 个 ${d.f}</b>${g.wild ? ' <small>（1 当万能）</small>' : ''}</div>`;
    if (maxed) html += `<div class="bs-warn">已经叫到顶了，只能开！</div>`;
    else if (b && !liarValid(g, d.q, d.f)) html += `<div class="bs-warn">必须比上一个叫法更大</div>`;
    html += `<button class="btn primary big wide" data-ui="bidConfirm" ${liarValid(g, d.q, d.f) ? '' : 'disabled'}>确认叫骰</button>`;
    html += `</div>`;
    return html;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const n = C.room.players.length;
    if (g.phase === 'setup') {
      return `<div class="panel liar-setup">
        <div class="ls-title">🎲 大话骰 · ${n} 人 · 共 ${5 * n} 粒骰</div>
        <div class="ls-wild ${g.wild ? 'on' : ''}">
          <div><b>1 当万能</b><div class="mini-note">${g.wild ? '开启：1 可以当任意点数（只能叫 2–6）' : '关闭：1 只算 1（可以叫 1–6）'}</div></div>
          ${C.isHost ? `<button class="switch ${g.wild ? 'on' : ''}" data-act="toggleWild" aria-label="切换 1 当万能"><span></span></button>` : `<span class="tag ${g.wild ? 'gold' : ''}">${g.wild ? '开启' : '关闭'}</span>`}
        </div>
        <div class="ls-rules">起叫至少 <b>${g.minQ}</b> 个；之后个数更多，或个数相同点数更大；也可以直接「开」。<br>每人 5 粒骰子，各自在手机上摇骰、私密看自己的点数。</div>
        ${C.isHost ? `<button class="btn primary big wide" data-act="begin">开始摇骰</button>` : waitBox('等房主开始摇骰…')}
      </div>`;
    }
    const diceHtml = (vals, opts = {}) => {
      if (C.U.hideDice) return `<div class="dice-row ${opts.sm ? 'sm' : ''}">${vals.map(() => dieUnknown(opts.sm ? 'die-sm' : 'die-lg')).join('')}</div>`;
      return `<div class="dice-row ${opts.sm ? 'sm' : ''}">${vals.map((v) => dieHtml(v, opts.sm ? 'die-sm' : 'die-lg')).join('')}</div>`;
    };
    const yourDicePanel = (vals, note) => `<div class="your-dice"><div class="yd-head"><span>${note || '你的骰子（别给旁边看）'}</span><button class="link-btn" data-ui="toggleHideDice">${C.U.hideDice ? '👀 查看' : '🙈 遮住'}</button></div>${diceHtml(vals || [])}</div>`;

    if (g.phase === 'roll') {
      const rolled = g.rolledIds || [];
      const chips = C.room.players.map((p) => `<span class="ans-chip ${rolled.includes(p.id) ? 'on' : ''}">${C.av(p.id)}<span>${esc(p.name)}</span><span class="ans-mark">${rolled.includes(p.id) ? '✓' : '…'}</span></span>`).join('');
      let html = `<div class="panel liar-roll"><div class="ls-title">🔀 各自摇骰 · 已摇 ${g.rolledCount}/${n}</div><div class="roll-chips">${chips}</div>`;
      if (!g.yourRolled) {
        html += cupStage({ state: 'idle', caption: '🎲 轮到你了', btn: SHAKE_BTN, hint: '点红色「摇」按钮，摇你的 5 粒骰子（摇完私密看，别给旁边兄弟瞄到）' });
      } else if ((C.U.cup || 'lifted') === 'shaking') {
        html += cupStage({ state: 'shaking', caption: '🥁 骰盅摇起来了…', hint: '马上揭盅，别给旁边兄弟偷看' });
      } else {
        html += cupStage({ state: 'lifted', inner: yourDicePanel(g.yourDice, '🔓 已揭盅 · 你的骰子（别给旁边看）') });
        html += waitBox('已摇好，等其他人摇完…');
      }
      if (C.isHost && g.rolledCount < n) html += `<button class="link-btn" data-act="forceRoll">不等了，直接开始叫骰</button>`;
      html += `</div>`;
      return html;
    }
    if (g.phase === 'bid') {
      const b = g.bid;
      const curr = g.current;
      let html = yourDicePanel(g.yourDice);
      if (b) {
        html += `<div class="bid-now"><div class="bn-kicker">当前叫法</div><div class="bn-main"><b>${b.q}</b> 个 <b>${b.f}</b></div><div class="bn-by">${esc(nm(b.by))} 叫的 · ${g.wild ? '1 当万能' : '1 不算万能'}</div></div>`;
      } else {
        html += `<div class="bid-now empty"><div class="bn-kicker">还没人叫</div><div class="bn-by">${esc(nm(curr))} 先叫 · 至少 ${g.minQ} 个起叫</div></div>`;
      }
      if (curr === me) {
        html += `<div class="act-zone"><div class="az-title">📣 轮到你了</div>
          <div class="btn-row two">
            <button class="btn primary big" data-ui="openBid">叫骰</button>
            ${b ? `<button class="btn danger big" data-ui="askOpen">开！</button>` : ''}
          </div>
          <div class="az-sub">${b ? `开盅对象：${b.q} 个 ${b.f}（${esc(nm(b.by))} 叫的）` : '还没人叫，只能先叫；起叫至少 ' + g.minQ + ' 个'}</div></div>`;
      } else {
        html += waitBox(`等 <b>${esc(nm(curr))}</b> 叫骰或开盅…`);
      }
      if (g.history.length) {
        html += `<div class="bid-hist">${g.history.slice(-8).map((h) => `<span class="bh-item ${h.by === me ? 'me' : ''}">${esc(nm(h.by))}：${h.q} 个 ${h.f}</span>`).join('')}</div>`;
      }
      return html;
    }
    if (g.phase === 'reveal' && g.reveal) {
      const r = g.reveal;
      let html = `<div class="result-card tone-${r.enough ? 'gold' : 'warn'} deal-in">
        <div class="rc-kicker">🔓 开盅！${esc(nm(r.opener))} 开了 ${esc(nm(r.bid.by))}</div>
        <div class="liar-count">
          <div><span>叫法</span><b>${r.bid.q} 个 ${r.bid.f}</b><small>${esc(nm(r.bid.by))}</small></div>
          <div class="vs">VS</div>
          <div><span>实际</span><b>${r.actual} 个 ${r.bid.f}</b><small>${r.wild ? '1 当万能：' + r.bid.f + ' 与 1 都算' : '1 不算万能'}</small></div>
        </div>
        <div class="rc-title">${r.enough ? '够数！开盅的 ' + esc(nm(r.opener)) + ' 喝一口' : '不够数！叫骰的 ' + esc(nm(r.bid.by)) + ' 喝一口'}</div>
        <div class="rc-sub">被罚：<b>${esc(nm(r.loser))}</b> 喝一口</div>
      </div>`;
      html += `<div class="panel lr-reveal"><div class="p-title">全部骰子</div>${C.room.players.map((p) => {
        const ds = (r.dice && r.dice[p.id]) || [];
        return `<div class="lr-row ${p.id === r.loser ? 'loser' : ''}"><span class="lr-name">${C.av(p.id)}<span>${esc(p.name)}</span>${p.id === r.loser ? '<span class="tag red">喝</span>' : ''}</span><div class="dice-row sm">${ds.map((v) => dieHtml(v, 'die-sm' + (v === r.bid.f || (r.wild && v === 1) ? ' hi' : ''))).join('')}</div></div>`;
      }).join('')}
      <div class="ls-counts">${[1, 2, 3, 4, 5, 6].map((f) => `<span class="lc-chip ${f === r.bid.f ? 'on' : ''}">${f} 点 × ${r.faces[f]}</span>`).join('')}</div></div>`;
      html += `<button class="btn gold big wide" data-act="nextRound">下一局（${esc(nm(r.loser))} 先叫）→</button>`;
      return html;
    }
    return '';
  }
};

// =====================================================================
// 11. 陪酒扑克
// =====================================================================
function pokerTokens(C) {
  const g = C.g, nm = C.nm;
  const toks = [];
  if (g.buddy) toks.push(`<span class="tok buddy">🤝 陪酒员：${esc(nm(g.buddy))}</span>`);
  if (g.chain) toks.push(`<span class="tok chain">🔗 连坐：${esc(nm(g.chain.owner))} → ${esc(nm(g.chain.target))}</span>`);
  if (g.bathroom) toks.push(`<span class="tok bath">🚽 厕所所长：${esc(nm(g.bathroom))}</span>`);
  Object.keys(g.shields || {}).forEach((id) => { if (g.shields[id] > 0) toks.push(`<span class="tok shield">🛡 ${esc(nm(id))} × ${g.shields[id]}</span>`); });
  return `<div class="tokens-bar">${toks.length ? toks.join('') : '<span class="tok none">暂无特殊身份牌</span>'}</div>`;
}
const pokerUI = {
  active(g) { return [g.turn]; },
  onState(C) {
    const g = C.g, U = C.U;
    if (g.phase === 'show' && g.card) {
      const key = g.drawn + ':' + g.card.r + g.card.s;
      if (U.cardKey !== key) {
        U.cardKey = key;
        if (g.effect && (g.effect.type === 'self' || g.effect.type === 'all' || g.effect.type === 'pick')) Sfx.lose(); else Sfx.pop();
      }
    } else if (g.phase === 'idle') U.cardKey = '';
    U.phase = g.phase;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const nx = nextP(C.room, g.turn, 1);
    let html = pokerTokens(C);
    if (g.phase === 'idle') {
      html += `<div class="panel poker-idle">
        <div class="card-back"><span>?</span></div>
        ${g.turn === me
          ? `<div class="act-zone"><div class="az-title">🃏 轮到你抽牌</div><button class="btn primary big wide" data-act="draw">抽一张牌</button></div>`
          : waitBox(`等 <b>${esc(nm(g.turn))}</b> 抽牌…`)}
        <div class="mini-note">牌堆剩余 ${g.deckLeft} 张 · 已抽 ${g.drawn} 张</div>
      </div>`;
    } else if (g.phase === 'show' && g.card && g.effect) {
      const e = g.effect;
      const red = isRedCard(g.card);
      html += `<div class="poker-table">
        <div class="pcard-wrap deal-in">${cardHtml(g.card)}</div>
        <div class="pe-info"><div class="pe-name">${esc(e.name)}</div><div class="pe-short">${esc(nm(g.turn))} 抽到 ${esc(g.card.r)} · ${esc(e.short)}</div><div class="pe-desc">${esc(e.desc)}</div></div>
      </div>`;
      if (e.stage === 'pick') {
        const targets = C.room.players.filter((p) => p.id !== g.turn).map((p) => p.id);
        html += `<div class="act-zone"><div class="az-title">🎯 点将：选一位兄弟</div>${g.turn === me ? pickGrid(C, targets, 'pickTarget') : waitBox(`等 <b>${esc(nm(g.turn))}</b> 选人…`)}</div>`;
      } else if (e.stage === 'king') {
        html += `<div class="king-card deal-in"><div class="kc-head">👑 国王令 → <b>${esc(nm(e.target))}</b></div><div class="kc-dare">${esc(e.dare || '')}</div><div class="mini-note">由 ${esc(nm(g.turn))} 发布 · 做不到就喝一口</div>
          ${(me === g.turn || me === e.target)
            ? `<div class="btn-row two"><button class="btn primary big" data-act="kingResult" data-ok="1">✅ 完成了</button><button class="btn ghost big" data-act="kingResult" data-ok="0">🍺 认怂喝一口</button></div>`
            : waitBox(`等 <b>${esc(nm(e.target))}</b> 完成或认怂…`)}
        </div>`;
      } else if (e.stage === 'manual') {
        if (g.turn === me) {
          html += `<div class="act-zone"><div class="az-title">${e.canDrink ? '完成挑战，还是认怂？' : '这一步必须做'}</div>
            <div class="btn-row two">${e.canDrink
              ? `<button class="btn primary big" data-act="manualResult" data-ok="1">✅ 完成了</button><button class="btn ghost big" data-act="manualResult" data-ok="0">🍺 认怂喝一口</button>`
              : `<button class="btn primary big wide" data-act="manualResult" data-ok="1">✅ 加好了</button>`}</div></div>`;
        } else {
          html += waitBox(`等 <b>${esc(nm(g.turn))}</b> 处理…`);
        }
      } else if (e.done) {
        const tone = e.failed ? 'danger' : (e.type === 'all' || e.type === 'self' ? 'warn' : (e.type === 'pick' ? 'gold' : 'gold'));
        html += `<div class="result-card tone-${tone} deal-in"><div class="rc-kicker">${esc(e.rank)} · ${esc(e.name)}</div><div class="rc-title">${esc(e.resultText)}</div></div>
          <button class="btn gold big wide" data-act="next">下一位 →</button>
          <div class="mini-note">下一位：${esc(nx ? nx.name : '')}</div>`;
      }
      if (g.history && g.history.length) {
        html += `<div class="bid-hist">${g.history.slice(-6).map((h) => `<span class="bh-item">${esc(h.rank)} · ${esc(h.byName)}</span>`).join('')}</div>`;
      }
    } else {
      html += waitBox('同步中…');
    }
    return html;
  }
};

// =====================================================================
// =====================================================================
// 12. 女巫的毒药
// =====================================================================
const poisonUI = {
  active(g) { return g.phase === 'play' ? [g.turn] : []; },
  onState(C) {
    const g = C.g, U = C.U;
    const flips = g.slots.filter((s) => s.flipped).length;
    if (U.phase !== g.phase) {
      if (g.phase === 'play') Sfx.pop();
      else if (g.phase === 'over') Sfx.win();
      U.phase = g.phase; U.flips = flips;
    } else if (flips > (U.flips || 0)) {
      const last = g.log[g.log.length - 1];
      if (last && last.hit) Sfx.bang(); else Sfx.tick();
      U.flips = flips;
    }
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const card = (s, clickable) => {
      const mine = g.myPick === s.i;
      let cls = 'psn-card';
      if (s.flipped) cls += s.hit ? ' hit' : ' safe';
      else if (mine) cls += ' mined';
      if (clickable) cls += ' pickable';
      const inner = s.flipped
        ? `<span class="psn-r">${esc(s.rank)}</span><span class="psn-s">${s.hit ? '☠️' : '🍺'}</span>`
        : `<span class="psn-no">${s.i + 1}</span><span class="psn-s">${mine ? '🧪' : ''}</span>`;
      if (clickable) return `<button class="${cls}" data-act="${g.phase === 'setup' ? 'setPoison' : 'flip'}" data-slot="${s.i}">${inner}</button>`;
      return `<div class="${cls}">${inner}</div>`;
    };
    let html = `<div class="round-pill">第 ${g.round} 局</div>`;
    if (g.phase === 'setup') {
      html += `<div class="panel psn-setup">
        <div class="p-title">🧪 秘密下毒</div>
        <p class="mini-note">13 张暗牌，每人秘密选 1 张当自己的毒药（可以撞车）。选完还可以改，别让旁边兄弟偷看屏幕。</p>
        <div class="psn-grid">${g.slots.map((s) => card(s, true)).join('')}</div>
        <div class="psn-mine ${g.myPick === null ? 'empty' : ''}">${g.myPick === null ? '还没下毒，点一张牌' : `🧪 你的毒药：第 <b>${g.myPick + 1}</b> 格（点别的牌可以改）`}</div>
        <div class="uc-prog">已下毒 ${g.pickedCount}/${g.total}</div>
        ${C.isHost && g.pickedCount < g.total ? `<button class="link-btn" data-act="forceSetup">帮没选的兄弟随机下毒</button>` : ''}
      </div>`;
      return html;
    }
    const cup = `<div class="psn-cup ${g.cup >= 3 ? 'hot' : ''}"><span class="psn-cup-ic">🍺</span><div><div class="psn-cup-label">公杯</div><div class="psn-cup-val">${g.cup}<small> 口</small></div></div></div>`;
    if (g.phase === 'play') {
      const my = g.turn === me;
      html += `<div class="psn-top">${cup}<div class="psn-turn"><span class="psn-turn-label">轮到翻牌</span><span class="psn-turn-name" style="color:${(C.P(g.turn) || {}).color || 'var(--gold-l)'}">${esc(nm(g.turn))}</span></div></div>`;
      html += `<div class="psn-grid play">${g.slots.map((s) => card(s, my && !s.flipped)).join('')}</div>`;
      if (my) html += `<div class="act-zone"><div class="az-title">🧪 轮到你翻牌</div><div class="az-sub">点上面任意一张暗牌：安全牌公杯 +1 口；翻到毒药就要把公杯喝掉！</div></div>`;
      else html += waitBox(`等 <b>${esc(nm(g.turn))}</b> 翻一张牌…`);
      if (C.isHost) html += `<button class="link-btn" data-act="autoFlip">帮 ${esc(nm(g.turn))} 随便翻一张</button>`;
    }
    if (g.log.length) {
      html += `<div class="panel psn-log"><div class="p-title">📜 翻牌记录</div><div class="log-list">` + g.log.slice(-6).slice().reverse().map((l) => {
        if (l.hit) return `<div class="log-item hit">☠️ 第 ${l.slot + 1} 格 <b>${esc(l.rank)}</b> · <b>${esc(nm(l.by))}</b> 中毒喝 <b>${l.penalty}</b> 口（下毒：${l.poisoners.map((id) => esc(nm(id))).join('、')}）</div>`;
        return `<div class="log-item">🍺 第 ${l.slot + 1} 格 <b>${esc(l.rank)}</b> 安全 · ${esc(nm(l.by))} 翻 · 公杯 ${l.cup} 口</div>`;
      }).join('') + `</div></div>`;
    }
    if (g.phase === 'over') {
      const last = g.log[g.log.length - 1];
      const hit = last && last.hit;
      html += `<div class="result-card tone-${hit ? 'danger' : 'gold'} deal-in"><div class="rc-kicker">🧪 第 ${g.round} 局结束</div><div class="rc-title">${hit ? `${esc(nm(last.by))} 中毒！` : '暗牌翻完了'}</div><div class="rc-sub">${hit ? `翻到 ${esc(last.rank)}，喝 ${last.penalty} 口 · 下毒者：${last.poisoners.map((id) => esc(nm(id))).join('、')}` : '剩下的牌里已经没有毒药了'}</div></div>`;
      if (g.over) {
        html += `<div class="panel"><div class="p-title">🗡️ 所有人的下毒位置</div><div class="psn-picks">` + g.over.picks.map((p) => `<div class="psn-pick">${C.av(p.id)}<span class="psn-pick-n">${esc(nm(p.id))}</span><span class="psn-pick-v">${p.slot === undefined ? '没下毒' : `第 ${p.slot + 1} 格 · ${esc(p.rank)}`}</span></div>`).join('') + `</div></div>`;
        if (g.over.left.length) {
          html += `<div class="panel"><div class="p-title">🃏 没翻开的牌</div><div class="psn-left">` + g.over.left.map((x) => `<span class="pill">第 ${x.slot + 1} 格 · ${esc(x.rank)}${x.poisoners.length ? ' · ☠️ ' + x.poisoners.map((id) => esc(nm(id))).join('、') : ''}</span>`).join('') + `</div></div>`;
        }
      }
      if (C.isHost) html += `<button class="btn gold big wide" data-act="again">🔄 再来一局</button>`;
      else html += waitBox('等房主再来一局…');
    }
    return html;
  }
};

// =====================================================================
// 13. 你吃我猜
// =====================================================================
const tasteUI = {
  active(g) { return g.turn ? [g.turn] : []; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== g.phase) {
      if (g.phase === 'reveal') Sfx.reveal();
      else if (g.phase === 'pick') Sfx.lose();
      else if (g.phase === 'guess') Sfx.pop();
      else if (g.phase === 'ready') Sfx.click();
      U.phase = g.phase;
    }
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const eater = g.turn;
    let html = `<div class="round-pill">第 ${g.round} 轮 · 吃播：${esc(nm(eater))}</div>`;
    if (g.lastRound) html += `<div class="last-strip">上一轮：${esc(nm(g.lastRound.eater))} 吃的是「${esc(g.lastRound.secret)}」</div>`;
    if (g.phase === 'ready') {
      html += `<div class="panel tst-hero"><div class="tst-hero-ic">🍟</div><div class="tst-hero-t">轮到 <b>${esc(nm(eater))}</b> 当吃播</div>`;
      if (eater === me) html += `<div class="act-zone"><div class="az-title">🍟 轮到你了</div><div class="az-sub">点下面抽取一份神秘食物，只有你能看到；别说出名字里的字。</div><button class="btn primary big wide" data-act="start">抽取神秘食物</button></div>`;
      else html += waitBox(`等 <b>${esc(nm(eater))}</b> 抽取神秘食物…`);
      html += `<p class="mini-note">有零食：吃播背对大家（或蒙眼）吃一口，其他人靠咀嚼声、包装声猜；没零食就开「表演模式」，用动作、表情、拟声词演出来。注意过敏和别噎着。</p></div>`;
      return html;
    }
    if (g.phase === 'guess') {
      const prog = `<div class="tst-prog">` + C.room.players.filter((p) => p.id !== eater).map((p) => `<span class="ans-chip ${g.votedIds.includes(p.id) ? 'on' : ''}">${C.av(p.id)}<span>${esc(p.name)}</span><span class="ans-mark">${g.votedIds.includes(p.id) ? '✓' : '…'}</span></span>`).join('') + `</div>`;
      if (eater === me) {
        const s = g.secret;
        html += `<div class="panel tst-secret deal-in"><div class="tst-sec-label">🤫 你的秘密食物（别给旁边看）</div><div class="tst-sec-food"><span class="tst-sec-emoji">${esc(s ? s.e : '🍽')}</span><span>${esc(s ? s.n : '')}</span></div><div class="tst-sec-tip">开演！用动作、表情、拟声词演出来，或背过身吃一口——不能说名字里的字。</div></div>`;
        html += `<div class="panel"><div class="p-title">兄弟们正在猜…</div>${prog}</div>`;
        if (C.isHost && g.votedIds.length > 0) html += `<button class="link-btn" data-act="forceTally">不等了，直接揭晓</button>`;
      } else if (g.myVote !== null) {
        const o = g.options[g.myVote] || { n: '?', e: '🍽' };
        html += `<div class="act-zone done"><div class="az-title">✅ 你选了 ${esc(o.e)} ${esc(o.n)}</div><div class="az-sub">已保密，等其他人选完自动揭晓…</div></div>` + prog;
      } else {
        html += `<div class="act-zone"><div class="az-title">👂 猜猜吃播在吃什么？</div><div class="az-sub">看看 ${esc(nm(eater))} 的动作、听听声音，从 4 个选项里秘密选一个</div>
          <div class="tst-opts">${g.options.map((o, i) => `<button class="tst-opt" data-act="vote" data-opt="${i}"><span class="tst-opt-e">${esc(o.e)}</span><span class="tst-opt-n">${esc(o.n)}</span></button>`).join('')}</div></div>` + prog;
        if (C.isHost && g.votedIds.length > 0) html += `<button class="link-btn" data-act="forceTally">不等了，按已选计票</button>`;
      }
      return html;
    }
    const r = g.result;
    if (g.phase === 'pick' && r) {
      html += `<div class="result-card tone-danger deal-in"><div class="rc-kicker">😵 全场都没猜对！</div><div class="rc-title">${g.secret ? esc(g.secret.e) + ' ' + esc(g.secret.n) : ''}</div><div class="rc-sub">吃播 ${esc(nm(eater))} 演得太隐蔽了，点将一位兄弟喝一口</div></div>`;
      if (eater === me && g.pick) html += `<div class="act-zone"><div class="az-title">🎯 点将：选一位兄弟喝一口</div>${pickGrid(C, g.pick.targets, 'pickTarget')}</div>`;
      else html += waitBox(`等 <b>${esc(nm(eater))}</b> 点将…`);
      return html;
    }
    if (g.phase === 'reveal' && r) {
      const s = g.secret || { e: '🍽', n: '?' };
      const tone = r.allRight ? 'warn' : 'gold';
      html += `<div class="result-card tone-${tone} deal-in"><div class="rc-kicker">🍟 揭晓！吃播吃的是</div><div class="rc-title">${esc(s.e)} ${esc(s.n)}</div><div class="rc-sub">${r.allRight ? `全场都猜对！吃播 ${esc(nm(eater))} 演技太差，喝一口` : `猜错 ${r.wrong.length} 人各喝一口：` + r.wrong.map((id) => esc(nm(id))).join('、')}${r.picked ? ` · 另外吃播点将 ${esc(nm(r.picked))} 喝一口` : ''}</div></div>`;
      const optOf = (id) => { const o = g.options[r.votes[id]] || { e: '', n: '?' }; return `${o.e} ${o.n}`; };
      html += `<div class="panel"><div class="p-title">🗳️ 大家的选择</div><div class="tst-votes">` + C.room.players.filter((p) => p.id !== eater).map((p) => {
        const ok = r.correct.includes(p.id);
        return `<div class="tst-vrow ${ok ? 'ok' : 'bad'}"><span class="tst-vname">${C.av(p.id)}<span>${esc(p.name)}</span></span><span class="tst-vpick">${esc(optOf(p.id))}</span><span class="tst-vmark">${ok ? '✓' : '✗ 喝'}</span></div>`;
      }).join('') + `</div></div>`;
      const nx = nextP(C.room, eater, 1);
      html += `<button class="btn gold big wide" data-act="next">下一位吃播：${esc(nx ? nx.name : '')} →</button>`;
      return html;
    }
    return html;
  }
};

// =====================================================================
// 14. 真真假假
// =====================================================================
const truthlieUI = {
  active(g) { return []; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.tlKey !== g.round) {
      U.tlKey = g.round; U.tlF = null;
      for (let i = 0; i < 3; i++) U['tl' + i] = '';
    }
    if (U.phase !== g.phase) {
      if (g.phase === 'guess') Sfx.pop();
      else if (g.phase === 'reveal') Sfx.reveal();
      else if (g.phase === 'over') Sfx.win();
      U.phase = g.phase;
    }
  },
  ui(C, act, el) {
    const U = C.U;
    if (act === 'tlF') {
      U.tlF = Number(el.dataset.v);
      C.rerender();
      return true;
    }
    if (act === 'tlSubmit') {
      const s0 = String(U.tl0 || '').trim(), s1 = String(U.tl1 || '').trim(), s2 = String(U.tl2 || '').trim();
      if (!s0 || !s1 || !s2) { C.toast('三句话都要写哦'); return true; }
      if (s0 === s1 || s0 === s2 || s1 === s2) { C.toast('三句话不能重复'); return true; }
      if (U.tlF === null || U.tlF === undefined) { C.toast('别忘了标出哪一句是假话'); return true; }
      C.sendAct('submit', { s0, s1, s2, f: U.tlF });
      U.tl0 = ''; U.tl1 = ''; U.tl2 = ''; U.tlF = null;
      return true;
    }
    return false;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm, U = C.U;
    let html = `<div class="round-pill">第 ${g.round} 局 · 已交卷 ${g.submittedIds.length}/${g.total}</div>`;
    if (g.phase === 'write') {
      if (g.myEntry) {
        html += `<div class="panel tl-done"><div class="p-title">✅ 已交卷</div>` + g.myEntry.s.map((s, i) => `<div class="tl-line ${i === g.myEntry.f ? 'fake' : ''}"><span class="tl-line-no">${i + 1}</span><span class="tl-line-tx">${esc(s)}</span>${i === g.myEntry.f ? '<span class="tag red">🤥 假话</span>' : '<span class="tag">真话</span>'}</div>`).join('') + `</div>`;
        html += waitBox('等其他人交卷… 全员交完自动开始猜题');
        if (C.isHost && g.submittedIds.length < g.total) html += `<button class="link-btn" data-act="forceWrite">不等了，没交的用系统默认句子</button>`;
      } else {
        const labels = ['第 1 句', '第 2 句', '第 3 句'];
        const phs = ['比如：我养过一只叫旺财的狗', '比如：我喝奶茶只点三分糖', '比如：我去过北京'];
        html += `<div class="panel tl-form"><div class="p-title">🤥 写下关于你的三句话</div><p class="mini-note">两句真话、一句假话，写完标出哪一句是假话（每句 40 字以内，越具体越好玩）</p>` +
          [0, 1, 2].map((i) => `<div class="tl-row ${U.tlF === i ? 'fake' : ''}">
            <div class="tl-row-top"><span class="tl-lab">${labels[i]}</span><button class="tl-fake ${U.tlF === i ? 'on' : ''}" data-ui="tlF" data-v="${i}">${U.tlF === i ? '🤥 这句是假话' : '标为假话'}</button></div>
            <input class="txt-in" type="text" data-ui="gin" data-k="tl${i}" data-enter="tlSubmit" maxlength="40" autocomplete="off" placeholder="${phs[i]}" value="${esc(U['tl' + i] || '')}">
          </div>`).join('') +
          `<button class="btn primary big wide" data-ui="tlSubmit">交卷</button></div>`;
        if (g.submittedIds.length) html += `<div class="last-strip">已交卷：${g.submittedIds.map((id) => esc(nm(id))).join('、')}</div>`;
      }
      return html;
    }
    if (g.phase === 'guess' && g.statements) {
      const author = g.author;
      const prog = `<div class="tst-prog">` + C.room.players.filter((p) => p.id !== author).map((p) => `<span class="ans-chip ${g.guessedIds.includes(p.id) ? 'on' : ''}">${C.av(p.id)}<span>${esc(p.name)}</span><span class="ans-mark">${g.guessedIds.includes(p.id) ? '✓' : '…'}</span></span>`).join('') + `</div>`;
      if (g.youAreAuthor) {
        html += `<div class="panel tl-done"><div class="p-title">🕶️ 轮到 ${esc(nm(author))}（你）出题</div><div class="mini-note">你的三句话已经亮出，看看兄弟们能不能猜中你的假话</div>` + g.myEntry.s.map((s, i) => `<div class="tl-line ${i === g.myEntry.f ? 'fake' : ''}"><span class="tl-line-no">${i + 1}</span><span class="tl-line-tx">${esc(s)}</span>${i === g.myEntry.f ? '<span class="tag red">🤥 假话</span>' : ''}</div>`).join('') + `</div>` + prog;
        if (C.isHost && g.guessedIds.length > 0) html += `<button class="link-btn" data-act="forceGuess">不等了，按已投票数揭晓</button>`;
      } else if (g.myGuess !== null) {
        html += `<div class="act-zone done"><div class="az-title">✅ 你猜第 ${g.myGuess + 1} 句是假话</div><div class="az-sub">「${esc(g.statements[g.myGuess])}」 · 等其他人投完自动揭晓…</div></div>` + prog;
      } else {
        html += `<div class="act-zone"><div class="az-title">🤥 ${esc(nm(author))} 的三句话，哪一句是假话？</div><div class="az-sub">点一句投票，投出后不能改</div>
          <div class="tl-opts">${g.statements.map((s, i) => `<button class="tl-opt" data-act="guess" data-opt="${i}"><span class="tl-opt-no">${i + 1}</span><span class="tl-opt-tx">${esc(s)}</span></button>`).join('')}</div></div>` + prog;
        if (C.isHost && g.guessedIds.length > 0) html += `<button class="link-btn" data-act="forceGuess">不等了，按已投票数揭晓</button>`;
      }
      return html;
    }
    if (g.phase === 'reveal' && g.result) {
      const r = g.result;
      html += `<div class="result-card tone-${r.allRight ? 'warn' : 'gold'} deal-in"><div class="rc-kicker">🤥 揭晓 · ${esc(nm(r.author))} 的三句话</div><div class="rc-title">假话是第 ${r.f + 1} 句</div><div class="rc-sub">${r.allRight ? `全场都猜对！出题人 ${esc(nm(r.author))} 演技太差，喝一口` : `猜错 ${r.wrong.length} 人各喝一口：` + r.wrong.map((id) => esc(nm(id))).join('、')}</div></div>`;
      html += `<div class="panel"><div class="tl-lines">` + r.s.map((s, i) => `<div class="tl-line ${i === r.f ? 'fake' : ''}"><span class="tl-line-no">${i + 1}</span><span class="tl-line-tx">${esc(s)}</span>${i === r.f ? '<span class="tag red">🤥 假话</span>' : ''}</div>`).join('') + `</div></div>`;
      html += `<div class="panel"><div class="p-title">🗳️ 大家怎么猜</div><div class="tst-votes">` + Object.keys(r.votes).map((vid) => {
        const v = r.votes[vid]; const ok = v === r.f;
        return `<div class="tst-vrow ${ok ? 'ok' : 'bad'}"><span class="tst-vname">${C.av(vid)}<span>${esc(nm(vid))}</span></span><span class="tst-vpick">猜第 ${v + 1} 句</span><span class="tst-vmark">${ok ? '✓' : '✗ 喝'}</span></div>`;
      }).join('') + `</div></div>`;
      html += `<button class="btn gold big wide" data-act="next">${g.idx + 1 >= g.totalAuthors ? '查看本局结算 →' : '下一位出题人 →'}</button>`;
      return html;
    }
    if (g.phase === 'over') {
      html += `<div class="result-card tone-gold deal-in"><div class="rc-kicker">🏆 本局结算</div><div class="rc-title">全员问完！</div><div class="rc-sub">看穿假话最多的是侦探，骗过最多人的是影帝</div></div>`;
      html += `<div class="panel"><div class="p-title">📊 战绩</div><div class="tst-votes">` + C.room.players.map((p) => {
        const st = (g.stats && g.stats[p.id]) || { caught: 0, wrong: 0, fooled: 0 };
        return `<div class="tst-vrow"><span class="tst-vname">${C.av(p.id)}<span>${esc(p.name)}</span></span><span class="tst-vpick">🕵️ 看穿 ${st.caught} · 🍺 猜错 ${st.wrong} · 🎭 骗过 ${st.fooled}</span></div>`;
      }).join('') + `</div></div>`;
      html += `<div class="panel"><div class="p-title">📝 所有人的三句话</div>` + (g.all || []).map((e) => `<div class="tl-all"><div class="tl-all-head">${C.av(e.pid)}<b>${esc(nm(e.pid))}</b></div>` + e.s.map((s, i) => `<div class="tl-line sm ${i === e.f ? 'fake' : ''}"><span class="tl-line-tx">${esc(s)}</span>${i === e.f ? '<span class="tag red">假</span>' : ''}</div>`).join('') + `</div>`).join('') + `</div>`;
      if (C.isHost) html += `<button class="btn gold big wide" data-act="again">🔄 再来一局</button>`;
      else html += waitBox('等房主再来一局…');
      return html;
    }
    return html;
  }
};

// =====================================================================
// 15. 三句话介绍自己
// =====================================================================
const introUI = {
  active(g) { return []; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.inKey !== g.round) {
      U.inKey = g.round;
      for (let i = 0; i < 3; i++) U['in' + i] = '';
    }
    if (U.phase !== g.phase) {
      if (g.phase === 'guess') Sfx.pop();
      else if (g.phase === 'reveal') Sfx.reveal();
      else if (g.phase === 'over') Sfx.win();
      U.phase = g.phase;
    }
  },
  ui(C, act) {
    const U = C.U;
    if (act === 'inSubmit') {
      const s0 = String(U.in0 || '').trim(), s1 = String(U.in1 || '').trim(), s2 = String(U.in2 || '').trim();
      if (!s0 || !s1 || !s2) { C.toast('三句话都要写哦'); return true; }
      if (s0 === s1 || s0 === s2 || s1 === s2) { C.toast('三句话不能重复'); return true; }
      C.sendAct('submit', { s0, s1, s2 });
      U.in0 = ''; U.in1 = ''; U.in2 = '';
      return true;
    }
    return false;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm, U = C.U;
    let html = `<div class="round-pill">第 ${g.round} 局 · 已交卷 ${g.submittedIds.length}/${g.total}</div>`;
    if (g.phase === 'write') {
      if (g.myEntry) {
        html += `<div class="panel tl-done"><div class="p-title">✅ 已匿名交卷</div>` + g.myEntry.s.map((s, i) => `<div class="tl-line"><span class="tl-line-no">${i + 1}</span><span class="tl-line-tx">${esc(s)}</span></div>`).join('') + `</div>`;
        html += waitBox('等其他人交卷… 全员交完自动亮出第一组');
        if (C.isHost && g.submittedIds.length < g.total) html += `<button class="link-btn" data-act="forceWrite">不等了，没交的用系统默认句子</button>`;
      } else {
        const labels = ['① 关于我的一个事实', '② 我的一个爱好', '③ 我的一个小怪癖'];
        const phs = ['比如：每天都要喝一杯冰美式', '比如：喜欢在深夜打游戏', '比如：睡觉会说梦话'];
        html += `<div class="panel tl-form"><div class="p-title">💬 匿名写三句话介绍自己</div><p class="mini-note">不能写名字、外号或「我叫」，要让大家猜得出又别太直白（每句 40 字以内）</p>` +
          [0, 1, 2].map((i) => `<div class="tl-row">
            <div class="tl-row-top"><span class="tl-lab">${labels[i]}</span></div>
            <input class="txt-in" type="text" data-ui="gin" data-k="in${i}" data-enter="inSubmit" maxlength="40" autocomplete="off" placeholder="${phs[i]}" value="${esc(U['in' + i] || '')}">
          </div>`).join('') +
          `<button class="btn primary big wide" data-ui="inSubmit">匿名交卷</button></div>`;
        if (g.submittedIds.length) html += `<div class="last-strip">已交卷：${g.submittedIds.map((id) => esc(nm(id))).join('、')}</div>`;
      }
      return html;
    }
    if (g.phase === 'guess' && g.statements) {
      const prog = `<div class="tst-prog">` + C.room.players.map((p) => `<span class="ans-chip ${g.guessedIds.includes(p.id) ? 'on' : ''}">${C.av(p.id)}<span>${esc(p.name)}</span><span class="ans-mark">${g.guessedIds.includes(p.id) ? '✓' : '…'}</span></span>`).join('') + `</div>`;
      const sheet = `<div class="panel in-sheet deal-in"><div class="in-sheet-k">✉️ 这组三句话是谁写的？</div>` + g.statements.map((s, i) => `<div class="in-line"><span class="in-line-no">${i + 1}</span><span class="in-line-tx">${esc(s)}</span></div>`).join('') + `</div>`;
      if (g.myGuess !== null) {
        html += sheet + `<div class="act-zone done"><div class="az-title">✅ 你投给了 ${esc(nm(g.myGuess))}</div><div class="az-sub">已保密，等其他人投完自动揭晓…</div></div>` + prog;
      } else {
        html += sheet + `<div class="act-zone"><div class="az-title">🕵️ 投票：这是谁写的？</div><div class="az-sub">所有人同时投，包括作者自己；投出后不能改</div>${pickGrid(C, C.room.players.map((p) => p.id), 'guess')}</div>` + prog;
        if (C.isHost && g.guessedIds.length > 0) html += `<button class="link-btn" data-act="forceTally">不等了，按已投票数揭晓</button>`;
      }
      return html;
    }
    if (g.phase === 'reveal' && g.result) {
      const r = g.result;
      html += `<div class="result-card tone-${r.allRight ? 'warn' : 'gold'} deal-in"><div class="rc-kicker">💬 揭晓 · 这组三句话的作者是</div><div class="rc-title">${esc(nm(r.author))}</div><div class="rc-sub">${r.allRight ? `全场都猜对！特点太明显了，${esc(nm(r.author))} 喝一口` : `猜错 ${r.wrong.length} 人各喝一口：` + r.wrong.map((id) => esc(nm(id))).join('、')}</div></div>`;
      html += `<div class="panel"><div class="tl-lines">` + r.s.map((s, i) => `<div class="tl-line"><span class="tl-line-no">${i + 1}</span><span class="tl-line-tx">${esc(s)}</span></div>`).join('') + `</div></div>`;
      html += `<div class="panel"><div class="p-title">🗳️ 大家猜的是谁</div><div class="tst-votes">` + Object.keys(r.votes).map((vid) => {
        const v = r.votes[vid]; const ok = v === r.author;
        return `<div class="tst-vrow ${ok ? 'ok' : 'bad'}"><span class="tst-vname">${C.av(vid)}<span>${esc(nm(vid))}</span></span><span class="tst-vpick">猜 ${esc(nm(v))}</span><span class="tst-vmark">${ok ? '✓' : '✗ 喝'}</span></div>`;
      }).join('') + `</div></div>`;
      html += `<button class="btn gold big wide" data-act="next">${g.idx + 1 >= g.totalSets ? '查看本局结算 →' : '下一组 →'}</button>`;
      return html;
    }
    if (g.phase === 'over') {
      html += `<div class="result-card tone-gold deal-in"><div class="rc-kicker">🏆 本局结算</div><div class="rc-title">全员猜完！</div><div class="rc-sub">看谁最神秘、谁最容易认出来</div></div>`;
      html += `<div class="panel"><div class="p-title">📊 战绩</div><div class="tst-votes">` + C.room.players.map((p) => {
        const st = (g.stats && g.stats[p.id]) || { caught: 0, wrong: 0 };
        return `<div class="tst-vrow"><span class="tst-vname">${C.av(p.id)}<span>${esc(p.name)}</span></span><span class="tst-vpick">🕵️ 认出别人 ${st.caught} 次 · 🍺 猜错 ${st.wrong} 次</span></div>`;
      }).join('') + `</div></div>`;
      html += `<div class="panel"><div class="p-title">📝 所有人的三句话</div>` + (g.all || []).map((e) => `<div class="tl-all"><div class="tl-all-head">${C.av(e.pid)}<b>${esc(nm(e.pid))}</b></div>` + e.s.map((s) => `<div class="tl-line sm"><span class="tl-line-tx">${esc(s)}</span></div>`).join('') + `</div>`).join('') + `</div>`;
      if (C.isHost) html += `<button class="btn gold big wide" data-act="again">🔄 再来一局</button>`;
      else html += waitBox('等房主再来一局…');
      return html;
    }
    return html;
  }
};

// =====================================================================
// 16. 不可能搭配
// =====================================================================
const mismatchUI = {
  active() { return []; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.mmKey !== g.round) { U.mmKey = g.round; U.mm = ''; }
    if (U.phase !== g.phase) {
      if (g.phase === 'vote') Sfx.pop();
      else if (g.phase === 'reveal') Sfx.reveal();
      U.phase = g.phase;
    }
  },
  ui(C, act) {
    const U = C.U;
    if (act === 'mmSubmit') {
      const text = String(U.mm || '').trim();
      if (!text) { C.toast('写一句强行搭配的离谱点子吧'); return true; }
      C.sendAct('submit', { text });
      U.mm = '';
      return true;
    }
    return false;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm, U = C.U;
    const pair = `<div class="mm-pair"><div class="mm-word">${esc(g.pair[0])}</div><div class="mm-x">×</div><div class="mm-word">${esc(g.pair[1])}</div></div>`;
    let html = `<div class="round-pill">第 ${g.round} 轮 · 已交 ${g.submittedIds.length}/${g.total}</div>` + pair;
    if (g.phase === 'write') {
      if (g.mySub !== null) {
        html += `<div class="panel tl-done"><div class="p-title">✅ 你的离谱点子已交</div><div class="mm-mine">${esc(g.mySub)}</div></div>` + waitBox('等其他人交点子… 全员交完自动匿名投票');
        if (C.isHost && g.submittedIds.length >= 2 && g.submittedIds.length < g.total) html += `<button class="link-btn" data-act="forceWrite">不等了，按已交的点子开始投票</button>`;
      } else {
        html += `<div class="panel tl-form"><div class="p-title">🧩 强行把这两个词凑成一句离谱点子</div><p class="mini-note">可以是一个产品、一个职业、一句广告词、一个 CP 名……越具体越好笑（50 字以内）</p>
          <input class="txt-in" type="text" data-ui="gin" data-k="mm" data-enter="mmSubmit" maxlength="50" autocomplete="off" placeholder="比如：喷一下，方圆十里都知道你来了" value="${esc(U.mm || '')}">
          <button class="btn primary big wide" data-ui="mmSubmit">匿名提交</button></div>`;
        if (g.submittedIds.length) html += `<div class="last-strip">已提交：${g.submittedIds.map((id) => esc(nm(id))).join('、')}</div>`;
      }
      return html;
    }
    if (g.phase === 'vote' && g.options) {
      const canVote = g.myKey >= 0 && g.myVote === null;
      html += `<div class="panel mm-opts-panel"><div class="p-title">🗳️ 谁的脑洞最离谱？点一个投票（不能投自己）</div><div class="mm-opts">` + g.options.map((o) => {
        const mine = o.key === g.myKey;
        const voted = g.myVote === o.key;
        const cls = `mm-opt ${voted ? 'voted' : ''} ${mine ? 'mine' : ''}`;
        const inner = `<span class="mm-opt-no">${o.key + 1}</span><span class="mm-opt-tx">${esc(o.text)}</span>${voted ? '<span class="tag gold">已投</span>' : ''}${mine ? '<span class="tag">你的</span>' : ''}`;
        if (canVote && !mine) return `<button class="${cls}" data-act="vote" data-target="${o.key}">${inner}</button>`;
        return `<div class="${cls}">${inner}</div>`;
      }).join('') + `</div></div>`;
      if (g.myVote !== null) html += `<div class="act-zone done"><div class="az-title">✅ 你已投票（已保密）</div><div class="az-sub">等其他人投完自动揭晓…</div></div>`;
      else if (g.myKey < 0) html += waitBox('你本轮没有提交点子，看大家投吧…');
      html += `<div class="uc-prog">已投票 ${g.votedIds.length}/${g.totalVoters}</div>`;
      if (C.isHost && g.votedIds.length > 0) html += `<button class="link-btn" data-act="forceTally">不等了，按已投票数揭晓</button>`;
      return html;
    }
    if (g.phase === 'reveal' && g.result) {
      const r = g.result;
      const hasWin = r.winners.length > 0;
      html += `<div class="result-card tone-gold deal-in"><div class="rc-kicker">🧩 投票结果</div><div class="rc-title">${hasWin ? `🏆 搭配大师：${r.winners.map((id) => esc(nm(id))).join('、')}` : '平票！这轮没人罚酒'}</div><div class="rc-sub">${r.drinkers.length ? `一个票都没拿到的 ${r.drinkers.map((id) => esc(nm(id))).join('、')} 各喝一口` : '全员都有票，这轮没人罚酒'}</div></div>`;
      html += `<div class="mm-results">` + r.items.slice().sort((a, b) => b.votes - a.votes).map((it) => {
        const win = r.winners.includes(it.pid); const lose = r.drinkers.includes(it.pid);
        return `<div class="mm-res ${win ? 'win' : ''} ${lose ? 'lose' : ''}"><div class="mm-res-text">${esc(it.text)}</div><div class="mm-res-foot"><span class="mm-res-by">${C.av(it.pid)}<b>${esc(nm(it.pid))}</b></span><span class="mm-res-v">${it.votes} 票${win ? ' · 🏆 搭配大师' : ''}${lose ? ' · 🍺 喝一口' : ''}</span></div>${it.voters.length ? `<div class="mm-res-voters">投它的：${it.voters.map((id) => esc(nm(id))).join('、')}</div>` : ''}</div>`;
      }).join('') + `</div>`;
      html += `<button class="btn gold big wide" data-act="next">下一组词 →</button>`;
      return html;
    }
    return html;
  }
};

// =====================================================================
// 17. 加字游戏
// =====================================================================
const addwordUI = {
  active(g) { return g.phase === 'play' && g.turn ? [g.turn] : []; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.awKey !== g.round) { U.awKey = g.round; U.awCh = ''; U.awPos = null; }
    if (U.phase !== g.phase) {
      if (g.phase === 'over') Sfx.bang();
      U.phase = g.phase;
    } else if (U.sent !== g.sentence && g.phase === 'play' && U.sent !== undefined) {
      Sfx.pop();
    }
    U.sent = g.sentence;
  },
  ui(C, act, el) {
    const g = C.g, U = C.U, me = C.you.id;
    if (act === 'awPos') {
      if (g.phase !== 'play' || g.turn !== me) return true;
      U.awPos = Number(el.dataset.pos);
      C.rerender();
      return true;
    }
    if (act === 'liveInput') {
      // 输入框实时更新预览（不整页重绘，避免打断输入法）
      if (g.phase !== 'play' || g.turn !== me) return true;
      const panel = el.closest ? el.closest('.aw-panel') : null;
      const box = panel ? panel.querySelector('.aw-preview') : null;
      if (box) {
        const chars = Array.from(g.sentence || '');
        const arr = Array.from(String(U.awCh || '').trim());
        if (U.awPos !== null && U.awPos !== undefined && arr.length === 1) {
          const w = chars.slice(); w.splice(U.awPos, 0, arr[0]);
          box.innerHTML = '预览：<b>' + esc(w.map((c, i) => (i === U.awPos ? '【' + c + '】' : c)).join('')) + '</b>';
        } else box.innerHTML = '';
      }
      return true;
    }
    if (act === 'awSubmit') {
      if (g.phase !== 'play' || g.turn !== me) return true;
      const arr = Array.from(String(U.awCh || '').trim());
      if (arr.length !== 1 || !/^[\u4e00-\u9fff]$/.test(arr[0])) { C.toast('每次只能加 1 个汉字（不能加标点、字母、数字）'); return true; }
      if (ADDWORD_BAN.includes(arr[0])) { C.toast(`「${arr[0]}」是语气词/助词，不能加，换一个吧`); return true; }
      if (U.awPos === null || U.awPos === undefined) { C.toast('先点句子里的「+」选择插入位置'); return true; }
      C.sendAct('submit', { ch: arr[0], pos: U.awPos });
      U.awCh = ''; U.awPos = null;
      return true;
    }
    return false;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm, U = C.U;
    const chars = Array.from(g.sentence || '');
    const my = g.phase === 'play' && g.turn === me;
    let html = `<div class="round-pill">第 ${g.round} 局 · 起始词「${esc(g.base)}」 · ${g.len}/${g.maxLen} 字</div>`;
    let sent = '';
    for (let i = 0; i <= chars.length; i++) {
      if (my) sent += `<button class="aw-gap ${U.awPos === i ? 'on' : ''}" data-ui="awPos" data-pos="${i}" aria-label="在这里插入">+</button>`;
      else sent += `<span class="aw-gap static"></span>`;
      if (i < chars.length) sent += `<span class="aw-ch ${i === g.hi ? 'hi' : ''}">${esc(chars[i])}</span>`;
    }
    html += `<div class="panel aw-panel"><div class="aw-label">${my ? '👇 点「+」选好插入位置，再在下面输入 1 个汉字' : '当前句子'}</div><div class="aw-sentence">${sent}</div>`;
    if (my) {
      const chArr = Array.from(String(U.awCh || '').trim());
      let prev = '';
      if (U.awPos !== null && U.awPos !== undefined && chArr.length === 1) {
        const withNew = chars.slice();
        withNew.splice(U.awPos, 0, chArr[0]);
        prev = `预览：<b>${esc(withNew.map((c, i) => (i === U.awPos ? '【' + c + '】' : c)).join(''))}</b>`;
      }
      html += `<div class="aw-input-row"><input class="txt-in aw-in" type="text" data-ui="gin" data-k="awCh" data-live="1" data-enter="awSubmit" autocomplete="off" placeholder="输入 1 个汉字" value="${esc(U.awCh || '')}"><button class="btn primary big aw-add-btn" data-ui="awSubmit">加上！</button></div><div class="aw-preview">${prev}</div>`;
    }
    html += `</div>`;
    if (my) {
      html += `<div class="btn-row two"><button class="btn ghost" data-act="giveUp">😵 接不上了，喝一口</button>${g.canChallenge ? `<button class="btn danger" data-act="challenge">🚨 举报上家</button>` : ''}</div>`;
      if (g.canChallenge) html += `<div class="mini-note">觉得上家（${esc(nm(g.lastBy))}）加得不通顺或违规？点「举报上家」，被举报的兄弟喝一口</div>`;
    } else if (g.phase === 'play') {
      html += waitBox(`等 <b>${esc(nm(g.turn))}</b> 加一个字…`);
      if (g.canChallenge) html += `<button class="btn danger wide" data-act="challenge">🚨 上家（${esc(nm(g.lastBy))}）加得不顺/违规？举报！</button>`;
    }
    if (g.history.length) {
      html += `<div class="panel"><div class="p-title">📜 加字记录</div><div class="aw-hist">` + g.history.slice(-6).slice().reverse().map((h) => `<div class="aw-hrow">${C.av(h.by)}<span class="aw-hname">${esc(nm(h.by))}</span><span class="aw-hch">+「${esc(h.ch)}」</span><span class="aw-htx">${esc(h.text)}</span></div>`).join('') + `</div></div>`;
    }
    html += `<div class="aw-ban">🚫 不能加的语气词 / 助词：${g.ban.join(' ')}</div>`;
    if (g.phase === 'over' && g.result) {
      const r = g.result;
      let card = '';
      if (r.type === 'long') card = `<div class="result-card tone-safe deal-in"><div class="rc-kicker">🎉 ${r.sentence.length} 字达成</div><div class="rc-title">圆满完成！</div><div class="rc-sub">句子：<b>${esc(r.sentence)}</b><br>没人罚酒，换下一个起始词继续</div></div>`;
      else if (r.type === 'giveup') card = `<div class="result-card tone-warn deal-in"><div class="rc-kicker">😵 接不上了</div><div class="rc-title">${esc(nm(r.loser))} 认输喝一口</div><div class="rc-sub">最终句子：<b>${esc(r.sentence)}</b></div></div>`;
      else card = `<div class="result-card tone-danger deal-in"><div class="rc-kicker">🚨 被举报违规</div><div class="rc-title">${esc(nm(r.loser))} 喝一口</div><div class="rc-sub">${esc(nm(r.by))} 举报上家加得不通顺 / 违规 · 最终句子：<b>${esc(r.sentence)}</b></div></div>`;
      html += card + `<button class="btn gold big wide" data-act="next">下一局（换新起始词）→</button>`;
    }
    return html;
  }
};

// =====================================================================
// 18. 队友印象
// =====================================================================
const impressionUI = {
  active() { return []; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== g.phase) {
      if (g.phase === 'pick') Sfx.pop();
      else if (g.phase === 'reveal') Sfx.reveal();
      U.phase = g.phase;
    }
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const q = g.question;
    const voteBreak = (counts, top) => `<div class="imp-votes">` + counts.slice().sort((a, b) => b.n - a.n).map((c) => `<div class="tst-vrow ${top.includes(c.id) ? 'ok' : ''}"><span class="tst-vname">${C.av(c.id)}<span>${esc(nm(c.id))}</span></span><span class="tst-vpick">${c.voters.length ? c.voters.map((v) => esc(nm(v))).join('、') : '—'}</span><span class="tst-vmark">${c.n} 票</span></div>`).join('') + `</div>`;
    const wall = () => {
      const rows = g.labels.filter((l) => l.tags.length);
      if (!rows.length) return '';
      return `<div class="panel"><div class="p-title">🏷️ 印象墙</div><div class="imp-wall">` + rows.map((l) => `<div class="imp-wrow"><span class="imp-wname">${C.av(l.id)}<span>${esc(nm(l.id))}</span></span><span class="imp-tags">${l.tags.map((t) => `<span class="imp-tag ${t.tone === 'praise' ? 'praise' : 'roast'}">「${esc(t.q)}」</span>`).join('')}</span></div>`).join('') + `</div></div>`;
    };
    let html = `<div class="round-pill">第 ${g.round} 题</div>`;
    const qCard = `<div class="imp-q ${q.tone === 'praise' ? 'praise' : 'roast'} deal-in"><div class="imp-q-kicker">${q.tone === 'praise' ? '💖 夸夸题' : '🔥 吐槽题'}</div><div class="imp-q-text">${esc(q.q)}</div><div class="imp-q-sub">${q.tone === 'praise' ? '得票最高的兄弟获得称号，并点将一位兄弟喝一口' : '得票最高的兄弟认领这个印象标签，喝一口（并列都喝）'}</div></div>`;
    if (g.phase === 'vote') {
      html += qCard;
      if (g.history.length) { const h = g.history[g.history.length - 1]; html += `<div class="last-strip">上一题：${esc(h.q)} → ${h.top.map((id) => esc(nm(id))).join('、')}</div>`; }
      if (g.myVote !== null) {
        html += `<div class="act-zone done"><div class="az-title">✅ 你秘密投给了 ${esc(nm(g.myVote))}</div><div class="az-sub">已保密，等其他人投完自动揭晓…</div></div>`;
      } else {
        const targets = C.room.players.filter((p) => p.id !== me).map((p) => p.id);
        html += `<div class="act-zone"><div class="az-title">🗳️ 秘密投票：这题说的是谁？</div><div class="az-sub">不能投自己；投出后不能改</div>${pickGrid(C, targets, 'vote')}</div>`;
      }
      html += `<div class="uc-prog">已投票 ${g.votedIds.length}/${g.total}</div>`;
      if (C.isHost && g.votedIds.length > 0) html += `<button class="link-btn" data-act="forceTally">不等了，按已投票数揭晓</button>`;
      html += wall();
      return html;
    }
    const r = g.result;
    if (g.phase === 'pick' && g.pick && r) {
      html += `<div class="result-card tone-gold deal-in"><div class="rc-kicker">💖 夸夸题 · 票王</div><div class="rc-title">${g.pick.targets.length || r.top.length ? r.top.map((id) => esc(nm(id))).join('、') : ''}</div><div class="rc-sub">${esc(nm(g.pick.by))} 获得称号「${esc(q.q)}」<br>并点将一位兄弟喝一口</div></div>`;
      html += `<div class="panel"><div class="p-title">🗳️ 完整票型</div>${voteBreak(r.counts, r.top)}</div>`;
      if (g.pick.by === me) html += `<div class="act-zone"><div class="az-title">🎯 点将：选一位兄弟喝一口</div>${pickGrid(C, g.pick.targets, 'pickTarget')}</div>`;
      else html += waitBox(`等票王 <b>${esc(nm(g.pick.by))}</b> 点将…`);
      html += wall();
      return html;
    }
    if (g.phase === 'reveal' && r) {
      const praise = r.tone === 'praise';
      html += `<div class="result-card tone-${praise ? 'gold' : 'danger'} deal-in"><div class="rc-kicker">${praise ? '💖 夸夸题' : '🔥 吐槽题'} · ${esc(r.question)}</div><div class="rc-title">${praise ? `${r.pickers.map((id) => esc(nm(id))).join('、')} 获得称号！` : `${r.top.map((id) => esc(nm(id))).join('、')} 认领标签！`}</div><div class="rc-sub">${praise ? `${r.picked ? esc(nm(r.picked)) + ' 被点将，喝一口' : ''}` : `${r.drinkers.map((id) => esc(nm(id))).join('、')} 各喝一口`}</div></div>`;
      html += `<div class="panel"><div class="p-title">🗳️ 完整票型</div>${voteBreak(r.counts, r.top)}</div>`;
      html += `<button class="btn gold big wide" data-act="next">下一题 →</button>`;
      html += wall();
      return html;
    }
    return html;
  }
};

// =====================================================================
// 19. 闹钟炸弹
// =====================================================================
const alarmUI = {
  active(g) { return g.turn ? [g.turn] : []; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== 'boom' && g.phase === 'boom') Sfx.bang();
    else if (U.phase === 'running' && g.phase === 'running' && U.turn !== g.turn) { Sfx.dice(); Sfx.tick(); }
    else if (U.phase !== 'running' && g.phase === 'running') Sfx.pop();
    U.phase = g.phase; U.turn = g.turn;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const modeTxt = g.mode === 'spicy' ? '刺激 5–15 秒' : '标准 10–30 秒';
    if (g.phase === 'idle') {
      const modeRow = C.isHost
        ? `<div class="mode-row"><button class="seg-btn ${g.mode === 'normal' ? 'on' : ''}" data-act="setMode" data-mode="normal">标准 10–30 秒</button><button class="seg-btn ${g.mode === 'spicy' ? 'on' : ''}" data-act="setMode" data-mode="spicy">刺激 5–15 秒</button></div>`
        : `<div class="mode-row"><span class="mode-tag">模式：${modeTxt}</span></div>`;
      return `<div class="panel hot-hero alm-hero">
        <div class="hot-bomb-idle">⏰</div>
        <h3 class="hot-title">闹钟炸弹 · 快问快答</h3>
        <p class="mini-note">上发条后进入隐藏倒计时。手机在谁手上，谁就念题并当场回答，答完立刻传给下一位。铃响在谁手里，谁喝一口。</p>
        ${modeRow}
        ${C.isHost ? `<button class="btn danger big wide" data-act="start">⏰ 上发条开始</button>` : waitBox('等房主上发条…')}
      </div>`;
    }
    if (g.phase === 'running') {
      const nx = nextP(C.room, g.turn, 1);
      return `<div class="panel hot-running alm-running">
        <div class="hot-bomb-live"><span class="hot-spark">✦</span><span class="hot-bomb-emoji">⏰</span><span class="hot-spark s2">✦</span></div>
        <div class="hot-holder">闹钟在 <b style="color:${(C.P(g.turn) || {}).color || '#ffd16a'}">${esc(nm(g.turn))}</b> 手上！</div>
        <div class="alm-q"><div class="alm-q-label">🗣️ 大声念出来并马上回答</div><div class="alm-q-text">“${esc(g.question)}”</div></div>
        <div class="hot-sub">已传递 ${g.passes} 次 · 没有倒计时，快问快答然后传！</div>
        ${g.turn === me
          ? `<button class="btn danger big wide hot-pass" data-act="pass">答完了，传给下一位 👉 ${esc(nx ? nx.name : '')}</button>`
          : waitBox(`等 <b>${esc(nm(g.turn))}</b> 回答并传给你…`)}
        ${C.isHost ? `<button class="link-btn" data-act="reset">收起闹钟（重来）</button>` : ''}
      </div>`;
    }
    return `<div class="result-card tone-danger deal-in">
        <div class="boom-ic">⏰💥</div>
        <div class="rc-title">叮铃铃！</div>
        <div class="rc-sub">闹钟在 ${esc(nm(g.turn))} 手上响了，喝一口！</div>
        <div class="rc-sub small">这一轮传递了 ${g.passes} 次</div>
      </div>
      ${C.isHost
        ? `<div class="btn-row two"><button class="btn primary big" data-act="again">再来一轮</button><button class="btn ghost big" data-act="reset">收起</button></div>`
        : waitBox('等房主再来一轮或收起…')}`;
  }
};

// =====================================================================
// 20. 海龟汤
// =====================================================================
const soupUI = {
  active() { return []; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== g.phase) {
      if (g.phase === 'reveal') Sfx.reveal();
      U.phase = g.phase;
    }
    if (U.soupRound !== g.round) { U.soupRound = g.round; Sfx.pop(); U.soupQ = ''; U.soupAnsN = 0; }
    const n = g.answersLog ? g.answersLog.length : 0;
    if (U.soupAnsN !== n) {
      if (U.soupAnsN !== undefined && n === U.soupAnsN + 1) Sfx.tick();
      U.soupAnsN = n;
    }
  },
  ui(C, act) {
    const g = C.g, U = C.U;
    if (act === 'soupAsk') {
      if (g.phase !== 'play') return true;
      const q = String(U.soupQ || '').trim();
      if (!q) { C.toast('先输入你想问 AI 汤主的问题'); return true; }
      C.sendAct('ask', { q });
      U.soupQ = '';
      C.rerender();
      return true;
    }
    return false;
  },
  render(C) {
    const g = C.g, nm = C.nm;
    const typeIc = g.type === '微恐' ? '👻' : (g.type === '脑洞' ? '🌀' : '🥣');
    const kindCls = (k) => (k === '是' ? 'yes' : k === '不是' ? 'no' : k === '无关' ? 'na' : 'both');
    let html = `<div class="round-pill">第 ${g.round} 碗 · ${typeIc} ${esc(g.type)} · 🤖 AI 汤主</div>`;
    html += aiBar('AI 汤主', g.ai);
    html += `<div class="panel soup-surface"><div class="soup-label">🍜 汤面</div><div class="soup-text">${esc(g.surface)}</div></div>`;
    const qaLog = () => {
      if (!g.answersLog || !g.answersLog.length) return '';
      return `<div class="panel soup-log"><div class="p-title">💬 提问记录（最近 ${g.answersLog.length} 条）</div><div class="soup-chat">` + g.answersLog.slice(-16).map((a) => `<div class="soup-row"><div class="soup-q"><b>${esc(nm(a.by))}</b>：${esc(a.q || '')}</div><div class="soup-a"><span class="soup-k ${kindCls(a.kind)}">🤖 ${esc(a.kind)}</span></div></div>`).join('') + `</div></div>`;
    };
    const hintsPanel = () => `<div class="panel"><div class="p-title">🔎 已公开的提示（${g.hints.length}/${g.hintsTotal}）</div>` + (g.hints.length ? g.hints.map((h, i) => `<div class="soup-hint"><span class="soup-hnum">${i + 1}</span><span>${esc(h)}</span></div>`).join('') : `<p class="mini-note">还没有人翻提示。线索不够就喝一口换提示吧。</p>`) + `</div>`;
    if (g.phase === 'play') {
      html += `<div class="panel soup-ask"><div class="p-title">🙋 向 AI 汤主提问（只能问「是 / 不是」类问题）</div><div class="soup-input-row"><input class="txt-in" type="text" data-ui="gin" data-k="soupQ" data-enter="soupAsk" maxlength="60" autocomplete="off" placeholder="比如：他是自杀的吗？这件事发生在海上吗？" value="${esc(C.U.soupQ || '')}"><button class="btn primary big soup-send" data-ui="soupAsk">提问</button></div><p class="mini-note">AI 汤主会回答 是 / 不是 / 无关 / 是也不是；提问尽量带上关键词，AI 更好判断。</p></div>`;
      html += hintsPanel();
      if (g.hintLog.length) html += `<div class="last-strip">` + g.hintLog.slice(-3).map((h) => `${h.ai ? '🤖 AI 汤主免费' : esc(nm(h.by)) + ' 喝一口'}翻了提示 ${h.n}`).join(' · ') + `</div>`;
      html += `<button class="btn primary big wide" data-act="hint" ${g.hints.length >= g.hintsTotal ? 'disabled' : ''}>${g.hints.length >= g.hintsTotal ? '提示已全部给出，开动脑筋！' : '🍺 喝一口，换下一条提示'}</button>`;
      html += qaLog();
      html += `<div class="btn-row two" style="margin-top:10px"><button class="btn gold big" data-act="reveal">🎉 揭晓汤底</button><button class="btn ghost big" data-act="swap">🔁 换一题</button></div><p class="mini-note">谁推理出完整真相就喊出来！任意玩家都可以点「揭晓汤底」或换题。</p>`;
      return html;
    }
    if (g.phase === 'reveal') {
      html += `<div class="result-card tone-gold deal-in"><div class="rc-kicker">🍜 第 ${g.round} 碗 · ${esc(g.type)} · 汤底揭晓</div><div class="rc-title">${esc(g.title || '')}</div><div class="rc-sub">${esc(g.bottom || '')}</div></div>`;
      if (g.allHints && g.allHints.length) html += `<div class="panel"><div class="p-title">🔎 全部提示</div>${g.allHints.map((h, i) => `<div class="soup-hint"><span class="soup-hnum">${i + 1}</span><span>${esc(h)}</span></div>`).join('')}</div>`;
      html += qaLog();
      html += `<div class="btn-row two"><button class="btn gold big" data-act="next">下一碗汤 →</button><button class="btn ghost big" data-act="swap">🔁 换一题</button></div>`;
      return html;
    }
    return html;
  }
};

// =====================================================================
// 21. 礼品拍卖会（AI 拍卖师）
// =====================================================================
const auctionUI = {
  active(g) { return g.phase === 'bidding' && g.lot && g.lot.leader ? [g.lot.leader] : []; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.aucKey !== g.round) { U.aucKey = g.round; U.aucEditing = false; U.aucName = ''; U.aucKw = ''; U.price = 0; U.lotIdx = g.lotIdx; }
    const sig = g.myGift ? g.myGift.name + '|' + g.myGift.kw : '';
    if (U.giftSig !== sig) { U.giftSig = sig; U.aucEditing = false; }
    if (U.phase !== g.phase) {
      if (g.phase === 'bidding') Sfx.pop();
      else if (g.phase === 'over') Sfx.win();
      else if (g.phase === 'gap' && g.lastResult) { if (g.lastResult.winner) Sfx.win(); else Sfx.pop(); }
      U.phase = g.phase; U.price = g.lot ? g.lot.price : 0; U.lotIdx = g.lotIdx;
    } else if (g.phase === 'bidding' && g.lot) {
      if (U.lotIdx !== g.lotIdx) { Sfx.pop(); U.lotIdx = g.lotIdx; U.price = g.lot.price; }
      else if (U.price !== g.lot.price) { Sfx.tick(); U.price = g.lot.price; }
    }
  },
  ui(C, act) {
    const U = C.U, g = C.g;
    if (act === 'aucSave') {
      const name = String(U.aucName || '').trim(), kw = String(U.aucKw || '').trim();
      if (!name) { C.toast('先写一下你的礼物 / 整活承诺是什么'); return true; }
      C.sendAct('setGift', { name, kw });
      U.aucEditing = false;
      return true;
    }
    if (act === 'aucEdit') {
      U.aucEditing = true;
      if (g.myGift) { U.aucName = g.myGift.name; U.aucKw = g.myGift.kw === '神秘' ? '' : g.myGift.kw; }
      C.rerender();
      return true;
    }
    return false;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm, U = C.U;
    let html = `<div class="round-pill">🔨 第 ${g.round} 届拍卖会${g.phase === 'prep' ? ` · 已准备 ${g.readyIds.length}/${g.total}` : ''} · 🤖 AI 拍卖师</div>`;
    html += aiBar('AI 拍卖师', g.ai);
    if (g.phase === 'prep') {
      html += `<div class="panel auc-prep"><div class="p-title">🎁 准备你的拍品</div><p class="mini-note">每人准备一份小礼物或整活承诺（比如「帮全桌倒一周垃圾」）。拍卖时只亮关键词，成交后才揭晓礼物内容！全员准备好后 AI 拍卖师自动开拍。</p>`;
      if (g.myGift && !U.aucEditing) {
        html += `<div class="auc-mygift"><div class="auc-mg-label">✅ 你的拍品已就位</div><div class="auc-mg-name">🎁 ${esc(g.myGift.name)}</div><div class="auc-mg-kw">🔮 关键词：${esc(g.myGift.kw)}</div><button class="link-btn" data-ui="aucEdit">修改拍品</button></div>`;
      } else {
        html += `<div class="tl-row"><div class="tl-row-top"><span class="tl-lab">🎁 礼物 / 整活承诺</span></div><input class="txt-in" type="text" data-ui="gin" data-k="aucName" maxlength="16" autocomplete="off" placeholder="比如：帮全桌倒一周垃圾" value="${esc(U.aucName || '')}"></div>`;
        html += `<div class="tl-row"><div class="tl-row-top"><span class="tl-lab">🔮 玄学关键词（2–3 个）</span></div><input class="txt-in" type="text" data-ui="gin" data-k="aucKw" maxlength="20" autocomplete="off" placeholder="比如：暴富 · 续命 · 社死" value="${esc(U.aucKw || '')}"></div>`;
        html += `<button class="btn primary big wide" data-ui="aucSave">✅ 确定拍品（之后还能改）</button><button class="btn ghost wide" data-act="randomGift" style="margin-top:8px">🎲 随机整活礼物</button>`;
      }
      html += `<div class="tst-prog">` + C.room.players.map((p) => `<span class="ans-chip ${g.readyIds.includes(p.id) ? 'on' : ''}">${C.av(p.id)}<span>${esc(p.name)}</span><span class="ans-mark">${g.readyIds.includes(p.id) ? '✓' : '…'}</span></span>`).join('') + `</div></div>`;
      if (C.isHost) html += `<button class="btn ghost wide" data-act="begin">🔨 提前开始拍卖（没准备的自动随机）</button>`;
      else html += waitBox('等全员准备好，AI 拍卖师会自动开拍… 还没填的赶紧准备');
      return html;
    }
    if (g.phase === 'bidding' && g.lot) {
      const lot = g.lot;
      const mine = lot.owner === me;
      const won = !!g.winners[me];
      const leader = lot.leader;
      const maxed = lot.price >= g.maxBid;
      html += `<div class="result-card tone-gold auc-lot deal-in"><div class="rc-kicker">第 ${g.lotIdx + 1}/${g.totalLots} 件拍品 · 主人：${esc(nm(lot.owner))}</div><div class="auc-kw">${esc(lot.kw)}</div><div class="rc-sub small">神秘拍品 · 成交后才揭晓礼物内容 · 每次加价 1 口</div></div>`;
      html += `<div class="panel auc-now"><div class="auc-price"><span class="auc-price-label">当前最高</span><span class="auc-price-val">${lot.price}<small> 口</small></span></div><div class="auc-leader">${leader ? `领先：<b>${esc(nm(leader))}</b> · 已出价 ${lot.bidCount} 次` : '还没人出价 · 起拍 1 口'}</div>`;
      if (mine) html += waitBox('这是你自己的拍品，不能拍，看兄弟们抢…');
      else if (won) html += waitBox('你已经拍得一件礼物了，把机会留给兄弟…');
      else if (leader === me) html += `<div class="act-zone done"><div class="az-title">💰 你当前领先：${lot.price} 口</div><div class="az-sub">等兄弟们加价，AI 拍卖师倒计时后自动落槌…</div></div>`;
      else if (maxed) html += `<div class="act-zone done"><div class="az-title">🔨 已封顶 ${g.maxBid} 口</div><div class="az-sub">不能再加价，AI 拍卖师马上落槌</div></div>`;
      else if (lot.eligibleIds.includes(me)) html += `<button class="btn primary big wide" data-act="bid">出价 ${lot.price + 1} 口${lot.price + 1 >= g.maxBid ? '（直接封顶）' : '（比最高多 1 口）'}</button>`;
      else html += waitBox('等 AI 拍卖师落槌…');
      html += `</div>`;
      if (lot.bids.length) html += `<div class="bid-hist auc-bids">${lot.bids.slice(-8).map((b) => `<span class="bh-item ${b.by === me ? 'me' : ''}">${esc(nm(b.by))}：${b.amount} 口</span>`).join('')}</div>`;
      if (C.isHost) html += `<button class="btn ghost wide" data-act="hammer">🔨 房主代拍：${leader ? `提前落槌（${esc(nm(leader))} ${lot.price} 口）` : '提前落槌（无人出价 → 流拍）'}</button>`;
      if (g.history.length) html += `<div class="last-strip">` + g.history.slice(-4).map((h) => `第${h.idx + 1}件：${h.passed ? '流拍' : esc(nm(h.winner)) + ' ' + h.price + ' 口'}`).join(' · ') + `</div>`;
      return html;
    }
    if (g.phase === 'gap') {
      const lr = g.lastResult;
      if (lr) {
        html += `<div class="result-card tone-${lr.winner ? 'gold' : 'warn'} deal-in"><div class="rc-kicker">🔨 第 ${lr.idx + 1}/${g.totalLots} 件拍品 · ${lr.winner ? '成交' : '流拍'}${lr.byAi ? ' · 倒计时落槌' : ''}</div><div class="rc-title">${lr.winner ? `${esc(nm(lr.winner))} 以 ${lr.price} 口拍得！` : '无人出价，流拍'}</div><div class="rc-sub">${lr.winner ? `先喝 ${lr.price} 口，再收下「${esc(lr.name)}」（原主人 ${esc(nm(lr.owner))}）` : `「${esc(lr.name)}」留在原主人 ${esc(nm(lr.owner))} 手里`}</div></div>`;
      }
      html += waitBox('🤖 AI 拍卖师正在请出下一件拍品…');
      if (g.history.length) html += `<div class="last-strip">` + g.history.slice(-4).map((h) => `第${h.idx + 1}件：${h.passed ? '流拍' : esc(nm(h.winner)) + ' ' + h.price + ' 口'}`).join(' · ') + `</div>`;
      return html;
    }
    if (g.phase === 'over') {
      html += `<div class="result-card tone-gold deal-in"><div class="rc-kicker">🔨 第 ${g.round} 届拍卖会圆满结束</div><div class="rc-title">🎉 成交！</div><div class="rc-sub">拍到的兄弟先喝了筹码，再去收礼物 / 兑现承诺</div></div>`;
      const wIds = Object.keys(g.winners);
      if (wIds.length) {
        html += `<div class="panel"><div class="p-title">🏆 成交榜</div><div class="psn-picks">` + wIds.map((pid) => {
          const w = g.winners[pid];
          return `<div class="psn-pick">${C.av(pid)}<span class="psn-pick-n">${esc(nm(pid))}</span><span class="psn-pick-v">${esc(w.name)} · ${w.price} 口 · 原主人 ${esc(nm(w.lotOwner))}</span></div>`;
        }).join('') + `</div></div>`;
      }
      if (g.lotsFinal) {
        html += `<div class="panel"><div class="p-title">🧾 全部拍品</div><div class="auc-final">` + g.lotsFinal.map((l, i) => `<div class="auc-frow ${l.winner ? '' : 'passed'}"><div class="auc-fhead"><span class="auc-fno">${i + 1}</span><b>${esc(l.name)}</b></div><div class="auc-fkw">关键词：${esc(l.kw)} · 主人 ${esc(nm(l.owner))}</div><div class="auc-fres">${l.winner ? `${esc(nm(l.winner))} 出价 ${l.price} 口成交 → 先喝 ${l.price} 口，再收下礼物` : `流拍${l.bids.length ? '' : '（无人出价）'}`}</div></div>`).join('') + `</div></div>`;
      }
      if (C.isHost) html += `<button class="btn gold big wide" data-act="again">🔄 再开一场拍卖会</button>`;
      else html += waitBox('等房主再开一场…');
      return html;
    }
    return html;
  }
};

// =====================================================================
// 22. 你是谁
// =====================================================================
const whoamiUI = {
  active(g) { return (g.phase === 'ask' || g.phase === 'guess') && g.turn ? [g.turn] : []; },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== g.phase || U.turn !== g.turn || U.turnNo !== g.turnNo) {
      if (g.phase === 'result' && g.guess) { if (g.guess.correct) Sfx.win(); else Sfx.lose(); }
      else if (g.phase === 'ask') Sfx.pop();
      else if (g.phase === 'over') Sfx.win();
      U.phase = g.phase; U.turn = g.turn; U.turnNo = g.turnNo;
    }
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const current = g.turn;
    let html = `<div class="round-pill">第 ${g.turnNo}/${g.totalTurns} 位 · 第 ${g.round}/${g.maxRounds} 圈</div>`;
    let hintLine = '';
    if (g.hintUsed) {
      const hs = g.hintLog.filter((h) => h.by === current && h.round === g.round);
      const h = hs[hs.length - 1];
      hintLine = `<div class="wa-hint">💡 已用提示：类别是「${esc(h ? h.cat : '?')}」</div>`;
    }
    if (g.phase === 'ask' || g.phase === 'guess') {
      if (g.youAreTurn) {
        html += `<div class="panel wa-mystery deal-in"><div class="wa-m-icon">🧐</div><div class="wa-m-title">你头上的词是什么？</div><div class="wa-m-sub">其他兄弟都看得到你的词，只有你看不到。<br>可以问他们只能用「是 / 不是」回答的问题。</div>`;
        if (hintLine) html += hintLine;
        else html += `<button class="btn ghost wide" data-act="hint">💡 要提示（公开类别，每张卡一次）</button>`;
        if (g.phase === 'ask') html += `<button class="btn primary big wide" data-act="toGuess" style="margin-top:10px">🤔 我大概知道了，开始猜（6 选 1）</button>`;
        html += `</div>`;
        if (g.phase === 'guess') {
          html += `<div class="act-zone"><div class="az-title">选一个你头上的词</div><div class="az-sub">猜错喝一口；猜对安全过关</div><div class="wa-opts">${g.options.map((o, i) => `<button class="wa-opt" data-act="guess" data-opt="${i}"><span class="wa-opt-w">${esc(o.w)}</span><span class="wa-opt-c">${esc(o.c)}</span></button>`).join('')}</div></div>`;
        }
      } else {
        const tw = g.turnWord;
        html += `<div class="panel wa-see deal-in"><div class="wa-see-label">👀 你看到的词（${esc(nm(current))} 自己看不到）</div><div class="wa-see-word">${esc(tw ? tw.w : '…')}</div><div class="wa-see-cat">${tw ? esc(tw.c) : ''}</div><div class="mini-note">帮 ${esc(nm(current))} 回答「是 / 不是」问题，别直接说出这个词！</div>${hintLine}</div>`;
        if (g.phase === 'ask') html += waitBox(`等 <b>${esc(nm(current))}</b> 提问，再决定要不要猜…`);
        else html += `<div class="wa-wait-opts">` + (g.options || []).map((o) => `<span class="pill">${esc(o.w)}</span>`).join('') + `</div>` + waitBox(`等 <b>${esc(nm(current))}</b> 从 6 个候选里选答案…`);
      }
      if (g.hintLog.length) {
        html += `<div class="panel"><div class="p-title">💡 提示记录</div><div class="bid-hist">` + g.hintLog.slice(-6).map((h) => `<span class="bh-item ${h.by === me ? 'me' : ''}">${esc(nm(h.by))} → 类别「${esc(h.cat)}」</span>`).join('') + `</div></div>`;
      }
      return html;
    }
    if (g.phase === 'result' && g.guess) {
      const r = g.guess;
      html += `<div class="result-card tone-${r.correct ? 'gold' : 'danger'} deal-in"><div class="rc-kicker">第 ${r.round} 圈 · ${esc(nm(current))} 的答案</div><div class="rc-title">${r.correct ? '🎉 猜对了！' : '❌ 没猜中，喝一口'}</div><div class="rc-sub">${r.correct ? `${esc(nm(current))} 头上的词就是「${esc(r.word)}」` : `${esc(nm(current))} 猜的是「${esc(r.pick)}」，正确答案是「${esc(r.word)}」`}${r.hint ? ' · 用了提示' : ''}</div></div>`;
      html += `<button class="btn gold big wide" data-act="next">${g.turnNo >= g.totalTurns ? '查看本局结算 →' : '下一位 →'}</button>`;
      return html;
    }
    if (g.phase === 'over') {
      html += `<div class="result-card tone-gold deal-in"><div class="rc-kicker">🏆 本局结算</div><div class="rc-title">全员猜完！</div><div class="rc-sub">每人 3 轮机会，猜错一次喝一口</div></div>`;
      html += `<div class="panel"><div class="p-title">🏷️ 所有人的词</div><div class="psn-picks">` + (g.allWords || []).map((x) => `<div class="psn-pick">${C.av(x.id)}<span class="psn-pick-n">${esc(nm(x.id))}</span><span class="psn-pick-v"><b>${esc(x.w)}</b> · ${esc(x.c)}</span></div>`).join('') + `</div></div>`;
      html += `<div class="panel"><div class="p-title">📊 战绩</div><div class="tst-votes">` + C.room.players.map((p) => {
        const hs = g.history.filter((h) => h.turnPid === p.id); const ok = hs.filter((h) => h.correct).length;
        return `<div class="tst-vrow"><span class="tst-vname">${C.av(p.id)}<span>${esc(p.name)}</span></span><span class="tst-vpick">✅ 猜对 ${ok} 次 · 🍺 猜错 ${hs.length - ok} 次</span></div>`;
      }).join('') + `</div></div>`;
      if (C.isHost) html += `<button class="btn gold big wide" data-act="again">🔄 再来一局</button>`;
      else html += waitBox('等房主再来一局…');
      return html;
    }
    return html;
  }
};

// =====================================================================
// 23. 酒桌大富翁
// =====================================================================
const MONO_CELL = (() => {
  const m = new Array(36).fill(null);
  for (let i = 0; i < 6; i++) m[(6 - 1) * 6 + (6 - 1 - i)] = i;
  for (let i = 0; i < 5; i++) m[(6 - 2 - i) * 6 + 0] = 6 + i;
  for (let i = 0; i < 5; i++) m[0 * 6 + (1 + i)] = 11 + i;
  for (let i = 0; i < 4; i++) m[(1 + i) * 6 + 5] = 16 + i;
  return m;
})();
const monopolyUI = {
  active(g) { return (g.phase === 'ready' || g.phase === 'buy' || g.phase === 'pick') && g.turn ? [g.turn] : []; },
  onState(C) {
    const g = C.g, U = C.U;
    const key = g.turnNo + ':' + (g.last ? [g.last.to, g.last.sum, g.last.kind, g.last.bought ? 1 : 0, g.last.detail, g.last.text].join('|') : '') + ':' + (g.phase === 'over' ? 'over' : '');
    if (U.monoKey !== key) {
      U.monoKey = key;
      if (g.phase === 'over') { if (g.final && g.final.losers.includes(C.you.id)) Sfx.lose(); else Sfx.win(); }
      else if (g.phase === 'pick') Sfx.reveal();
      else if (g.phase === 'buy') Sfx.pop();
      else if (g.last) { if (g.last.pk) Sfx.dice(); if (g.last.tone === 'danger' || g.last.tone === 'warn') Sfx.lose(); else Sfx.tick(); }
    }
    U.phase = g.phase;
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const ownedProps = (id) => Object.keys(g.props).filter((k) => g.props[k] === id).map(Number);
    const assetOf = (id) => (g.money[id] || 0) + ownedProps(id).reduce((s, k) => s + (MONOPOLY_BOARD[k].price || 0), 0);
    let html = `<div class="round-pill">第 ${g.round}/${g.maxRounds} 圈 · 第 ${g.turnNo}/${g.totalTurns} 掷</div>`;
    html += `<div class="panel mono-players">` + C.room.players.map((p) => {
      const pr = ownedProps(p.id);
      const acting = g.turn === p.id && g.phase !== 'over';
      return `<div class="mono-prow ${acting ? 'on' : ''} ${g.final && g.final.losers.includes(p.id) ? 'lose' : ''}"><span class="mono-pname">${C.av(p.id)}<span>${esc(p.name)}</span>${acting ? '<span class="tag gold">行动中</span>' : ''}</span><span class="mono-pmoney">💰 ${g.money[p.id]}<small> · 🏠 ${pr.length} 处 · 总资产 ${assetOf(p.id)}</small></span></div>`;
    }).join('') + `</div>`;
    // 棋盘
    let cells = '';
    for (let cell = 0; cell < 36; cell++) {
      const idx = MONO_CELL[cell];
      if (idx === null) continue;
      const r = Math.floor(cell / 6) + 1, c = (cell % 6) + 1;
      const t = MONOPOLY_BOARD[idx];
      const owner = g.props[idx] ? C.P(g.props[idx]) : null;
      const here = C.room.players.filter((p) => g.pos[p.id] === idx);
      const cur = g.turn && g.phase !== 'over' && g.pos[g.turn] === idx;
      cells += `<div class="mono-tile mono-${t.t} ${owner ? 'owned' : ''} ${cur ? 'cur' : ''}" style="grid-row:${r};grid-column:${c};${owner ? '--oc:' + owner.color : ''}">
        <span class="mt-ic">${t.ic}</span><span class="mt-n">${esc(t.n)}</span>
        ${t.t === 'prop' ? `<span class="mt-p">${t.price}${'•'.repeat(t.lvl || 0)}</span>` : ''}
        ${owner ? `<span class="mt-owner">${esc(firstChar(owner.name))}</span>` : ''}
        ${here.length ? `<span class="mt-toks">${here.map((p) => `<i style="background:${p.color}" title="${esc(p.name)}"></i>`).join('')}</span>` : ''}
      </div>`;
    }
    const center = `<div class="mono-center" style="grid-row:2/6;grid-column:2/6">
      ${g.last ? `<div class="mc-dice"><span>🎲 ${g.last.d1}</span><i>+</i><span>${g.last.d2}</span><i>=</i><b>${g.last.sum}</b></div>` : `<div class="mc-logo">🎲</div>`}
      <div class="mc-turn">${g.phase === 'over' ? '本局结束' : (g.phase === 'ready' ? `轮到 ${esc(nm(g.turn))}` : (g.phase === 'buy' ? `买地？${esc(nm(g.turn))}` : `点将：${esc(nm(g.turn))}`))}</div>
      ${g.last && g.last.passedGo ? '<div class="mc-note">经过起点 +200</div>' : ''}
    </div>`;
    html += `<div class="mono-board">${cells}${center}</div>`;
    // 最近事件
    if (g.last) {
      const l = g.last;
      html += `<div class="panel mono-ev tone-${l.tone || 'safe'} deal-in"><div class="mono-ev-t">${esc(l.text)}</div>${l.card ? `<div class="mono-ev-card">${esc(l.card.icon)} ${l.card.deck === 'chance' ? '机会卡' : '命运卡'}：${esc(l.card.text)}</div>` : ''}${l.pk ? `<div class="mono-ev-pk"><span class="pk-side">房东 ${C.av(l.pk.landlord)}<b>${l.pk.dl}</b></span><span class="pk-vs">VS</span><span class="pk-side">访客 ${C.av(l.pk.visitor)}<b>${l.pk.dv}</b></span></div>` : ''}${l.detail ? `<div class="mono-ev-d">${esc(l.detail)}</div>` : ''}</div>`;
    }
    // 操作区
    if (g.phase === 'ready') {
      if (g.turn === me) html += `<div class="act-zone"><div class="az-title">🎲 轮到你了</div><div class="az-sub">掷两粒骰子前进；每经过或落到起点领 200 元</div><button class="btn primary big wide" data-act="roll">掷骰子</button></div>`;
      else html += waitBox(`等 <b>${esc(nm(g.turn))}</b> 掷骰子…`);
    } else if (g.phase === 'buy' && g.buy) {
      const t = MONOPOLY_BOARD[g.buy.tile];
      html += `<div class="act-zone"><div class="az-title">🏠 要不要买下「${esc(t.n)}」？</div><div class="az-sub">售价 ${g.buy.price} 元 · 等级 ${'★'.repeat(t.lvl)}（别人踩到要喝 ${t.lvl} 口，但会先和你掷骰 PK）</div>`;
      if (g.turn === me) html += `<div class="btn-row two"><button class="btn primary big" data-act="buy" ${g.buy.canAfford ? '' : 'disabled'}>买下（-${g.buy.price}）</button><button class="btn ghost big" data-act="skip">路过不买</button></div>`;
      else if (C.isHost) html += `<button class="link-btn" data-act="skip">帮 ${esc(nm(g.turn))} 选「路过不买」</button>`;
      else html += waitBox(`等 <b>${esc(nm(g.turn))}</b> 决定买不买…`);
      html += `</div>`;
    } else if (g.phase === 'pick' && g.pick) {
      html += `<div class="act-zone"><div class="az-title">🎯 ${esc(g.pick.card)}</div>`;
      if (g.pick.by === me) html += `<div class="az-sub">选一位兄弟喝一口：</div>${pickGrid(C, g.pick.targets, 'pickTarget')}`;
      else html += waitBox(`等 <b>${esc(nm(g.pick.by))}</b> 点将…`);
      html += `</div>`;
    } else if (g.phase === 'over' && g.final) {
      const medals = ['🥇', '🥈', '🥉'];
      html += `<div class="result-card tone-gold deal-in"><div class="rc-kicker">🏁 本局结束 · 资产排名</div><div class="rc-title">${g.final.losers.length > 1 ? '并列垫底' : '垫底的兄弟'}喝一口</div><div class="rc-sub">${g.final.losers.map((id) => esc(nm(id))).join('、')} 总资产最低，各喝一口</div></div>`;
      html += `<div class="panel"><div class="p-title">💰 资产排行</div><div class="mono-final">` + g.final.assets.map((a, i) => `<div class="mono-frow ${g.final.losers.includes(a.id) ? 'lose' : ''}"><span class="mono-frank">${medals[i] || (i + 1)}</span><span class="mono-fname">${C.av(a.id)}<span>${esc(nm(a.id))}</span></span><span class="mono-fval"><b>${a.total}</b> 元<small>现金 ${a.money} · 地产 ${a.props.length} 处${a.props.length ? '（' + a.props.map((k) => MONOPOLY_BOARD[k].n).join('、') + '）' : ''}</small></span>${g.final.losers.includes(a.id) ? '<span class="tag red">🍺 喝一口</span>' : ''}</div>`).join('') + `</div></div>`;
      if (C.isHost) html += `<button class="btn gold big wide" data-act="again">🔄 再来一局</button>`;
      else html += waitBox('等房主再来一局…');
    }
    if (g.log.length) html += `<div class="panel"><div class="p-title">📜 动态</div><div class="log-list">` + g.log.slice(-6).slice().reverse().map((x) => `<div class="log-item">第 ${x.round} 圈 · ${esc(x.text)}</div>`).join('') + `</div></div>`;
    return html;
  }
};

// =====================================================================
// 24. 狼人杀
// =====================================================================
const WW_ICON = { wolf: '🐺', seer: '🔮', witch: '🧪', hunter: '🔫', civil: '👤' };
const WW_NAME = { wolf: '狼人', seer: '预言家', witch: '女巫', hunter: '猎人', civil: '平民' };
const WW_DESC = {
  wolf: '每晚和队友一起刀一名好人；白天藏好身份',
  seer: '每晚查验一人是好人还是狼人',
  witch: '解药和毒药各一瓶，每晚最多用一瓶；被毒死的猎人不能开枪',
  hunter: '被狼刀或被投票出局时可以开枪带走一名存活玩家',
  civil: '没有技能，靠发言和投票找出狼人'
};
const werewolfUI = {
  active(g) {
    if (g.phase === 'night') return g.wolf && g.wolf.lead ? [g.wolf.lead] : [];
    if (g.phase === 'hunter' && g.hunter && g.hunter.youAreHunter) return [g.hunter.by];
    return [];
  },
  onState(C) {
    const g = C.g, U = C.U;
    if (U.phase !== g.phase || U.round !== g.round) {
      const prev = U.phase;
      if (g.phase === 'final') { if (g.losers.includes(C.you.id)) Sfx.lose(); else Sfx.win(); }
      else if (g.phase === 'dawn') { if (g.lastNight && g.lastNight.deaths.length) Sfx.bang(); else Sfx.pop(); }
      else if (g.phase === 'vote') Sfx.pop();
      else if (g.phase === 'reveal') { if (g.voteResult && g.voteResult.eliminated) Sfx.bang(); else Sfx.pop(); }
      else if (g.phase === 'hunter') Sfx.bang();
      else if (g.phase === 'night' && prev) Sfx.tick();
      U.phase = g.phase; U.round = g.round;
    }
  },
  render(C) {
    const g = C.g, me = C.you.id, nm = C.nm;
    const roleIc = (r) => WW_ICON[r] || '❓';
    const roleNm = (r) => WW_NAME[r] || r;
    const phaseLabel = { night: `🌙 第 ${g.round} 夜`, dawn: `🌅 第 ${g.round} 天天亮了`, discuss: `☀️ 第 ${g.round} 天 · 讨论`, vote: `🗳️ 第 ${g.round} 天 · 投票`, reveal: `📢 第 ${g.round} 天 · 投票结果`, hunter: '🔫 猎人开枪', final: '🎉 游戏结束' }[g.phase] || '';
    let html = `<div class="round-pill">${phaseLabel}</div>`;
    html += aiBar('AI 法官', g.ai);
    html += `<div class="ww-strip"><span class="ww-strip-l">存活 ${g.alive.length}/${g.total}</span><div class="ww-chips">${g.order.map((id) => g.alive.includes(id) ? C.chip(id) : `<span class="tchip ww-out">${C.av(id, 'xs')}<span class="tc-name">${esc(nm(id))}</span></span>`).join('')}</div></div>`;
    if (!g.youAlive && g.phase !== 'final') html += `<div class="uc-notice">👻 你已出局，安静旁观，不能发言和投票</div>`;
    if (g.phase === 'night') {
      if (!g.youAlive) {
        if (g.wolf) html += `<div class="panel ww-night"><div class="p-title">🐺 狼队观战</div><div class="mini-note">主刀狼：${esc(nm(g.wolf.lead))} · 今晚目标：${g.wolf.yourPick ? esc(nm(g.wolf.yourPick)) : '还没选'}</div></div>`;
        else html += waitBox('🌙 天黑了… 你已出局，安静等待天亮（AI 法官会自动推进）');
      } else if (g.wolf) {
        const w = g.wolf;
        html += `<div class="panel ww-night ww-wolf"><div class="p-title">🐺 狼人行动</div>`;
        if (w.lead === me) {
          html += `<div class="az-title">你是主刀狼：选今晚要刀的人</div>` + (w.yourPick ? `<div class="ww-picked">当前目标：<b>${esc(nm(w.yourPick))}</b>（女巫行动前可以改）</div>` : '') + pickGrid(C, w.targets, 'wolfKill');
        } else {
          html += waitBox(`等主刀狼 <b>${esc(nm(w.lead))}</b> 选目标…`) + (w.yourPick ? `<div class="ww-picked">队友已选目标：<b>${esc(nm(w.yourPick))}</b></div>` : '');
        }
        html += `</div>`;
      } else if (g.seer) {
        const s = g.seer;
        html += `<div class="panel ww-night ww-seer"><div class="p-title">🔮 预言家查验</div>`;
        if (s.pick === null) html += `<div class="az-title">选一位玩家，看穿他的身份</div>` + pickGrid(C, s.targets, 'seerCheck');
        else if (s.result) html += `<div class="result-card tone-${s.result.isWolf ? 'danger' : 'safe'} deal-in"><div class="rc-kicker">🔮 查验结果</div><div class="rc-title">${esc(nm(s.result.target))} 是 ${s.result.isWolf ? '🐺 狼人！' : '👤 好人'}</div></div>` + waitBox('等其他人行动完自动天亮（AI 法官会倒计时）…');
        if (s.checks.length) html += `<div class="bid-hist" style="margin-top:10px">` + s.checks.map((c) => `<span class="bh-item ${c.isWolf ? 'me' : ''}">第${c.round}夜：${esc(nm(c.target))} ${c.isWolf ? '🐺 狼' : '👤 好人'}</span>`).join('') + `</div>`;
        html += `</div>`;
      } else if (g.witch) {
        const wi = g.witch;
        html += `<div class="panel ww-night ww-witch"><div class="p-title">🧪 女巫用药</div>`;
        if (wi.done) html += waitBox('今晚你已经行动过了，等其他人…');
        else if (wi.victim === null) html += waitBox('等狼人先选好目标…（AI 法官会倒计时）');
        else {
          html += `<div class="ww-victim">今晚被狼人刀的是：<b>${esc(nm(wi.victim))}</b></div>`;
          if (wi.heal) html += `<button class="btn primary big wide" data-act="witchAct" data-use="heal">💊 用解药救 ${esc(nm(wi.victim))}</button>`;
          else html += `<div class="ww-used">💊 解药已用完</div>`;
          if (wi.poison) {
            html += `<div class="ww-poison"><div class="az-sub">或者用毒药毒一位（被毒死的猎人不能开枪）：</div><div class="pick-grid">` + wi.targets.map((id) => { const p = C.P(id); const col = p ? p.color : '#888'; return `<button class="pick-btn" data-act="witchAct" data-use="poison" data-target="${esc(id)}" style="--pc:${col}"><span class="pav" style="background:${col}">${esc(firstChar(p ? p.name : '?'))}</span><span class="pick-name">${esc(p ? p.name : '?')}</span></button>`; }).join('') + `</div></div>`;
          } else html += `<div class="ww-used">🧪 毒药已用完</div>`;
          html += `<button class="btn ghost wide" data-act="witchAct" data-use="none" style="margin-top:10px">不用药，跳过</button>`;
        }
        html += `</div>`;
      } else {
        html += waitBox('🌙 天黑了，闭眼睡觉… 等狼人、预言家、女巫行动完自动天亮');
      }
      if (C.isHost) html += `<button class="link-btn" data-act="forceNight">房主帮忙：跳过挂机玩家，直接结算天亮（AI 法官到点也会自动处理）</button>`;
    }
    if (g.phase === 'dawn') {
      const ln = g.lastNight;
      const deaths = ln ? ln.deaths : [];
      let sub = '';
      if (ln) {
        if (deaths.length === 0) sub = ln.saved ? '女巫用解药救回了被刀的人，全场平安' : (ln.hadKill ? '被刀的人被救下了' : '狼人今晚没有刀人');
        else sub = ln.saved ? '女巫救了一个人，但仍有人倒牌' : (ln.hadKill ? '狼人得手了' : '有人倒牌');
        if (ln.shot) sub += ` · 猎人 ${esc(nm(ln.shot.by))} 临死开枪带走了 ${esc(nm(ln.shot.target))}`;
      }
      html += `<div class="result-card tone-${deaths.length ? 'danger' : 'safe'} deal-in"><div class="rc-kicker">🌅 第 ${g.round} 天天亮了</div><div class="rc-title">${deaths.length ? `昨晚倒牌：${deaths.map((id) => esc(nm(id))).join('、')}` : '昨晚是平安夜'}</div><div class="rc-sub">${sub}${deaths.length ? '<br>（出局者身份暂不公开）' : ''}</div>${deaths.length ? `<div class="rc-targets">${deaths.map((id) => C.chip(id, 'hit')).join('')}</div>` : ''}</div>`;
      html += `<button class="btn primary big wide" data-act="toDiscuss">进入白天讨论 →</button><p class="mini-note">🤖 AI 法官马上自动进入讨论；任意玩家也可以点按钮提前。</p>`;
    }
    if (g.phase === 'discuss') {
      html += `<div class="panel ww-discuss"><div class="p-title">☀️ 白天讨论 · 第 ${g.round} 天</div><div class="uc-alive">存活 ${g.alive.length} 人：${g.alive.map((id) => C.chip(id)).join('')}</div><p class="mini-note">大家现场讨论：昨晚谁最可疑？AI 法官倒计时结束自动开始投票。</p></div>`;
      html += `<button class="btn primary big wide" data-act="toVote">讨论完了，开始投票 →</button><p class="mini-note">任意存活玩家都可以提前结束讨论；不点的话 AI 法官到点自动开投票。</p>`;
    }
    if (g.phase === 'vote' && g.vote) {
      const v = g.vote;
      const prog = `<div class="uc-prog">已投票 ${v.votedIds.length}/${v.totalVoters}（投票内容保密）· 全部投完或 AI 法官倒计时结束自动计票</div>`;
      if (!g.youAlive) html += waitBox('你已出局，不能投票，安静看戏…') + prog;
      else if (v.myVote !== null) html += `<div class="act-zone done"><div class="az-title">${v.myVote === '' ? '✅ 你已弃票' : `🗳️ 你已投票给 ${esc(nm(v.myVote))}`}</div><div class="az-sub">已保密，不能改票 · 等其他人投完…</div></div>` + prog;
      else {
        html += `<div class="act-zone"><div class="az-title">🗳️ 投票放逐一人</div><div class="az-sub">所有存活玩家同时暗投，全部投完自动公开；不能投自己，也可以弃票</div>${pickGrid(C, v.targets, 'vote')}<button class="btn ghost wide" data-act="vote" data-target="" style="margin-top:10px">弃票（不投任何人）</button></div>` + prog;
      }
      if (C.isHost && v.votedIds.length > 0 && v.votedIds.length < v.totalVoters) html += `<button class="link-btn" data-act="forceVote">房主帮忙：不等了，按已投票数计票</button>`;
    }
    if (g.phase === 'reveal' && g.voteResult) {
      const vr = g.voteResult;
      const out = !!vr.eliminated;
      const title = out ? `${esc(nm(vr.eliminated))} 被放逐` : (vr.max <= 0 ? '全员弃票，无人出局' : '平票！无人出局');
      const sub = out ? `身份是 ${roleIc(vr.role)} ${roleNm(vr.role)}${vr.role === 'hunter' ? ' · 猎人可以开枪带走一人' : ''}` : '平票或无人投票时，本轮无人出局';
      html += `<div class="result-card tone-${out ? 'danger' : 'gold'} deal-in"><div class="rc-kicker">📢 第 ${vr.round} 天投票结果</div><div class="rc-title">${title}</div><div class="rc-sub">${sub}</div></div>`;
      html += `<div class="panel"><div class="p-title">🗳️ 票型公开</div><div class="tst-votes">` + vr.counts.map((c) => `<div class="tst-vrow ${out && c.id === vr.eliminated ? 'bad' : ''}"><span class="tst-vname">${C.av(c.id)}<span>${esc(nm(c.id))}</span></span><span class="tst-vpick">${c.voters.length ? c.voters.map((id) => esc(nm(id))).join('、') : '—'}</span><span class="tst-vmark">${c.n} 票</span></div>`).join('') + (vr.abstain.length ? `<div class="last-strip">弃票：${vr.abstain.map((id) => esc(nm(id))).join('、')}</div>` : '') + `</div></div>`;
      html += `<button class="btn primary big wide" data-act="continue">天黑请闭眼 → 第 ${g.round + 1} 夜</button><p class="mini-note">🤖 AI 法官马上自动进入下一夜；任意玩家也可以点按钮提前。</p>`;
    }
    if (g.phase === 'hunter' && g.hunter) {
      const h = g.hunter;
      html += `<div class="result-card tone-danger deal-in"><div class="rc-kicker">🔫 猎人开枪</div><div class="rc-title">${esc(nm(h.by))} 亮出猎人身份</div><div class="rc-sub">${h.source === 'night' ? '夜里倒牌，可以带走一名存活玩家' : '被投票放逐，可以带走一名存活玩家'} · 超时 AI 法官视为放弃</div></div>`;
      if (h.youAreHunter) html += `<div class="act-zone"><div class="az-title">🎯 选一位存活玩家带走（或放弃）</div>${pickGrid(C, g.alive, 'hunterShoot')}<button class="btn ghost wide" data-act="hunterPass" style="margin-top:10px">放弃开枪</button></div>`;
      else {
        html += waitBox(`等猎人 <b>${esc(nm(h.by))}</b> 决定… AI 法官会倒计时`);
        if (C.isHost) html += `<button class="link-btn" data-act="hunterPass">房主帮忙：帮猎人放弃开枪</button>`;
      }
    }
    if (g.phase === 'final') {
      const good = g.winner === 'good';
      html += `<div class="result-card tone-${good ? 'gold' : 'danger'} deal-in"><div class="rc-kicker">🎉 游戏结束</div><div class="rc-title">${good ? '☀️ 好人阵营获胜！' : '🐺 狼人阵营获胜！'}</div><div class="rc-sub">输的一方各喝一口：${g.losers.map((id) => esc(nm(id))).join('、')}</div><div class="rc-targets">${g.losers.map((id) => C.chip(id, 'hit')).join('')}</div></div>`;
      html += `<div class="panel"><div class="p-title">🎭 全员身份</div><div class="ww-roles">` + g.order.map((id) => { const r = g.roles[id]; const dead = !g.alive.includes(id); return `<div class="ww-rrow ${dead ? 'dead' : ''} ${id === me ? 'me' : ''}"><span class="ww-rname">${C.av(id)}<span>${esc(nm(id))}</span>${id === me ? '<span class="tag me">我</span>' : ''}</span><span class="ww-rrole ww-rr-${r}">${roleIc(r)} ${roleNm(r)}</span><span class="ww-rstate">${dead ? '出局' : '存活'}</span></div>`; }).join('') + `</div></div>`;
      if (C.isHost) html += `<button class="btn gold big wide" data-act="again">🔄 再来一局（重新发牌）</button>`;
      else html += waitBox('等房主再来一局…');
    }
    if (g.myRole && g.phase !== 'final') {
      html += `<div class="panel ww-role ww-role-${g.myRole}"><div class="ww-role-main"><span class="ww-role-ic">${roleIc(g.myRole)}</span><div><div class="ww-role-name">你的身份：${roleNm(g.myRole)}${g.youAlive ? '' : '（已出局）'}</div><div class="ww-role-desc">${WW_DESC[g.myRole] || ''}</div></div></div>`;
      if (g.myRole === 'wolf' && g.wolf) {
        const mates = g.wolf.mates.filter((id) => id !== me);
        html += `<div class="ww-mates">狼队友：${mates.length ? mates.map((id) => `<span class="ww-mate">${C.av(id)}<b>${esc(nm(id))}</b>${g.alive.includes(id) ? '' : '（出局）'}</span>`).join(' ') : '只有你一头狼'}</div>`;
      }
      html += `</div>`;
    }
    if (g.log && g.log.length) {
      html += `<div class="panel"><div class="p-title">📜 局势记录</div><div class="log-list">` + g.log.slice(-5).slice().reverse().map((l) => {
        if (l.type === 'night') return `<div class="log-item">🌙 第 ${l.round} 夜：${l.deaths.length ? '倒牌 ' + l.deaths.map((id) => esc(nm(id))).join('、') : '平安夜'}</div>`;
        if (l.type === 'vote') return `<div class="log-item">🗳️ 第 ${l.round} 天：${l.eliminated ? `放逐 ${esc(nm(l.eliminated))}（${roleIc(l.role)} ${roleNm(l.role)}）` : '平票 / 无人出局'}</div>`;
        return `<div class="log-item">🔫 ${esc(nm(l.by))} 开枪带走 ${esc(nm(l.target))}</div>`;
      }).join('') + `</div></div>`;
    }
    return html;
  }
};

const UI = {
  wheel: wheelUI, number: numberUI, hot: hotUI, dice789: dice789UI, revolver: revolverUI,
  rps: rpsUI, never: neverUI, truth: truthUI, undercover: ucUI, liar: liarUI, poker: pokerUI,
  poison: poisonUI, taste: tasteUI, truthlie: truthlieUI, intro: introUI, mismatch: mismatchUI,
  addword: addwordUI, impression: impressionUI, alarm: alarmUI, soup: soupUI, auction: auctionUI,
  whoami: whoamiUI, monopoly: monopolyUI, werewolf: werewolfUI
};

export function renderGame(C) {
  const g = C.g;
  if (!g || g.error || !UI[g.id]) {
    return playerStrip(C, []) + `<div class="panel"><div class="p-title">这款游戏出了点小状况</div><div class="mini-note">等房主结束本局，回大厅换一款试试。</div></div>`;
  }
  const ui = UI[g.id];
  let active = [];
  try { active = ui.active ? ui.active(g) || [] : []; } catch (e) {}
  return playerStrip(C, active) + `<div class="game-body">${ui.render(C)}</div>` + NEXT_BAR;
}
// 通用「直接开下一局」：所有游戏底部都有，任意玩家都能点，不用把当前这一局在手机上走完（服务端 action: nextGame）
const NEXT_BAR = `<div class="next-bar"><button class="btn ghost wide" data-ui="askNextRound">⏭ 直接开下一局</button><p class="mini-note">线下已经玩完这一轮？不用等手机流程走完，任意玩家点这里就能立刻重新开一局（罚酒榜分数保留）。</p></div>`;
export function gameOnState(C) {
  const g = C.g;
  if (!g || !UI[g.id]) return;
  try { if (UI[g.id].onState) UI[g.id].onState(C); } catch (e) {}
}
export function gameUi(C, act, el) {
  const g = C.g;
  if (!g || !UI[g.id] || !UI[g.id].ui) return false;
  try { return UI[g.id].ui(C, act, el) === true; } catch (e) { return false; }
}
export function renderGameSheet(C) {
  const g = C.g;
  if (!g || !UI[g.id] || !UI[g.id].sheet) return '';
  try { return UI[g.id].sheet(C); } catch (e) { return ''; }
}
