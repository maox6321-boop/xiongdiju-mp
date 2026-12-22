// 11 款酒桌游戏的服务端权威逻辑：每个人收到的是“个性化视图”，私密信息互不可见
import {
  WHEEL_ITEMS, TRUTH_CARDS, DARE_CARDS, NEVER_CARDS,
  UNDERCOVER_PAIRS, POKER_EFFECTS, POKER_RANK_ORDER, POKER_SUITS,
  TASTE_FOODS, TRUTHLIE_DEFAULTS, INTRO_DEFAULTS, MISMATCH_PAIRS, ADDWORD_BASES, ADDWORD_BAN,
  IMPRESSION_QUESTIONS, ALARM_QUESTIONS, SOUP_PUZZLES, SOUP_QA, AUCTION_GIFTS, AUCTION_KEYWORDS,
  WHO_WORDS, MONOPOLY_BOARD, MONOPOLY_CHANCE, MONOPOLY_FATE
} from './shared.mjs';

const ENV_MS = (k, d) => {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && v > 0 ? v : d;
};
const T_WHEEL = ENV_MS('T_WHEEL', 4200);
const T_D789 = ENV_MS('T_D789', 850);
const T_REV = ENV_MS('T_REV', 1000);

// ---------- 内置 AI 主持人（规则驱动，不依赖外部大模型 / API Key） ----------
// 海龟汤 AI 汤主、礼品拍卖会 AI 拍卖师、谁是卧底 AI 主持、狼人杀 AI 法官：由服务端定时器自动推进流程
const AI_MS = {
  aucStart: ENV_MS('T_AUC_START', 1800),     // 全员准备好后自动开拍
  aucOpen: ENV_MS('T_AUC_OPEN', 14000),      // 新拍品上场后无人出价的流拍倒计时
  aucHammer: ENV_MS('T_AUC_HAMMER', 8000),   // 每次加价后的落槌倒计时
  aucMaxWait: ENV_MS('T_AUC_MAXWAIT', 1800), // 封顶 8 口后自动落槌
  aucGap: ENV_MS('T_AUC_GAP', 2600),         // 成交结果展示后请出下一件
  ucDeal: ENV_MS('T_UC_DEAL', 45000),        // 看词超时自动开始
  ucDiscuss: ENV_MS('T_UC_DISCUSS', 90000),  // 讨论超时自动投票
  ucVote: ENV_MS('T_UC_VOTE', 45000),        // 投票超时按已投票数计票
  ucNext: ENV_MS('T_UC_NEXT', 8000),         // 出局结果展示后自动下一轮
  wwNight: ENV_MS('T_WW_NIGHT', 60000),      // 夜晚超时 AI 法官代为处理
  wwDawn: ENV_MS('T_WW_DAWN', 14000),        // 天亮播报后自动讨论
  wwDiscuss: ENV_MS('T_WW_DISCUSS', 120000), // 讨论超时自动投票
  wwVote: ENV_MS('T_WW_VOTE', 60000),        // 投票超时按已投票数计票
  wwNext: ENV_MS('T_WW_NEXT', 14000),        // 放逐结果展示后自动天黑
  wwHunter: ENV_MS('T_WW_HUNTER', 30000)     // 猎人超时视为放弃
};
const aiSec = (ms) => Math.max(1, Math.round(ms / 1000));
// 同一局只允许一个 AI 自动计时器生效：每次 aiLater / aiCancel 都会换掉令牌，旧定时器到点后自动作废
function aiCancel(g) { g._aiTok = {}; }
function aiLater(room, g, ctx, ms, fn) {
  const tok = {};
  g._aiTok = tok;
  ctx.later(room, ms, () => {
    if (g._aiTok !== tok) return;
    fn();
    ctx.broadcast(room);
  });
}

// ---------- 通用小工具 ----------
const IDS = (room) => room.players.map((p) => p.id);
const find = (room, id) => room.players.find((p) => p.id === id);
const has = (room, id) => !!find(room, id);
const nameOf = (room, id) => {
  const p = find(room, id);
  return p ? p.name : '?';
};
const nextId = (room, id, step = 1) => {
  const a = IDS(room);
  const i = a.indexOf(id);
  if (i < 0) return a[0];
  return a[((i + step) % a.length + a.length) % a.length];
};
const rotatedAfter = (room, id) => {
  const a = IDS(room);
  const i = a.indexOf(id);
  return a.slice(i + 1).concat(a.slice(0, i));
};
const rotatedFrom = (room, id) => {
  const a = IDS(room);
  const i = a.indexOf(id);
  if (i < 0) return a.slice();
  return a.slice(i).concat(a.slice(0, i));
};
const isHost = (room, p) => room.hostId === p.id;
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
const rndInt = (n) => Math.floor(Math.random() * n);
const rndPick = (room) => {
  const a = IDS(room);
  return a[rndInt(a.length)];
};
const rollDie = () => 1 + rndInt(6);
const range = (n) => Array.from({ length: n }, (_, i) => i);
const emptyCheck = (room) => room.players.length < 2;
const truthy = (v) => v === true || v === 1 || v === '1' || v === 'true';

export const GAME_SRV = {};

// =====================================================================
// 1. 命运转盘
// =====================================================================
GAME_SRV.wheel = {
  init(room) {
    return { turn: rndPick(room), phase: 'ready', spin: null, result: null, nextTurn: null, round: 0, _idx: null };
  },
  view(room, g) {
    const base = { turn: g.turn, phase: g.phase, round: g.round };
    if (g.phase === 'spinning') return Object.assign(base, { spin: { by: g.spin.by, endsAt: g.spin.endsAt, duration: g.spin.duration } });
    if (g.phase === 'pick') {
      const it = WHEEL_ITEMS[g.result.idx];
      return Object.assign(base, {
        pick: {
          by: g.result.who, idx: g.result.idx, label: it.label, amount: it.amount,
          targets: IDS(room).filter((id) => id !== g.result.who)
        },
        result: null
      });
    }
    return Object.assign(base, { result: g.result ? Object.assign({}, g.result) : null });
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'spin') {
      if (g.phase === 'spinning') return '转盘正在转，别急';
      if (g.phase === 'pick') return '先把点将选完';
      if (g.phase === 'result') return '先看结果，点「继续」再转下一轮';
      if (p.id !== g.turn) return '还没轮到你，等 ' + nameOf(room, g.turn) + ' 来转';
      const idx = rndInt(WHEEL_ITEMS.length);
      const now = ctx.now();
      g.phase = 'spinning';
      g.spin = { by: p.id, startedAt: now, endsAt: now + T_WHEEL, duration: T_WHEEL };
      g._idx = idx;
      g.result = null;
      const who = p.id;
      ctx.later(room, T_WHEEL, () => {
        if (g.phase !== 'spinning' || g._idx !== idx) return;
        const it = WHEEL_ITEMS[idx];
        const res = { idx, who, type: it.type, amount: it.amount || '', label: it.label, detail: '', targets: [], pickedBy: null };
        if (it.type === 'self') {
          ctx.addScore(room, who, 1); res.targets = [who];
          res.detail = nameOf(room, who) + ' 自己喝' + it.amount;
        } else if (it.type === 'left') {
          const t = nextId(room, who, 1); ctx.addScore(room, t, 1); res.targets = [t];
          res.detail = '左邻 ' + nameOf(room, t) + ' 喝' + it.amount;
        } else if (it.type === 'right') {
          const t = nextId(room, who, -1); ctx.addScore(room, t, 1); res.targets = [t];
          res.detail = '右邻 ' + nameOf(room, t) + ' 喝' + it.amount;
        } else if (it.type === 'all') {
          const all = IDS(room); all.forEach((id) => ctx.addScore(room, id, 1)); res.targets = all;
          res.detail = '全场 ' + all.length + ' 位兄弟各喝' + it.amount;
        } else if (it.type === 'safe') {
          res.detail = '免死金牌到手！这轮安全，看别人喝。';
        } else if (it.type === 'pick') {
          res.detail = nameOf(room, who) + ' 正在点将…';
        }
        g.result = res;
        g.nextTurn = nextId(room, who, 1);
        if (it.type === 'pick') {
          g.phase = 'pick';
        } else {
          g.phase = 'result';
          g.turn = g.nextTurn;
        }
        ctx.broadcast(room);
      });
      return true;
    }
    if (a === 'pickTarget') {
      if (g.phase !== 'pick' || !g.result) return '现在不需要点将';
      if (p.id !== g.result.who) return '只有点将的兄弟能选人';
      const t = String(msg.target || '');
      if (!has(room, t) || t === g.result.who) return '要选一位其他的兄弟';
      ctx.addScore(room, t, 1);
      g.result.targets = [t];
      g.result.pickedBy = g.result.who;
      g.result.detail = nameOf(room, g.result.who) + ' 点将 → ' + nameOf(room, t) + ' 喝' + g.result.amount;
      g.phase = 'result';
      g.turn = g.nextTurn;
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'result') return false;
      g.phase = 'ready';
      g.result = null;
      g.spin = null;
      g.turn = g.nextTurn || g.turn;
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 2. 数字炸弹
// =====================================================================
GAME_SRV.number = {
  init(room) {
    return { bomb: 1 + rndInt(100), lo: 0, hi: 101, turn: rndPick(room), phase: 'play', last: null, log: [], round: 1 };
  },
  view(room, g) {
    return {
      phase: g.phase, turn: g.turn, lo: g.lo, hi: g.hi, remain: g.hi - g.lo - 1,
      last: g.last, log: g.log.slice(-8), round: g.round,
      bomb: g.phase === 'boom' ? g.bomb : null
    };
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'guess') {
      if (g.phase !== 'play') return '炸弹已经炸了，点「再来一局」';
      if (p.id !== g.turn) return '还没轮到你，等 ' + nameOf(room, g.turn) + ' 猜';
      const n = Number(msg.n);
      if (!Number.isInteger(n)) return '请输入一个整数';
      if (n <= g.lo || n >= g.hi) return '只能猜 ' + (g.lo + 1) + '–' + (g.hi - 1) + ' 之间的数字';
      if (n === g.bomb) {
        ctx.addScore(room, p.id, 1);
        g.phase = 'boom';
        g.last = { by: p.id, n, hit: true, lo: g.lo, hi: g.hi };
        g.log.push({ by: p.id, n, hit: true });
        return true;
      }
      const dir = n < g.bomb ? 'up' : 'down';
      if (n < g.bomb) g.lo = n; else g.hi = n;
      g.last = { by: p.id, n, hit: false, dir, lo: g.lo, hi: g.hi };
      g.log.push({ by: p.id, n, hit: false, dir });
      g.turn = nextId(room, p.id, 1);
      return true;
    }
    if (a === 'restart') {
      if (g.phase !== 'boom') return '还没炸呢';
      g.bomb = 1 + rndInt(100);
      g.lo = 0; g.hi = 101;
      g.phase = 'play';
      g.last = null;
      g.log = [];
      g.round++;
      g.turn = g.turn || rndPick(room);
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 3. 炸弹传递（倒计时只在服务端，客户端看不到）
// =====================================================================
function hotRange(mode) {
  const mn = Number(process.env.T_HOT_MIN);
  const mx = Number(process.env.T_HOT_MAX);
  if (Number.isFinite(mn) && Number.isFinite(mx) && mx >= mn && mx > 0) return { min: mn, max: mx };
  return mode === 'spicy' ? { min: 5000, max: 15000 } : { min: 10000, max: 30000 };
}
GAME_SRV.hot = {
  init(room) {
    return { phase: 'idle', mode: 'normal', turn: rndPick(room), fuse: 0, passes: 0, round: 0 };
  },
  view(room, g) {
    // 运行中绝不外发 fuse / endsAt
    return { phase: g.phase, turn: g.turn, passes: g.passes, mode: g.mode, round: g.round, fuse: g.phase === 'boom' ? g.fuse : 0 };
  },
  _ignite(room, g, ctx) {
    const r = hotRange(g.mode);
    const fuse = r.min + rndInt(r.max - r.min + 1);
    g.fuse = fuse;
    g.turn = rndPick(room);
    g.passes = 0;
    g.phase = 'running';
    g.round++;
    const rd = g.round;
    ctx.later(room, fuse, () => {
      if (g.phase !== 'running' || g.round !== rd) return;
      g.phase = 'boom';
      ctx.addScore(room, g.turn, 1);
      ctx.toastAll(room, '💥 炸了！' + nameOf(room, g.turn) + ' 喝一口');
      ctx.broadcast(room);
    });
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'setMode') {
      if (!isHost(room, p)) return '只有房主能切换模式';
      if (g.phase === 'running') return '炸弹运行中不能切模式';
      g.mode = msg.mode === 'spicy' ? 'spicy' : 'normal';
      return true;
    }
    if (a === 'start' || a === 'again') {
      if (!isHost(room, p)) return '只有房主能点火';
      if (g.phase === 'running') return '炸弹已经在运行了';
      this._ignite(room, g, ctx);
      return true;
    }
    if (a === 'reset') {
      if (!isHost(room, p)) return '只有房主能收炸弹';
      g.phase = 'idle';
      g.round++;
      g.fuse = 0;
      g.passes = 0;
      return true;
    }
    if (a === 'pass') {
      if (g.phase !== 'running') return '炸弹不在运行中';
      if (p.id !== g.turn) return '炸弹不在你手上，别抢！';
      g.turn = nextId(room, p.id, 1);
      g.passes++;
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 4. 骰子 789（点将版房规）
// =====================================================================
function d789Outcome(d) {
  const a = d[0], b = d[1], sum = a + b, dbl = a === b;
  if (dbl) {
    const cup = a === 1;
    return {
      type: 'pick', tone: 'danger', amount: cup ? '一杯' : '半杯',
      title: cup ? '双 1 · 点将一杯！' : '对子 · 点将半杯！',
      desc: cup ? '指定一位兄弟喝一杯' : '指定一位兄弟喝半杯',
      target: null, picked: false
    };
  }
  if (sum === 7) return { type: 'add', tone: 'gold', amount: '', title: '7 · 加酒', desc: '往自己杯里加一口酒，这轮不喝，下一位。', target: null, picked: false };
  if (sum === 8) return { type: 'drink', tone: 'warn', amount: '半杯', title: '8 · 自己喝半杯', desc: '自己喝半杯', target: null, picked: false };
  if (sum === 9) return { type: 'drink', tone: 'danger', amount: '一杯', title: '9 · 自己喝一杯', desc: '自己喝一杯', target: null, picked: false };
  return { type: 'safe', tone: 'safe', amount: '', title: '安全', desc: '没事发生，下一位。', target: null, picked: false };
}
GAME_SRV.dice789 = {
  init(room) {
    return { turn: rndPick(room), phase: 'ready', dice: null, outcome: null, endsAt: 0, round: 0, _dice: null };
  },
  view(room, g) {
    return {
      turn: g.turn, phase: g.phase, round: g.round,
      dice: g.phase === 'rolling' ? null : g.dice,
      outcome: g.phase === 'rolling' ? null : g.outcome,
      endsAt: g.phase === 'rolling' ? g.endsAt : 0
    };
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'roll') {
      if (g.phase === 'rolling') return '骰子还在转';
      if (g.phase === 'pick') return '先把点将选完';
      if (g.phase === 'result') return '先看结果，点「下一位」';
      if (p.id !== g.turn) return '还没轮到你，等 ' + nameOf(room, g.turn) + ' 摇';
      const dice = [rollDie(), rollDie()];
      const now = ctx.now();
      g.phase = 'rolling';
      g._dice = dice;
      g.endsAt = now + T_D789;
      g.outcome = null;
      g.dice = null;
      const who = p.id;
      const endsAt = g.endsAt;
      ctx.later(room, T_D789, () => {
        if (g.phase !== 'rolling' || g.endsAt !== endsAt) return;
        const d = g._dice;
        const o = d789Outcome(d);
        g.dice = d;
        if (o.type === 'drink') ctx.addScore(room, who, 1);
        g.outcome = o;
        g.phase = o.type === 'pick' ? 'pick' : 'result';
        ctx.broadcast(room);
      });
      return true;
    }
    if (a === 'pickTarget') {
      if (g.phase !== 'pick' || !g.outcome) return '现在不需要点将';
      if (p.id !== g.turn) return '只有摇出对子的人能点将';
      const t = String(msg.target || '');
      if (!has(room, t) || t === g.turn) return '要选一位其他的兄弟';
      ctx.addScore(room, t, 1);
      g.outcome.target = t;
      g.outcome.picked = true;
      g.outcome.desc = nameOf(room, p.id) + ' 点将 → ' + nameOf(room, t) + ' 喝' + g.outcome.amount + '！';
      g.phase = 'result';
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'result') return false;
      g.turn = nextId(room, g.turn, 1);
      g.phase = 'ready';
      g.dice = null;
      g.outcome = null;
      g.endsAt = 0;
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 5. 俄罗斯轮盘
// =====================================================================
GAME_SRV.revolver = {
  init(room) {
    return { turn: rndPick(room), bullets: 1, idx: 0, chambers: null, phase: 'ready', last: null, fired: null, round: 1, spin: null, _shooter: null };
  },
  view(room, g) {
    const revealed = g.phase === 'bang';
    const base = {
      turn: g.turn, bullets: g.bullets, idx: g.idx,
      chambers: revealed ? g.chambers : null, phase: g.phase, last: g.last,
      fired: revealed ? g.fired : null, round: g.round, shotsFired: revealed ? g.idx + 1 : g.idx
    };
    if (g.phase === 'spinning') {
      base.spin = { by: g._shooter, endsAt: g.spin.endsAt };
    }
    return base;
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'setBullets') {
      if (g.phase !== 'ready' || g.idx !== 0 || g.chambers) return '开第一枪之前才能改子弹数';
      if (p.id !== g.turn && !isHost(room, p)) return '只有轮到的人或房主能改子弹数';
      const n = Number(msg.n);
      if (![1, 2, 3].includes(n)) return '子弹数只能是 1–3 发';
      g.bullets = n;
      return true;
    }
    if (a === 'trigger') {
      if (g.phase !== 'ready') return g.phase === 'spinning' ? '正在扣扳机，屏住呼吸…' : '本局已结束，点「重新装弹」再来';
      if (p.id !== g.turn) return '还没轮到你，等 ' + nameOf(room, g.turn) + ' 扣扳机';
      if (!g.chambers) {
        g.chambers = shuffle(range(6).map((i) => i < g.bullets));
      }
      const now = ctx.now();
      g.phase = 'spinning';
      g._shooter = p.id;
      g.spin = { by: p.id, startedAt: now, endsAt: now + T_REV };
      const idx = g.idx;
      const token = now;
      ctx.later(room, T_REV, () => {
        if (g.phase !== 'spinning' || !g.spin || g.spin.startedAt !== token) return;
        const who = g._shooter;
        const live = !!g.chambers[idx];
        g.fired = idx;
        g.spin = null;
        if (live) {
          ctx.addScore(room, who, 1);
          g.phase = 'bang';
          g.last = { type: 'bang', who, chamber: idx };
        } else {
          g.idx = idx + 1;
          g.turn = nextId(room, who, 1);
          g.phase = 'ready';
          g.last = { type: 'empty', who, chamber: idx };
        }
        ctx.broadcast(room);
      });
      return true;
    }
    if (a === 'restart') {
      if (g.phase !== 'bang') return '还没中弹呢';
      g.chambers = null;
      g.idx = 0;
      g.phase = 'ready';
      g.last = null;
      g.fired = null;
      g.spin = null;
      g.round++;
      // 中弹的人下一局先来
      if (g._shooter) g.turn = g._shooter;
      g._shooter = null;
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 6. 猜拳擂台（双方各自暗选，选完同时揭晓）
// =====================================================================
const RPS_HANDS = ['rock', 'scissors', 'paper'];
function rpsJudge(a, b) {
  if (a === b) return 'tie';
  if ((a === 'rock' && b === 'scissors') || (a === 'scissors' && b === 'paper') || (a === 'paper' && b === 'rock')) return 'champ';
  return 'chal';
}
GAME_SRV.rps = {
  init(room) {
    const champ = rndPick(room);
    return {
      champ,
      queue: rotatedAfter(room, champ),
      round: { champPick: null, chalPick: null },
      result: null,
      streak: 0,
      roundNo: 1
    };
  },
  view(room, g, vid) {
    const challenger = g.queue[0];
    const revealed = !!g.result;
    let yourStep = null;
    let yourPick = null;
    if (!revealed) {
      if (vid === g.champ) {
        yourPick = g.round.champPick;
        if (!g.round.champPick) yourStep = 'champ';
      } else if (vid === challenger) {
        yourPick = g.round.chalPick;
        if (g.round.champPick && !g.round.chalPick) yourStep = 'chal';
      }
    }
    return {
      champ: g.champ, queue: g.queue.slice(), challenger,
      streak: g.streak, roundNo: g.roundNo,
      phase: revealed ? 'reveal' : 'pick',
      champPicked: !!g.round.champPick,
      chalPicked: !!g.round.chalPick,
      yourPick, yourStep,
      result: revealed ? Object.assign({}, g.result) : null
    };
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'pick') {
      if (g.result) return '这轮已经揭晓了，点「下一轮」';
      const hand = String(msg.hand || '');
      if (!RPS_HANDS.includes(hand)) return '无效的出拳';
      const challenger = g.queue[0];
      if (p.id === g.champ) {
        if (g.round.champPick) return '你已经选好了，等挑战者出拳';
        g.round.champPick = hand;
        return true;
      }
      if (p.id === challenger) {
        if (!g.round.champPick) return '等擂主先暗选，马上就好';
        if (g.round.chalPick) return '你已经选好了';
        g.round.chalPick = hand;
        const a1 = g.round.champPick, b1 = g.round.chalPick;
        const j = rpsJudge(a1, b1);
        let loser = null;
        if (j === 'champ') { loser = challenger; }
        else if (j === 'chal') { loser = g.champ; }
        if (loser) ctx.addScore(room, loser, 1);
        g.result = { type: j, champHand: a1, chalHand: b1, champ: g.champ, challenger, loser };
        return true;
      }
      return '现在轮不到你出拳';
    }
    if (a === 'next') {
      if (!g.result) return '还没揭晓';
      const type = g.result.type;
      if (type === 'champ') {
        g.queue.push(g.queue.shift());
        g.streak = g.streak + 1;
      } else if (type === 'chal') {
        const old = g.champ;
        const nc = g.queue.shift();
        g.queue.push(old);
        g.champ = nc;
        g.streak = 1;
      }
      g.round = { champPick: null, chalPick: null };
      g.result = null;
      g.roundNo++;
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 7. 我有你没有
// =====================================================================
GAME_SRV.never = {
  init(room) {
    const deck = shuffle(range(NEVER_CARDS.length));
    const ci = deck.pop();
    return { turn: rndPick(room), deck, card: { t: NEVER_CARDS[ci].t, c: NEVER_CARDS[ci].c }, phase: 'ask', answers: {}, round: 1, result: null };
  },
  _resolve(room, g, ctx) {
    const others = IDS(room).filter((id) => id !== g.turn);
    const did = others.filter((id) => g.answers[id] === true);
    if (did.length) {
      did.forEach((id) => ctx.addScore(room, id, 1));
      g.result = { type: 'did', ids: did, none: false };
    } else {
      ctx.addScore(room, g.turn, 1);
      g.result = { type: 'none', ids: [], none: true };
    }
    g.phase = 'reveal';
  },
  view(room, g, vid) {
    const others = IDS(room).filter((id) => id !== g.turn);
    const answered = Object.keys(g.answers);
    return {
      turn: g.turn, card: g.card, phase: g.phase, round: g.round,
      myAnswer: g.answers[vid] === undefined ? null : g.answers[vid],
      answered, pending: others.filter((id) => g.answers[id] === undefined),
      total: others.length,
      result: g.phase === 'reveal' ? g.result : null
    };
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'answer') {
      if (g.phase !== 'ask') return '这题已经揭晓了';
      if (p.id === g.turn) return '抽卡的人不用回答，看兄弟们';
      if (g.answers[p.id] !== undefined) return '你已经答过了';
      g.answers[p.id] = truthy(msg.did);
      const others = IDS(room).filter((id) => id !== g.turn);
      if (others.every((id) => g.answers[id] !== undefined)) this._resolve(room, g, ctx);
      return true;
    }
    if (a === 'forceReveal') {
      if (!isHost(room, p)) return '只有房主能提前揭晓';
      if (g.phase !== 'ask') return '已经揭晓了';
      this._resolve(room, g, ctx);
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'reveal') return '先等这题揭晓';
      if (g.deck.length < 2) g.deck = shuffle(range(NEVER_CARDS.length));
      const ci = g.deck.pop();
      g.card = { t: NEVER_CARDS[ci].t, c: NEVER_CARDS[ci].c };
      g.turn = nextId(room, g.turn, 1);
      g.answers = {};
      g.result = null;
      g.phase = 'ask';
      g.round++;
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 8. 真心话大冒险
// =====================================================================
GAME_SRV.truth = {
  init(room) {
    return {
      turn: rndPick(room),
      decks: { truth: shuffle(range(TRUTH_CARDS.length)), dare: shuffle(range(DARE_CARDS.length)) },
      card: null, phase: 'pick', last: null, round: 1
    };
  },
  view(room, g) {
    return {
      turn: g.turn, phase: g.phase, card: g.card, last: g.last, round: g.round,
      deckCounts: { truth: g.decks.truth.length, dare: g.decks.dare.length }
    };
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'draw') {
      if (g.phase !== 'pick') return '先把这张卡完成或认怂';
      if (p.id !== g.turn) return '还没轮到你，等 ' + nameOf(room, g.turn) + ' 抽卡';
      let kind = String(msg.kind || '');
      if (kind === 'random') kind = rndInt(2) ? 'truth' : 'dare';
      if (kind !== 'truth' && kind !== 'dare') return '选真心话、大冒险，或者随机';
      const pool = kind === 'truth' ? TRUTH_CARDS : DARE_CARDS;
      if (g.decks[kind].length < 1) g.decks[kind] = shuffle(range(pool.length));
      const ti = g.decks[kind].pop();
      g.card = { kind, label: kind === 'truth' ? '真心话' : '大冒险', text: pool[ti] };
      g.phase = 'show';
      return true;
    }
    if (a === 'ok' || a === 'surrender') {
      if (g.phase !== 'show' || !g.card) return '先抽一张卡';
      if (p.id !== g.turn) return '只有当前主角自己能选';
      const gaveUp = a === 'surrender';
      if (gaveUp) ctx.addScore(room, p.id, 1);
      g.last = { who: p.id, kind: g.card.kind, ok: !gaveUp, text: g.card.text, round: g.round };
      g.turn = nextId(room, p.id, 1);
      g.card = null;
      g.phase = 'pick';
      g.round++;
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 9. 谁是卧底（内置 AI 主持：计时、发起投票、计票、下一轮全自动；房主也是普通玩家）
// =====================================================================
function ucNew(room) {
  const ids = IDS(room);
  const n = ids.length;
  const spyCount = n >= 8 ? 2 : 1;
  const pair = UNDERCOVER_PAIRS[rndInt(UNDERCOVER_PAIRS.length)];
  const flip = rndInt(2) === 1;
  const words = flip ? { civil: pair[0], spy: pair[1] } : { civil: pair[1], spy: pair[0] };
  const roles = {};
  ids.forEach((id) => { roles[id] = 'civil'; });
  shuffle(ids).slice(0, spyCount).forEach((id) => { roles[id] = 'spy'; });
  return {
    phase: 'deal', round: 1, words, spyCount, roles,
    alive: ids.slice(), order: shuffle(ids), ready: {},
    votes: {}, voteLog: [], eliminated: null, lastElim: null, notice: '', winner: null, losers: [], ai: ''
  };
}
function ucFinish(room, g, winner, ctx) {
  g.winner = winner;
  g.phase = 'final';
  g.votes = {};
  g.notice = '';
  // 平民胜：所有卧底受罚；卧底胜：只有还活着的平民受罚（已出局的平民不再重复喝）
  const losers = winner === 'civil' ? IDS(room).filter((id) => g.roles[id] === 'spy') : g.alive.filter((id) => g.roles[id] === 'civil');
  losers.forEach((id) => ctx.addScore(room, id, 1));
  g.losers = losers;
}
function ucTally(room, g, ctx) {
  const counts = {};
  for (const voter of Object.keys(g.votes)) {
    if (!g.alive.includes(voter)) continue;
    const t = g.votes[voter];
    if (!g.alive.includes(t)) continue;
    counts[t] = (counts[t] || 0) + 1;
  }
  const entries = Object.keys(counts).map((id) => ({ id, n: counts[id] }));
  if (!entries.length) {
    g.notice = '还没有有效票，重新投票';
    g.votes = {};
    return;
  }
  const max = Math.max.apply(null, entries.map((e) => e.n));
  const leaders = entries.filter((e) => e.n === max).map((e) => e.id);
  if (leaders.length > 1) {
    g.notice = '平票（' + leaders.map((id) => nameOf(room, id)).join('、') + ' 各 ' + max + ' 票），无人出局，重新投票';
    g.votes = {};
    g.round++;
    return;
  }
  const out = leaders[0];
  g.votes = {};
  g.eliminated = { id: out, role: g.roles[out], votes: max, round: g.round };
  g.lastElim = g.eliminated;
  g.alive = g.alive.filter((id) => id !== out);
  g.voteLog.push({ round: g.round, id: out, name: nameOf(room, out), role: g.roles[out], votes: max });
  g.notice = '';
  const aliveSpies = g.alive.filter((id) => g.roles[id] === 'spy').length;
  const aliveCiv = g.alive.length - aliveSpies;
  if (aliveSpies === 0) {
    ucFinish(room, g, 'civil', ctx);
  } else if (aliveSpies >= aliveCiv) {
    ucFinish(room, g, 'spy', ctx);
  } else {
    g.phase = 'reveal';
  }
}
// ---------- AI 主持：自动推进 ----------
function ucAiDeal(room, g, ctx) {
  g.ai = '🎭 AI 主持已就位！大家先在手机上私密看词（用手挡一下屏幕，别让旁边兄弟瞄到），全部看完自动开始发言；房主也可以点「跳过看词」直接开始。';
  aiLater(room, g, ctx, AI_MS.ucDeal, () => {
    if (g.phase !== 'deal') return;
    g.alive.forEach((id) => { g.ready[id] = true; });
    ucAiDiscuss(room, g, ctx);
  });
}
function ucAiDiscuss(room, g, ctx) {
  g.phase = 'discuss';
  g.votes = {}; g.eliminated = null; g.notice = '';
  const ord = g.order.filter((id) => g.alive.includes(id));
  g.ai = '🗣️ 第 ' + g.round + ' 轮发言开始！顺序：' + ord.map((id) => nameOf(room, id)).join(' → ') + '。每人一句话描述自己的词，不能说出词本身，也不能太直白。' + aiSec(AI_MS.ucDiscuss) + ' 秒后自动开始投票，任意玩家可以点「发言完毕，开始投票」提前进入。';
  aiLater(room, g, ctx, AI_MS.ucDiscuss, () => {
    if (g.phase !== 'discuss') return;
    ucAiVote(room, g, ctx);
  });
}
function ucAiVoteArm(room, g, ctx) {
  aiLater(room, g, ctx, AI_MS.ucVote, () => {
    if (g.phase !== 'vote') return;
    if (Object.keys(g.votes).length) { ucTally(room, g, ctx); ucAiAfterTally(room, g, ctx); }
    else { g.ai = '⏳ 还没人投票，AI 主持再等 ' + aiSec(AI_MS.ucVote) + ' 秒…'; ucAiVoteArm(room, g, ctx); }
  });
}
function ucAiVote(room, g, ctx) {
  g.phase = 'vote'; g.votes = {}; g.notice = ''; g.eliminated = null;
  g.ai = '🗳️ 发言结束，投票开始！所有存活玩家同时暗投（不能投自己），全部投完自动公开；' + aiSec(AI_MS.ucVote) + ' 秒后 AI 主持按已投票数计票。';
  ucAiVoteArm(room, g, ctx);
}
function ucAiAfterTally(room, g, ctx) {
  if (g.phase === 'final') {
    aiCancel(g);
    g.ai = g.winner === 'civil' ? '🎉 所有卧底都出局了，平民阵营获胜！全体卧底各喝一口。' : '🕵️ 卧底撑到了最后，卧底阵营获胜！存活的平民各喝一口。';
    return;
  }
  if (g.phase === 'reveal' && g.eliminated) {
    const e = g.eliminated;
    g.ai = '📢 第 ' + e.round + ' 轮投票结果：' + nameOf(room, e.id) + ' 以 ' + e.votes + ' 票出局，身份是' + (e.role === 'spy' ? '🕵️ 卧底' : '🙂 平民') + '！' + aiSec(AI_MS.ucNext) + ' 秒后自动进入下一轮描述。';
    aiLater(room, g, ctx, AI_MS.ucNext, () => {
      if (g.phase !== 'reveal') return;
      g.round++;
      ucAiDiscuss(room, g, ctx);
    });
    return;
  }
  g.ai = '⚖️ ' + g.notice + '。继续投票，全部投完或时间到自动计票。';
  ucAiVoteArm(room, g, ctx);
}
GAME_SRV.undercover = {
  init(room, ctx) {
    const g = ucNew(room);
    ucAiDeal(room, g, ctx);
    return g;
  },
  view(room, g, vid) {
    const all = IDS(room);
    const alive = g.alive;
    const showAll = g.phase === 'final';
    const readyIds = alive.filter((id) => g.ready[id]);
    const v = {
      phase: g.phase, round: g.round, alive: alive.slice(),
      order: g.order.filter((id) => alive.includes(id)),
      spyCount: g.spyCount, total: all.length,
      readyIds, readyCount: readyIds.length,
      votesIn: alive.filter((id) => g.votes[id] !== undefined).length,
      totalVoters: alive.length,
      myVote: g.votes[vid] || null,
      youAlive: alive.includes(vid),
      eliminated: g.eliminated, lastElim: g.lastElim,
      voteLog: g.voteLog, notice: g.notice, winner: g.winner, losers: g.losers || [],
      ai: g.ai || ''
    };
    if (g.phase === 'deal') {
      v.yourWord = g.ready[vid] && g.roles[vid] ? g.words[g.roles[vid]] : null;
    } else if (!showAll) {
      v.yourWord = g.roles[vid] ? g.words[g.roles[vid]] : null;
    } else {
      v.yourWord = null;
      v.words = g.words;
      v.roles = g.roles;
    }
    return v;
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'revealWord') {
      if (g.phase !== 'deal') return '现在不用看词';
      g.ready[p.id] = true;
      if (g.alive.every((id) => g.ready[id])) ucAiDiscuss(room, g, ctx);
      return true;
    }
    if (a === 'skipDeal') {
      if (!isHost(room, p)) return '只有房主能跳过看词';
      if (g.phase !== 'deal') return false;
      g.alive.forEach((id) => { g.ready[id] = true; });
      ucAiDiscuss(room, g, ctx);
      return true;
    }
    if (a === 'toVote') {
      if (g.phase !== 'discuss') return '现在还不能投票';
      ucAiVote(room, g, ctx);
      return true;
    }
    if (a === 'vote') {
      if (g.phase !== 'vote') return '现在不是投票阶段';
      if (!g.alive.includes(p.id)) return '你已经出局了，本轮不能投票';
      if (g.votes[p.id] !== undefined) return '你已经投过票了，不能改票';
      const t = String(msg.target || '');
      if (t === p.id) return '不能投自己';
      if (!g.alive.includes(t)) return '只能投还在场的兄弟';
      g.votes[p.id] = t;
      if (g.alive.every((id) => g.votes[id] !== undefined)) { ucTally(room, g, ctx); ucAiAfterTally(room, g, ctx); }
      return true;
    }
    if (a === 'forceTally') {
      if (!isHost(room, p)) return '只有房主能提前计票';
      if (g.phase !== 'vote') return false;
      if (!Object.keys(g.votes).length) return '还没有人投票';
      ucTally(room, g, ctx);
      ucAiAfterTally(room, g, ctx);
      return true;
    }
    if (a === 'continue') {
      if (g.phase !== 'reveal') return false;
      g.round++;
      ucAiDiscuss(room, g, ctx);
      return true;
    }
    if (a === 'restart') {
      if (!isHost(room, p)) return '只有房主能再来一局';
      if (g.phase !== 'final') return false;
      Object.assign(g, ucNew(room));
      ucAiDeal(room, g, ctx);
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 10. 大话骰（各自摇骰、各自私密看自己的 5 粒骰，轮流叫骰 / 开盅）
// =====================================================================
function liarMinQ(n) {
  return n <= 4 ? 2 : n <= 6 ? 3 : 4;
}
function liarFaces(wild) {
  return wild ? [2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6];
}
function liarRaiseInfo(bid, total, n, wild) {
  const minQ = liarMinQ(n);
  const faces = liarFaces(wild);
  function valid(q, f) {
    if (!Number.isInteger(q) || !Number.isInteger(f)) return false;
    if (q < minQ || q > total) return false;
    if (faces.indexOf(f) < 0) return false;
    if (bid) {
      if (q < bid.q) return false;
      if (q === bid.q && f <= bid.f) return false;
    }
    return true;
  }
  return { minQ, faces, valid, maxQ: total };
}
function liarBeginRound(room, g, starter) {
  g.starter = starter;
  g.round++;
  const n = room.players.length;
  g.dice = {};
  g.rolled = {};
  IDS(room).forEach((id) => { g.dice[id] = range(5).map(() => rollDie()); });
  g.order = rotatedAfter(room, starter).concat([starter]); // 全员各摇一次，starter 排在最后（其他人摇完等 starter 先叫）
  g.current = null;
  g.bid = null;
  g.history = [];
  g.reveal = null;
  g.loser = null;
  g.phase = 'roll';
  return n;
}
GAME_SRV.liar = {
  init(room) {
    return {
      phase: 'setup', wild: true, starter: null, round: 0, dice: {}, order: [],
      rolled: {}, current: null, bid: null, history: [], reveal: null, loser: null
    };
  },
  view(room, g, vid) {
    const n = room.players.length;
    const total = 5 * n;
    const info = liarRaiseInfo(g.bid, total, n, g.wild);
    let yourDice = null;
    if (g.phase === 'roll') yourDice = g.rolled[vid] ? g.dice[vid] : null;
    else if (g.phase === 'bid' || g.phase === 'reveal') yourDice = g.dice[vid] || null;
    return {
      phase: g.phase, wild: g.wild, round: g.round, starter: g.starter, order: g.order.slice(),
      rolledCount: Object.keys(g.rolled).length, rolledIds: Object.keys(g.rolled), yourRolled: !!g.rolled[vid], yourDice,
      current: g.current, bid: g.bid, history: g.history.slice(),
      minQ: info.minQ, maxQ: total, faces: info.faces,
      reveal: g.reveal, loser: g.loser
    };
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    const n = room.players.length;
    const total = 5 * n;
    if (a === 'toggleWild') {
      if (!isHost(room, p)) return '只有房主能切换 1 的规则';
      if (g.phase !== 'setup') return '开局后才能切';
      g.wild = !g.wild;
      return true;
    }
    if (a === 'begin') {
      if (!isHost(room, p)) return '只有房主能开始摇骰';
      if (g.phase !== 'setup') return '已经开始了';
      liarBeginRound(room, g, rndPick(room));
      return true;
    }
    if (a === 'roll') {
      if (g.phase !== 'roll') return false;
      if (g.rolled[p.id]) return '你已经摇过了';
      g.rolled[p.id] = true;
      if (IDS(room).every((id) => g.rolled[id])) {
        g.phase = 'bid';
        g.current = g.starter;
        g.bid = null;
        g.history = [];
      }
      return true;
    }
    if (a === 'forceRoll') {
      if (!isHost(room, p)) return '只有房主能跳过摇骰';
      if (g.phase !== 'roll') return false;
      IDS(room).forEach((id) => { g.rolled[id] = true; });
      g.phase = 'bid';
      g.current = g.starter;
      g.bid = null;
      g.history = [];
      return true;
    }
    if (a === 'bid') {
      if (g.phase !== 'bid') return '现在不是叫骰阶段';
      if (p.id !== g.current) return '还没轮到你叫，等 ' + nameOf(room, g.current);
      const q = Number(msg.q), f = Number(msg.f);
      const info = liarRaiseInfo(g.bid, total, n, g.wild);
      if (!Number.isInteger(q) || !Number.isInteger(f)) return '叫法不对，重新选';
      if (!info.faces.includes(f)) return g.wild ? '「1 当万能」开启时只能叫 2–6 点' : '点数只能是 1–6';
      if (q > total) return '全场只有 ' + total + ' 粒骰子，最多叫 ' + total + ' 个';
      if (q < info.minQ) return n + ' 人局至少从 ' + info.minQ + ' 个起叫';
      if (!info.valid(q, f)) return '必须比上一个叫法更大：个数更多，或个数相同点数更大';
      const bid = { q, f, by: p.id };
      g.bid = bid;
      g.history.push(bid);
      g.current = nextId(room, p.id, 1);
      return true;
    }
    if (a === 'open') {
      if (g.phase !== 'bid') return '现在不能开';
      if (p.id !== g.current) return '只有轮到的人能开盅';
      if (!g.bid) return '还没人叫骰，先叫一盅';
      const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
      IDS(room).forEach((id) => (g.dice[id] || []).forEach((d) => { counts[d]++; }));
      const actualByFace = {};
      for (let f = 1; f <= 6; f++) actualByFace[f] = counts[f] + (g.wild && f !== 1 ? counts[1] : 0);
      const actual = g.bid.f === 1 ? counts[1] : actualByFace[g.bid.f];
      // 够数（实际 >= 叫的数量）→ 叫骰者赢，开盅的人喝；不够数 → 叫骰的人喝
      const enough = actual >= g.bid.q;
      const loser = enough ? p.id : g.bid.by;
      ctx.addScore(room, loser, 1);
      g.loser = loser;
      g.reveal = {
        actual, faces: counts, actualByFace, wild: g.wild,
        bid: Object.assign({}, g.bid), opener: p.id, enough, bidderLoses: !enough, loser,
        dice: JSON.parse(JSON.stringify(g.dice))
      };
      g.phase = 'reveal';
      return true;
    }
    if (a === 'nextRound') {
      if (g.phase !== 'reveal') return false;
      liarBeginRound(room, g, g.loser || rndPick(room));
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 11. 陪酒扑克（52 张牌，抽牌 / 点将 / 国王令 / 才艺真心话 / 陪酒连坐厕所）
// =====================================================================
function freshDeck() {
  const d = [];
  for (const s of POKER_SUITS) for (const r of POKER_RANK_ORDER) d.push({ r, s });
  return shuffle(d);
}
GAME_SRV.poker = {
  init(room) {
    return {
      deck: freshDeck(), drawn: 0, turn: rndPick(room), phase: 'idle', card: null, effect: null,
      buddy: null, chain: null, bathroom: null, shields: {}, history: []
    };
  },
  view(room, g) {
    return {
      turn: g.turn, phase: g.phase, card: g.card, effect: g.effect,
      buddy: g.buddy, chain: g.chain, bathroom: g.bathroom, shields: Object.assign({}, g.shields),
      deckLeft: g.deck.length, drawn: g.drawn, history: g.history.slice(-6)
    };
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    const e = g.effect;
    if (a === 'draw') {
      if (g.phase !== 'idle') return '先把这张牌处理完';
      if (p.id !== g.turn) return '还没轮到你，等 ' + nameOf(room, g.turn) + ' 抽牌';
      if (!g.deck.length) g.deck = freshDeck();
      const card = g.deck.pop();
      g.card = card;
      g.drawn++;
      const eff = POKER_EFFECTS[card.r];
      const ne = {
        rank: card.r, name: eff.name, short: eff.short, desc: eff.desc, type: eff.type,
        amount: eff.amount || '', canDrink: eff.canDrink !== false, done: false,
        resultText: '', target: null, stage: '', dare: null, failed: false
      };
      const n = room.players.length;
      const me = nameOf(room, p.id);
      if (eff.type === 'buddy') {
        g.buddy = p.id; ne.done = true; ne.stage = 'done';
        ne.resultText = me + ' 成为新陪酒员（直到下一张 2 出现）';
      } else if (eff.type === 'bathroom') {
        g.bathroom = p.id; ne.done = true; ne.stage = 'done';
        ne.resultText = me + ' 成为新厕所所长（直到下一张 8 出现）';
      } else if (eff.type === 'shield') {
        g.shields[p.id] = (g.shields[p.id] || 0) + 1; ne.done = true; ne.stage = 'done';
        ne.resultText = me + ' 拿到免死金牌 ×' + g.shields[p.id];
      } else if (eff.type === 'self') {
        ctx.addScore(room, p.id, 1); ne.done = true; ne.stage = 'done';
        ne.resultText = me + ' 自己喝一口';
      } else if (eff.type === 'all') {
        IDS(room).forEach((id) => ctx.addScore(room, id, 1)); ne.done = true; ne.stage = 'done';
        ne.resultText = '全场 ' + n + ' 位兄弟各喝一口';
      } else if (eff.type === 'pick' || eff.type === 'chain' || eff.type === 'king') {
        ne.stage = 'pick';
      } else if (eff.type === 'manual') {
        ne.stage = 'manual';
      }
      g.effect = ne;
      g.phase = 'show';
      g.history.push({ rank: card.r, by: p.id, byName: me });
      if (g.history.length > 12) g.history = g.history.slice(-12);
      return true;
    }
    if (a === 'pickTarget') {
      if (g.phase !== 'show' || !e || e.stage !== 'pick') return '现在不需要选人';
      if (p.id !== g.turn) return '这一步由抽牌的兄弟操作';
      const t = String(msg.target || '');
      if (t === p.id) return '不能选自己';
      if (!has(room, t)) return '选一位还在房间里的兄弟';
      if (e.type === 'pick') {
        ctx.addScore(room, t, 1);
        e.target = t; e.done = true; e.stage = 'done';
        e.resultText = nameOf(room, p.id) + ' 点将 → ' + nameOf(room, t) + ' 喝' + e.amount;
      } else if (e.type === 'chain') {
        g.chain = { owner: p.id, target: t };
        e.target = t; e.done = true; e.stage = 'done';
        e.resultText = nameOf(room, t) + ' 成为 ' + nameOf(room, p.id) + ' 的连坐搭子（直到下一张 6 出现）';
      } else if (e.type === 'king') {
        e.target = t;
        e.stage = 'king';
        e.dare = DARE_CARDS[rndInt(DARE_CARDS.length)];
      }
      return true;
    }
    if (a === 'kingResult') {
      if (g.phase !== 'show' || !e || e.stage !== 'king') return '现在没有待完成的国王令';
      if (p.id !== g.turn && p.id !== e.target) return '只有发令人和被执行人选能确认';
      const ok = truthy(msg.ok);
      e.done = true; e.stage = 'done';
      if (ok) {
        e.resultText = nameOf(room, e.target) + ' 完成了国王令，硬气！';
      } else {
        ctx.addScore(room, e.target, 1);
        e.failed = true;
        e.resultText = nameOf(room, e.target) + ' 认怂，喝一口！';
      }
      return true;
    }
    if (a === 'manualResult') {
      if (g.phase !== 'show' || !e || e.stage !== 'manual') return '现在不需要确认';
      if (p.id !== g.turn) return '这一步由抽牌的兄弟操作';
      const ok = truthy(msg.ok);
      if (e.canDrink === false && !ok) return '这张牌只能加酒/执行，不能认怂';
      e.done = true; e.stage = 'done';
      if (e.canDrink === false) {
        e.resultText = nameOf(room, p.id) + ' 往公共杯里加了一口酒，杯子越来越满';
      } else if (ok) {
        e.resultText = nameOf(room, p.id) + ' 完成了「' + e.name + '」';
      } else {
        ctx.addScore(room, p.id, 1);
        e.failed = true;
        e.resultText = nameOf(room, p.id) + ' 认怂，喝一口';
      }
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'show' || !e || !e.done) return '先把这张牌处理完';
      g.turn = nextId(room, g.turn, 1);
      g.phase = 'idle';
      g.card = null;
      g.effect = null;
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 12. 女巫的毒药（13 张暗牌，各自秘密下毒，翻到毒药喝公杯）
// =====================================================================
const POISON_SLOTS = 13;
GAME_SRV.poison = {
  init(room) {
    const ranks = shuffle(['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']);
    return {
      phase: 'setup', round: 1, turn: rndPick(room), cup: 0, picks: {},
      slots: range(POISON_SLOTS).map((i) => ({ i, rank: ranks[i], flipped: false, by: null, hit: false, poisoners: [], penalty: 0 })),
      log: []
    };
  },
  view(room, g, vid) {
    const all = IDS(room);
    const over = g.phase === 'over';
    return {
      phase: g.phase, round: g.round, turn: g.turn, cup: g.cup, total: all.length,
      pickedCount: all.filter((id) => g.picks[id] !== undefined).length,
      myPick: g.picks[vid] === undefined ? null : g.picks[vid],
      slots: g.slots.map((s) => ({
        i: s.i, flipped: s.flipped, rank: s.flipped || over ? s.rank : null, by: s.by,
        hit: s.flipped && s.hit, poisoners: s.flipped ? s.poisoners.slice() : [], penalty: s.flipped ? s.penalty : 0
      })),
      log: g.log.slice(-8),
      over: over ? {
        picks: all.map((id) => ({ id, slot: g.picks[id], rank: g.picks[id] !== undefined ? g.slots[g.picks[id]].rank : '?' })),
        left: g.slots.filter((s) => !s.flipped).map((s) => ({ slot: s.i, rank: s.rank, poisoners: all.filter((id) => g.picks[id] === s.i) }))
      } : null
    };
  },
  _flip(room, g, actor, slot, ctx) {
    const s = g.slots[slot];
    const pickers = IDS(room).filter((id) => g.picks[id] === slot);
    const hit = pickers.length > 0;
    s.flipped = true; s.by = actor;
    if (hit) {
      s.hit = true; s.poisoners = pickers;
      s.penalty = Math.max(1, g.cup) + (pickers.length - 1);
      ctx.addScore(room, actor, s.penalty);
      g.log.push({ round: g.round, by: actor, slot, rank: s.rank, hit: true, penalty: s.penalty, poisoners: pickers });
      g.cup = 0;
    } else {
      s.hit = false;
      g.cup += 1;
      g.log.push({ round: g.round, by: actor, slot, rank: s.rank, hit: false, cup: g.cup });
    }
    g.turn = nextId(room, actor, 1);
    const left = g.slots.filter((x) => !x.flipped);
    const anyPoisonLeft = left.some((x) => Object.values(g.picks).includes(x.i));
    if (!left.length || !anyPoisonLeft) g.phase = 'over';
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'setPoison') {
      if (g.phase !== 'setup') return '毒药已经下好了，开始翻牌吧';
      const slot = Number(msg.slot);
      if (!Number.isInteger(slot) || slot < 0 || slot >= POISON_SLOTS) return '选一张牌下毒';
      g.picks[p.id] = slot;
      if (IDS(room).every((id) => g.picks[id] !== undefined)) g.phase = 'play';
      return true;
    }
    if (a === 'forceSetup') {
      if (!isHost(room, p)) return '只有房主能帮大家下毒';
      if (g.phase !== 'setup') return false;
      IDS(room).forEach((id) => { if (g.picks[id] === undefined) g.picks[id] = rndInt(POISON_SLOTS); });
      g.phase = 'play';
      return true;
    }
    if (a === 'flip') {
      if (g.phase !== 'play') return '现在不能翻牌';
      if (p.id !== g.turn) return '还没轮到你，等 ' + nameOf(room, g.turn) + ' 翻牌';
      const slot = Number(msg.slot);
      if (!Number.isInteger(slot) || slot < 0 || slot >= POISON_SLOTS) return '选一张还没翻开的牌';
      if (g.slots[slot].flipped) return '这张牌已经翻过了，换一张';
      this._flip(room, g, p.id, slot, ctx);
      return true;
    }
    if (a === 'autoFlip') {
      if (!isHost(room, p)) return '只有房主能帮翻';
      if (g.phase !== 'play') return false;
      const s = g.slots.find((x) => !x.flipped);
      if (!s) return false;
      this._flip(room, g, g.turn, s.i, ctx);
      return true;
    }
    if (a === 'again') {
      if (!isHost(room, p)) return '只有房主能再来一局';
      if (g.phase !== 'over') return false;
      const round = g.round;
      const n = this.init(room);
      n.round = round + 1;
      Object.assign(g, n);
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 13. 你吃我猜（吃播抽秘密食物，其他人 4 选 1）
// =====================================================================
GAME_SRV.taste = {
  init(room) {
    return { phase: 'ready', turn: rndPick(room), round: 1, secret: null, secretIdx: -1, options: [], votes: {}, last: null, lastRound: null };
  },
  _pickRound(room, g) {
    const idxs = shuffle(range(TASTE_FOODS.length));
    const s = idxs[0];
    const options = shuffle([s, idxs[1], idxs[2], idxs[3]]).map((i) => ({ n: TASTE_FOODS[i].n, e: TASTE_FOODS[i].e }));
    g.secret = s;
    g.options = options;
    g.secretIdx = options.findIndex((o) => o.n === TASTE_FOODS[s].n);
    g.votes = {};
    g.last = null;
  },
  view(room, g, vid) {
    const guessers = IDS(room).filter((id) => id !== g.turn);
    const isEater = vid === g.turn;
    const revealed = g.phase === 'pick' || g.phase === 'reveal';
    return {
      phase: g.phase, turn: g.turn, round: g.round, totalGuessers: guessers.length,
      options: g.options.map((o) => ({ n: o.n, e: o.e })),
      secret: (isEater && g.secret !== null) || revealed ? { n: TASTE_FOODS[g.secret].n, e: TASTE_FOODS[g.secret].e } : null,
      secretIdx: revealed ? g.secretIdx : -1,
      myVote: g.votes[vid] === undefined ? null : g.votes[vid],
      votedIds: Object.keys(g.votes),
      pendingIds: guessers.filter((id) => g.votes[id] === undefined),
      result: revealed ? g.last : null,
      lastRound: g.lastRound,
      pick: g.phase === 'pick' ? { by: g.turn, targets: IDS(room).filter((id) => id !== g.turn) } : null
    };
  },
  _tally(room, g, ctx) {
    const guessers = IDS(room).filter((id) => id !== g.turn);
    const correct = guessers.filter((id) => g.votes[id] === g.secretIdx);
    const wrong = guessers.filter((id) => !correct.includes(id));
    const allRight = guessers.length > 0 && correct.length === guessers.length;
    const noneRight = correct.length === 0;
    const votes = Object.assign({}, g.votes);
    if (noneRight) {
      g.last = { secretIdx: g.secretIdx, votes, correct: [], wrong: guessers.slice(), allRight: false, noneRight: true, picked: null, note: 'none' };
      g.phase = 'pick';
      return;
    }
    wrong.forEach((id) => ctx.addScore(room, id, 1));
    if (allRight) ctx.addScore(room, g.turn, 1);
    g.last = { secretIdx: g.secretIdx, votes, correct, wrong, allRight, noneRight: false, picked: null, note: allRight ? 'all' : 'some' };
    g.phase = 'reveal';
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'start') {
      if (g.phase !== 'ready') return '这一轮已经开始了';
      if (p.id !== g.turn) return '还没轮到你当吃播，等 ' + nameOf(room, g.turn);
      this._pickRound(room, g);
      g.phase = 'guess';
      return true;
    }
    if (a === 'vote') {
      if (g.phase !== 'guess') return '现在不能投票';
      if (p.id === g.turn) return '吃播不能猜，让兄弟们猜';
      if (g.votes[p.id] !== undefined) return '你已经选过了';
      const opt = Number(msg.opt);
      if (!Number.isInteger(opt) || opt < 0 || opt >= g.options.length) return '选一个选项';
      g.votes[p.id] = opt;
      if (IDS(room).every((id) => id === g.turn || g.votes[id] !== undefined)) this._tally(room, g, ctx);
      return true;
    }
    if (a === 'forceTally') {
      if (!isHost(room, p)) return '只有房主能提前揭晓';
      if (g.phase !== 'guess') return false;
      if (!Object.keys(g.votes).length) return '还没有人猜';
      this._tally(room, g, ctx);
      return true;
    }
    if (a === 'pickTarget') {
      if (g.phase !== 'pick' || !g.last) return '现在不需要点将';
      if (p.id !== g.turn) return '只有吃播能点将';
      const t = String(msg.target || '');
      if (!has(room, t) || t === p.id) return '要选一位其他的兄弟';
      ctx.addScore(room, t, 1);
      g.last.picked = t;
      g.phase = 'reveal';
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'reveal') return '等这一轮揭晓完';
      g.lastRound = { eater: g.turn, secret: TASTE_FOODS[g.secret].n, note: g.last ? g.last.note : 'some' };
      g.turn = nextId(room, g.turn, 1);
      g.round++;
      g.phase = 'ready';
      g.options = []; g.secret = null; g.secretIdx = -1; g.votes = {}; g.last = null;
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 14. 真真假假（两真一假）
// =====================================================================
const LINE_MAX = 40;
function cleanLine(raw, max = LINE_MAX) {
  const s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, max).join('');
}
function statsInit(room, g) {
  g.stats = {};
  IDS(room).forEach((id) => { g.stats[id] = { caught: 0, wrong: 0, fooled: 0 }; });
}
GAME_SRV.truthlie = {
  init(room) {
    return { phase: 'write', round: 1, order: shuffle(IDS(room)), idx: 0, entries: {}, guesses: {}, result: null, log: [], stats: {}, _auto: rndInt(3) };
  },
  _beginGuess(room, g) {
    g.phase = 'guess'; g.idx = 0; g.guesses = {}; g.result = null; g.log = [];
    statsInit(room, g);
  },
  view(room, g, vid) {
    const all = IDS(room);
    const author = g.phase === 'over' ? null : (g.order[g.idx] || null);
    const others = IDS(room).filter((id) => id !== author);
    const v = {
      phase: g.phase, round: g.round, total: all.length, idx: g.idx, totalAuthors: g.order.length, author,
      submittedIds: all.filter((id) => g.entries[id]),
      myEntry: g.entries[vid] ? { s: g.entries[vid].s.slice(), f: g.entries[vid].f } : null,
      guessedIds: g.phase === 'guess' ? Object.keys(g.guesses) : [],
      totalGuessers: g.phase === 'guess' ? others.length : 0,
      pendingIds: g.phase === 'guess' ? others.filter((id) => g.guesses[id] === undefined) : [],
      myGuess: g.phase === 'guess' && g.guesses[vid] !== undefined ? g.guesses[vid] : null,
      youAreAuthor: vid === author
    };
    if (g.phase === 'guess' && author && g.entries[author]) v.statements = g.entries[author].s.slice();
    if (g.phase === 'reveal' && g.result) v.result = g.result;
    if (g.phase === 'over') {
      v.all = g.order.map((pid) => ({ pid, s: g.entries[pid].s.slice(), f: g.entries[pid].f }));
      v.log = g.log.slice();
      v.stats = g.stats;
    }
    return v;
  },
  _tally(room, g, ctx) {
    const author = g.order[g.idx];
    const entry = g.entries[author];
    const voters = IDS(room).filter((id) => id !== author && g.guesses[id] !== undefined);
    const correct = voters.filter((id) => g.guesses[id] === entry.f);
    const wrong = voters.filter((id) => g.guesses[id] !== entry.f);
    wrong.forEach((id) => { ctx.addScore(room, id, 1); if (g.stats[id]) g.stats[id].wrong++; });
    correct.forEach((id) => { if (g.stats[id]) g.stats[id].caught++; });
    const allRight = voters.length > 0 && wrong.length === 0;
    if (allRight) ctx.addScore(room, author, 1);
    if (g.stats[author]) g.stats[author].fooled += wrong.length;
    g.result = { author, s: entry.s.slice(), f: entry.f, votes: Object.assign({}, g.guesses), correct, wrong, allRight, authorDrinks: allRight, totalVoters: voters.length };
    g.log.push({ round: g.round, author, s: entry.s.slice(), f: entry.f, correct: correct.length, wrong: wrong.length, allRight });
    g.phase = 'reveal';
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'submit') {
      if (g.phase !== 'write') return '大家已经交卷了';
      const s = [cleanLine(msg.s0), cleanLine(msg.s1), cleanLine(msg.s2)];
      if (s.some((x) => !x)) return '三句话都要写哦（每句 40 字以内）';
      if (s[0] === s[1] || s[0] === s[2] || s[1] === s[2]) return '三句话不能重复';
      const f = Number(msg.f);
      if (![0, 1, 2].includes(f)) return '要标出哪一句是假话';
      g.entries[p.id] = { s, f };
      if (IDS(room).every((id) => g.entries[id])) this._beginGuess(room, g);
      return true;
    }
    if (a === 'forceWrite') {
      if (!isHost(room, p)) return '只有房主能帮大家交卷';
      if (g.phase !== 'write') return false;
      IDS(room).forEach((id) => {
        if (!g.entries[id]) {
          const d = TRUTHLIE_DEFAULTS[g._auto++ % TRUTHLIE_DEFAULTS.length];
          g.entries[id] = { s: d.slice(), f: rndInt(3) };
        }
      });
      this._beginGuess(room, g);
      return true;
    }
    if (a === 'guess') {
      if (g.phase !== 'guess') return '现在不是猜题时间';
      const author = g.order[g.idx];
      if (p.id === author) return '出题人不用猜，看兄弟们发挥';
      if (g.guesses[p.id] !== undefined) return '你已经投过票了';
      const opt = Number(msg.opt);
      if (![0, 1, 2].includes(opt)) return '选一句你觉得是假话的';
      g.guesses[p.id] = opt;
      if (IDS(room).every((id) => id === author || g.guesses[id] !== undefined)) this._tally(room, g, ctx);
      return true;
    }
    if (a === 'forceGuess') {
      if (!isHost(room, p)) return '只有房主能提前揭晓';
      if (g.phase !== 'guess') return false;
      if (!Object.keys(g.guesses).length) return '还没有人猜';
      this._tally(room, g, ctx);
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'reveal') return '先看揭晓结果';
      g.idx++; g.guesses = {}; g.result = null;
      if (g.idx >= g.order.length) { g.phase = 'over'; g.idx = 0; }
      else g.phase = 'guess';
      return true;
    }
    if (a === 'again') {
      if (!isHost(room, p)) return '只有房主能再来一局';
      if (g.phase !== 'over') return false;
      const round = g.round;
      const n = this.init(room);
      n.round = round + 1;
      Object.assign(g, n);
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 15. 三句话介绍自己（匿名写三句，猜是谁写的）
// =====================================================================
function introBadLine(room, line) {
  if (line.includes('我叫')) return true;
  return room.players.some((pl) => pl.name && pl.name.length >= 2 && line.includes(pl.name));
}
GAME_SRV.intro = {
  init(room) {
    return { phase: 'write', round: 1, order: shuffle(IDS(room)), idx: 0, entries: {}, guesses: {}, result: null, log: [], stats: {}, _auto: rndInt(INTRO_DEFAULTS.length) };
  },
  _beginGuess(room, g) {
    g.phase = 'guess'; g.idx = 0; g.guesses = {}; g.result = null; g.log = [];
    statsInit(room, g);
  },
  view(room, g, vid) {
    const all = IDS(room);
    const author = g.order[g.idx] || null;
    const revealed = g.phase === 'reveal' || g.phase === 'over';
    const v = {
      phase: g.phase, round: g.round, total: all.length, idx: g.idx, totalSets: g.order.length,
      submittedIds: all.filter((id) => g.entries[id]),
      myEntry: g.entries[vid] ? { s: g.entries[vid].s.slice() } : null
    };
    if (g.phase === 'guess') {
      const set = g.entries[author] ? g.entries[author].s.slice() : [];
      v.statements = set;
      v.guessedIds = Object.keys(g.guesses);
      v.totalGuessers = all.length;
      v.pendingIds = all.filter((id) => g.guesses[id] === undefined);
      v.myGuess = g.guesses[vid] === undefined ? null : g.guesses[vid];
    }
    if (g.phase === 'reveal' && g.result) v.result = g.result;
    if (g.phase === 'over') {
      v.all = g.order.map((pid) => ({ pid, s: g.entries[pid].s.slice() }));
      v.log = g.log.slice();
      v.stats = g.stats;
    }
    return v;
  },
  _tally(room, g, ctx) {
    const author = g.order[g.idx];
    const entry = g.entries[author];
    const voters = IDS(room).filter((id) => g.guesses[id] !== undefined);
    const correct = voters.filter((id) => g.guesses[id] === author);
    const wrong = voters.filter((id) => g.guesses[id] !== author);
    wrong.forEach((id) => { ctx.addScore(room, id, 1); if (g.stats[id]) g.stats[id].wrong++; });
    correct.forEach((id) => { if (g.stats[id]) g.stats[id].caught++; });
    const allRight = voters.length > 0 && wrong.length === 0;
    if (allRight) ctx.addScore(room, author, 1);
    g.result = { author, s: entry.s.slice(), votes: Object.assign({}, g.guesses), correct, wrong, allRight, authorDrinks: allRight, totalVoters: voters.length };
    g.log.push({ round: g.round, author, s: entry.s.slice(), correct: correct.length, wrong: wrong.length, allRight });
    g.phase = 'reveal';
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'submit') {
      if (g.phase !== 'write') return '大家已经交卷了';
      const s = [cleanLine(msg.s0), cleanLine(msg.s1), cleanLine(msg.s2)];
      if (s.some((x) => !x)) return '三句话都要写哦（每句 40 字以内）';
      if (s[0] === s[1] || s[0] === s[2] || s[1] === s[2]) return '三句话不能重复';
      if (s.some((x) => introBadLine(room, x))) return '不能写名字、外号或「我叫」，要匿名哦';
      g.entries[p.id] = { s };
      if (IDS(room).every((id) => g.entries[id])) this._beginGuess(room, g);
      return true;
    }
    if (a === 'forceWrite') {
      if (!isHost(room, p)) return '只有房主能帮大家交卷';
      if (g.phase !== 'write') return false;
      IDS(room).forEach((id) => {
        if (!g.entries[id]) {
          const d = INTRO_DEFAULTS[g._auto++ % INTRO_DEFAULTS.length];
          g.entries[id] = { s: d.slice() };
        }
      });
      this._beginGuess(room, g);
      return true;
    }
    if (a === 'guess') {
      if (g.phase !== 'guess') return '现在不是猜人时间';
      if (g.guesses[p.id] !== undefined) return '你已经投过票了';
      const t = String(msg.target || '');
      if (!has(room, t)) return '选一位兄弟';
      g.guesses[p.id] = t;
      if (IDS(room).every((id) => g.guesses[id] !== undefined)) this._tally(room, g, ctx);
      return true;
    }
    if (a === 'forceTally') {
      if (!isHost(room, p)) return '只有房主能提前揭晓';
      if (g.phase !== 'guess') return false;
      if (!Object.keys(g.guesses).length) return '还没有人猜';
      this._tally(room, g, ctx);
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'reveal') return '先看揭晓结果';
      g.idx++; g.guesses = {}; g.result = null;
      if (g.idx >= g.order.length) { g.phase = 'over'; g.idx = 0; }
      else g.phase = 'guess';
      return true;
    }
    if (a === 'again') {
      if (!isHost(room, p)) return '只有房主能再来一局';
      if (g.phase !== 'over') return false;
      const round = g.round;
      const n = this.init(room);
      n.round = round + 1;
      Object.assign(g, n);
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 16. 不可能搭配（强行凑一对，匿名投票最佳脑洞）
// =====================================================================
GAME_SRV.mismatch = {
  init(room) {
    const pi = rndInt(MISMATCH_PAIRS.length);
    return { phase: 'write', round: 1, pairIdx: pi, pair: MISMATCH_PAIRS[pi].slice(), subs: {}, order: [], votes: {}, result: null };
  },
  view(room, g, vid) {
    const all = IDS(room);
    const v = {
      phase: g.phase, round: g.round, pair: g.pair.slice(), total: all.length,
      submittedIds: all.filter((id) => g.subs[id] !== undefined),
      mySub: g.subs[vid] === undefined ? null : g.subs[vid]
    };
    if (g.phase === 'vote') {
      v.options = g.order.map((pid, i) => ({ key: i, text: g.subs[pid] }));
      v.myKey = g.order.indexOf(vid);
      v.myVote = g.votes[vid] === undefined ? null : g.votes[vid];
      v.totalVoters = g.order.length;
      v.votedIds = g.order.filter((id) => g.votes[id] !== undefined);
    }
    if (g.phase === 'reveal') v.result = g.result;
    return v;
  },
  _toVote(room, g) {
    g.order = shuffle(IDS(room).filter((id) => g.subs[id] !== undefined));
    g.votes = {}; g.result = null; g.phase = 'vote';
  },
  _tally(room, g, ctx) {
    const voters = g.order.filter((id) => g.votes[id] !== undefined);
    const counts = {};
    g.order.forEach((id) => { counts[id] = 0; });
    voters.forEach((v) => { const key = g.votes[v]; const t = g.order[key]; if (t !== undefined && t !== v) counts[t]++; });
    const max = Math.max.apply(null, g.order.map((id) => counts[id]));
    const top = g.order.filter((id) => counts[id] === max && max > 0);
    const winners = top.length > 0 && top.length < g.order.length ? top : [];
    const drinkers = g.order.filter((id) => counts[id] === 0);
    drinkers.forEach((id) => ctx.addScore(room, id, 1));
    g.result = {
      items: g.order.map((pid, i) => ({ pid, key: i, text: g.subs[pid], votes: counts[pid], voters: voters.filter((v) => g.votes[v] === i) })),
      winners, drinkers, max, totalVoters: voters.length
    };
    g.phase = 'reveal';
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'submit') {
      if (g.phase !== 'write') return '已经进入投票啦';
      const t = cleanLine(msg.text, 50);
      if (!t) return '写一句强行搭配的点子吧（50 字以内）';
      g.subs[p.id] = t;
      if (IDS(room).every((id) => g.subs[id] !== undefined)) this._toVote(room, g);
      return true;
    }
    if (a === 'forceWrite') {
      if (!isHost(room, p)) return '只有房主能不等了';
      if (g.phase !== 'write') return false;
      if (Object.keys(g.subs).filter((id) => has(room, id)).length < 2) return '至少要有两位兄弟提交点子';
      this._toVote(room, g);
      return true;
    }
    if (a === 'vote') {
      if (g.phase !== 'vote') return '现在不是投票时间';
      if (!g.order.includes(p.id)) return '这一轮你没有提交点子，看大家投吧';
      if (g.votes[p.id] !== undefined) return '你已经投过票了';
      const key = Number(msg.target);
      if (!Number.isInteger(key) || key < 0 || key >= g.order.length) return '选一个点子投票';
      if (g.order[key] === p.id) return '不能投自己的点子';
      g.votes[p.id] = key;
      if (g.order.every((id) => g.votes[id] !== undefined)) this._tally(room, g, ctx);
      return true;
    }
    if (a === 'forceTally') {
      if (!isHost(room, p)) return '只有房主能提前揭晓';
      if (g.phase !== 'vote') return false;
      if (!Object.keys(g.votes).length) return '还没有人投票';
      this._tally(room, g, ctx);
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'reveal') return '先看投票结果';
      let ni = rndInt(MISMATCH_PAIRS.length);
      if (ni === g.pairIdx) ni = (ni + 1) % MISMATCH_PAIRS.length;
      g.pairIdx = ni; g.pair = MISMATCH_PAIRS[ni].slice();
      g.subs = {}; g.order = []; g.votes = {}; g.result = null; g.phase = 'write'; g.round++;
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 17. 加字游戏（轮流加一个汉字，保持通顺）
// =====================================================================
const CJK_RE = /^[\u4e00-\u9fff]$/;
GAME_SRV.addword = {
  init(room) {
    const g = { phase: 'play', round: 0, turn: null, starter: null, base: '', sentence: '', chars: [], hi: -1, history: [], result: null, maxLen: 24, _bi: -1 };
    this._newRound(room, g, rndPick(room));
    return g;
  },
  _newRound(room, g, starter) {
    let bi = rndInt(ADDWORD_BASES.length);
    if (ADDWORD_BASES.length > 1 && bi === g._bi) bi = (bi + 1) % ADDWORD_BASES.length;
    g._bi = bi;
    g.base = ADDWORD_BASES[bi];
    g.sentence = g.base;
    g.chars = Array.from(g.base);
    g.hi = -1; g.history = []; g.result = null; g.phase = 'play'; g.round++;
    g.starter = starter || g.starter || rndPick(room);
    g.turn = g.starter;
  },
  view(room, g, vid) {
    const lastBy = g.history.length ? g.history[g.history.length - 1].by : null;
    return {
      phase: g.phase, round: g.round, turn: g.turn, starter: g.starter, base: g.base,
      sentence: g.sentence, len: g.chars.length, maxLen: g.maxLen, hi: g.hi,
      history: g.history.slice(-10), lastBy, result: g.result,
      ban: ADDWORD_BAN,
      canChallenge: g.phase === 'play' && g.history.length > 0 && vid !== lastBy && vid !== g.turn
    };
  },
  _finish(room, g, ctx, loser, type, by, extra) {
    g.phase = 'over';
    if (loser) ctx.addScore(room, loser, 1);
    g.result = Object.assign({ type, loser, by, sentence: g.sentence, round: g.round }, extra || {});
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'submit') {
      if (g.phase !== 'play') return '本局已经结束了，点「下一局」';
      if (p.id !== g.turn) return '还没轮到你，等 ' + nameOf(room, g.turn) + ' 加字';
      const raw = String(msg.ch == null ? '' : msg.ch).trim();
      const arr = Array.from(raw);
      if (arr.length !== 1 || !CJK_RE.test(arr[0])) return '每次只能加 1 个汉字（不能加标点、字母、数字、空格）';
      const ch = arr[0];
      if (ADDWORD_BAN.includes(ch)) return '「' + ch + '」是语气词/助词，按规则不能加，换一个吧';
      const pos = Number(msg.pos);
      if (!Number.isInteger(pos) || pos < 0 || pos > g.chars.length) return '请点「+」选择要插入的位置';
      g.chars.splice(pos, 0, ch);
      g.sentence = g.chars.join('');
      g.hi = pos;
      g.history.push({ by: p.id, ch, pos, text: g.sentence });
      if (g.chars.length >= g.maxLen) {
        g.phase = 'over';
        g.result = { type: 'long', loser: null, by: p.id, sentence: g.sentence, round: g.round };
        return true;
      }
      g.turn = nextId(room, p.id, 1);
      return true;
    }
    if (a === 'giveUp') {
      if (g.phase !== 'play') return '本局已经结束了';
      if (p.id !== g.turn) return '还没轮到你';
      this._finish(room, g, ctx, p.id, 'giveup', p.id, {});
      return true;
    }
    if (a === 'challenge') {
      if (g.phase !== 'play') return '本局已经结束了';
      const last = g.history[g.history.length - 1];
      if (!last) return '还没人加字，没什么可举报的';
      if (p.id === last.by) return '不能举报自己';
      if (p.id === g.turn) return '轮到你加字，不是举报的时候；接不上可以点「接不上了」';
      this._finish(room, g, ctx, last.by, 'challenge', p.id, {});
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'over') return '本局还没结束';
      const r = g.result || {};
      const from = r.loser || r.by || g.turn || rndPick(room);
      this._newRound(room, g, nextId(room, from, 1));
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 18. 队友印象（秘密投票给兄弟贴标签）
// =====================================================================
GAME_SRV.impression = {
  init(room) {
    const deck = shuffle(range(IMPRESSION_QUESTIONS.length));
    return { phase: 'vote', round: 1, deck, qi: deck.pop(), answers: {}, picker: null, result: null, labels: {}, history: [] };
  },
  view(room, g, vid) {
    const all = IDS(room);
    const q = IMPRESSION_QUESTIONS[g.qi];
    const v = {
      phase: g.phase, round: g.round, question: { q: q.q, tone: q.tone }, total: all.length,
      votedIds: Object.keys(g.answers), pendingIds: all.filter((id) => g.answers[id] === undefined),
      myVote: g.answers[vid] === undefined ? null : g.answers[vid],
      labels: all.map((id) => ({ id, tags: (g.labels[id] || []).slice() })),
      history: g.history.slice(-4)
    };
    if (g.phase === 'pick') {
      v.pick = { by: g.picker, targets: all.filter((id) => id !== g.picker), q: q.q };
      v.result = g.result;
    }
    if (g.phase === 'reveal' && g.result) v.result = g.result;
    return v;
  },
  _addLabel(g, id, q) {
    if (!g.labels[id]) g.labels[id] = [];
    g.labels[id].push({ q: q.q, tone: q.tone, round: g.round });
  },
  _tally(room, g, ctx) {
    const all = IDS(room);
    const q = IMPRESSION_QUESTIONS[g.qi];
    const voters = all.filter((id) => g.answers[id] !== undefined);
    const counts = {};
    all.forEach((id) => { counts[id] = 0; });
    voters.forEach((v) => { const t = g.answers[v]; if (counts[t] !== undefined) counts[t]++; });
    const max = Math.max.apply(null, all.map((id) => counts[id]));
    const top = all.filter((id) => counts[id] === max);
    const base = {
      question: q.q, tone: q.tone,
      counts: all.map((id) => ({ id, n: counts[id], voters: voters.filter((v) => g.answers[v] === id) })),
      top: top.slice(), pickers: top.slice(), picked: null, drinkers: []
    };
    if (q.tone === 'roast') {
      top.forEach((id) => { ctx.addScore(room, id, 1); this._addLabel(g, id, q); });
      base.drinkers = top.slice();
      g.result = base;
      g.history.push({ round: g.round, q: q.q, tone: q.tone, top: top.slice(), drinkers: top.slice() });
      g.phase = 'reveal';
    } else {
      g.picker = top[0];
      g.result = base;
      g.phase = 'pick';
    }
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'vote') {
      if (g.phase !== 'vote') return '现在不是投票时间';
      if (g.answers[p.id] !== undefined) return '你已经投过票了';
      const t = String(msg.target || '');
      if (!has(room, t) || t === p.id) return '要投给一位其他的兄弟（不能投自己）';
      g.answers[p.id] = t;
      if (IDS(room).every((id) => g.answers[id] !== undefined)) this._tally(room, g, ctx);
      return true;
    }
    if (a === 'forceTally') {
      if (!isHost(room, p)) return '只有房主能提前揭晓';
      if (g.phase !== 'vote') return false;
      if (!Object.keys(g.answers).length) return '还没有人投票';
      this._tally(room, g, ctx);
      return true;
    }
    if (a === 'pickTarget') {
      if (g.phase !== 'pick' || !g.result) return '现在不需要点将';
      if (p.id !== g.picker) return '只有票王能点将';
      const t = String(msg.target || '');
      if (!has(room, t) || t === p.id) return '要选一位其他的兄弟';
      const q = IMPRESSION_QUESTIONS[g.qi];
      g.result.pickers.forEach((id) => this._addLabel(g, id, q));
      ctx.addScore(room, t, 1);
      g.result.picked = t;
      g.result.drinkers = [t];
      g.history.push({ round: g.round, q: q.q, tone: q.tone, top: g.result.top.slice(), picked: t, drinkers: [t] });
      g.phase = 'reveal';
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'reveal') return '先看揭晓结果';
      if (g.deck.length < 1) g.deck = shuffle(range(IMPRESSION_QUESTIONS.length));
      g.qi = g.deck.pop();
      g.round++; g.answers = {}; g.result = null; g.picker = null; g.phase = 'vote';
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 19. 闹钟炸弹（隐藏倒计时 + 快问快答接力）
// =====================================================================
GAME_SRV.alarm = {
  init(room) {
    return { phase: 'idle', mode: 'normal', turn: rndPick(room), fuse: 0, passes: 0, round: 0, question: '', _qi: -1 };
  },
  view(room, g) {
    return { phase: g.phase, turn: g.turn, passes: g.passes, mode: g.mode, round: g.round, question: g.question, fuse: g.phase === 'boom' ? g.fuse : 0 };
  },
  _nextQ(g) {
    let i = rndInt(ALARM_QUESTIONS.length);
    if (ALARM_QUESTIONS.length > 1 && i === g._qi) i = (i + 1) % ALARM_QUESTIONS.length;
    g._qi = i;
    g.question = ALARM_QUESTIONS[i];
  },
  _ignite(room, g, ctx) {
    const r = hotRange(g.mode);
    const fuse = r.min + rndInt(r.max - r.min + 1);
    g.fuse = fuse;
    g.turn = rndPick(room);
    g.passes = 0;
    g.phase = 'running';
    g.round++;
    this._nextQ(g);
    const rd = g.round;
    ctx.later(room, fuse, () => {
      if (g.phase !== 'running' || g.round !== rd) return;
      g.phase = 'boom';
      ctx.addScore(room, g.turn, 1);
      ctx.toastAll(room, '⏰ 叮铃铃！闹钟在 ' + nameOf(room, g.turn) + ' 手上响了，喝一口');
      ctx.broadcast(room);
    });
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'setMode') {
      if (!isHost(room, p)) return '只有房主能切换模式';
      if (g.phase === 'running') return '闹钟运行中不能切模式';
      g.mode = msg.mode === 'spicy' ? 'spicy' : 'normal';
      return true;
    }
    if (a === 'start' || a === 'again') {
      if (!isHost(room, p)) return '只有房主能上发条';
      if (g.phase === 'running') return '闹钟已经在运行了';
      this._ignite(room, g, ctx);
      return true;
    }
    if (a === 'reset') {
      if (!isHost(room, p)) return '只有房主能收闹钟';
      g.phase = 'idle'; g.round++; g.fuse = 0; g.passes = 0;
      return true;
    }
    if (a === 'pass') {
      if (g.phase !== 'running') return '闹钟不在运行中';
      if (p.id !== g.turn) return '闹钟不在你手上，别抢！';
      g.turn = nextId(room, p.id, 1);
      g.passes++;
      this._nextQ(g);
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 20. 海龟汤（内置 AI 汤主：汤底只在 AI 这里，全员一起提问推理）
// =====================================================================
const SOUP_AUTO_HINT_EVERY = 6; // 每累计 6 个提问，AI 汤主免费送一条提示
// AI 汤主判题：按题库关键词给「是 / 不是 / 无关 / 是也不是」；否定说法（「没有死」）会反向回答
function soupClassify(pi, q) {
  const qa = SOUP_QA[pi] || {};
  const text = String(q || '').replace(/\s+/g, '');
  const negatedAt = (i) => {
    const b2 = text.slice(Math.max(0, i - 2), i);
    const b3 = text.slice(Math.max(0, i - 3), i);
    if (/(是不是|有没有|会不会|能不能|要不要|是不|有没|是否)$/.test(b3)) return false;
    return /(没|不|未|非|无)[有是很会能要]?$/.test(b2);
  };
  const scan = (arr) => {
    for (const k of (arr || [])) {
      const i = text.indexOf(k);
      if (i >= 0) return { kw: k, neg: negatedAt(i) };
    }
    return null;
  };
  let h = scan(qa.both);
  if (h) return { kind: '是也不是', kw: h.kw };
  h = scan(qa.no);
  if (h) return { kind: h.neg ? '是' : '不是', kw: h.kw };
  h = scan(qa.yes);
  if (h) return { kind: h.neg ? '不是' : '是', kw: h.kw };
  return { kind: '无关', kw: null };
}
GAME_SRV.soup = {
  init(room) {
    const deck = shuffle(range(SOUP_PUZZLES.length));
    return {
      phase: 'play', round: 1, deck, pi: deck.pop(), answersLog: [], hintsShown: 0, hintLog: [],
      ai: '🤖 AI 汤主已就位！汤底只有我知道。直接在输入框里问「是 / 不是」类问题（比如「他是自杀的吗？」），我来回答；卡住了就喝一口换提示。'
    };
  },
  _load(g, pi) {
    g.pi = pi; g.hintsShown = 0; g.hintLog = []; g.answersLog = []; g.phase = 'play'; g.round++;
    g.ai = '🍜 第 ' + g.round + ' 碗汤上桌！这一碗的汤底只有 AI 汤主知道，大家开问吧。';
  },
  view(room, g, vid) {
    const pz = SOUP_PUZZLES[g.pi];
    const v = {
      phase: g.phase, round: g.round, type: pz.type, surface: pz.s, ai: g.ai || '',
      hints: pz.h.slice(0, g.hintsShown), hintsTotal: pz.h.length,
      hintLog: g.hintLog.slice(-6), answersLog: g.answersLog.slice(-16),
      bottom: g.phase === 'reveal' ? pz.b : null
    };
    if (g.phase === 'reveal') { v.title = pz.t; v.allHints = pz.h.slice(); }
    return v;
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    const pz = SOUP_PUZZLES[g.pi];
    if (a === 'ask') {
      if (g.phase !== 'play') return '已经揭晓汤底了，点「下一碗汤」继续';
      const q = cleanLine(msg.q, 60);
      if (!q) return '先输入你想问 AI 汤主的问题（是 / 不是 类）';
      const r = soupClassify(g.pi, q);
      g.answersLog.push({ by: p.id, q, kind: r.kind, kw: r.kw || null });
      if (g.answersLog.length > 40) g.answersLog = g.answersLog.slice(-40);
      g.ai = '🤖「' + q + '」→ ' + r.kind;
      if (g.answersLog.length % SOUP_AUTO_HINT_EVERY === 0 && g.hintsShown < pz.h.length) {
        g.hintsShown++;
        g.hintLog.push({ by: null, ai: true, n: g.hintsShown, text: pz.h[g.hintsShown - 1] });
        g.ai = '💡 大家问了不少了，AI 汤主免费送一条提示：' + pz.h[g.hintsShown - 1];
      }
      return true;
    }
    if (a === 'hint') {
      if (g.phase !== 'play') return '已经揭晓了';
      if (g.hintsShown >= pz.h.length) return '提示已经全部给完啦';
      g.hintsShown++;
      g.hintLog.push({ by: p.id, ai: false, n: g.hintsShown, text: pz.h[g.hintsShown - 1] });
      ctx.addScore(room, p.id, 1);
      g.ai = '🍺 ' + nameOf(room, p.id) + ' 喝了一口，AI 汤主公开第 ' + g.hintsShown + ' 条提示：' + pz.h[g.hintsShown - 1];
      return true;
    }
    if (a === 'reveal') {
      if (g.phase !== 'play') return false;
      g.phase = 'reveal';
      g.ai = '🎉 汤底揭晓！真相是：' + pz.b;
      return true;
    }
    if (a === 'next' || a === 'swap') {
      if (a === 'next' && g.phase !== 'reveal') return '先揭晓汤底';
      if (!g.deck.length) g.deck = shuffle(range(SOUP_PUZZLES.length));
      let pi = g.deck.pop();
      if (pi === g.pi && g.deck.length) { const alt = g.deck.pop(); g.deck.push(pi); pi = alt; }
      this._load(g, pi);
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 21. 礼品拍卖会（内置 AI 拍卖师：自动开拍、加价倒计时、自动落槌、请出下一件；房主也是普通竞拍者）
// =====================================================================
const AUC_MAX = 8;
GAME_SRV.auction = {
  init(room) {
    return {
      phase: 'prep', round: 1, entries: {}, lots: [], lotIdx: 0, winners: {}, history: [], lot: null,
      _gi: rndInt(AUCTION_GIFTS.length), _ki: rndInt(AUCTION_KEYWORDS.length),
      ai: '🔨 AI 拍卖师已就位！大家先在下面填好自己的礼物和玄学关键词，全部准备好后自动开拍（房主也可以提前点开始，没填的自动随机）。',
      lastResult: null
    };
  },
  _randGift(g) {
    const gi = g._gi++ % AUCTION_GIFTS.length;
    const kws = shuffle(range(AUCTION_KEYWORDS.length)).slice(0, 3).map((i) => AUCTION_KEYWORDS[(i + g._ki) % AUCTION_KEYWORDS.length]);
    return { name: AUCTION_GIFTS[gi], kw: kws.join(' · ') };
  },
  view(room, g, vid) {
    const all = IDS(room);
    const v = {
      phase: g.phase, round: g.round, total: all.length,
      readyIds: all.filter((id) => g.entries[id]),
      myGift: g.entries[vid] ? { name: g.entries[vid].name, kw: g.entries[vid].kw } : null,
      totalLots: g.lots.length, lotIdx: g.lotIdx, history: g.history.slice(),
      winners: Object.assign({}, g.winners), maxBid: AUC_MAX,
      ai: g.ai || '', lastResult: g.lastResult || null
    };
    if (g.phase === 'bidding' && g.lot) {
      const lot = g.lot;
      const eligible = all.filter((id) => id !== lot.owner && !g.winners[id]);
      v.lot = {
        owner: lot.owner, kw: lot.kw, price: lot.price, leader: lot.leader,
        bidCount: lot.bids.length, bids: lot.bids.slice(-8), eligibleIds: eligible, name: undefined
      };
    }
    if (g.phase === 'over') {
      v.lotsFinal = g.lots.map((l) => ({ owner: l.owner, name: l.name, kw: l.kw, price: l.price, winner: l.winner || null, passed: !!l.passed, bids: l.bids.slice() }));
    }
    return v;
  },
  _afterGift(room, g, ctx, p) {
    const ready = IDS(room).filter((id) => g.entries[id]).length;
    const total = IDS(room).length;
    if (ready >= total) {
      g.ai = '✅ ' + nameOf(room, p.id) + ' 的拍品已就位，全员准备完毕！' + aiSec(AI_MS.aucStart) + ' 秒后 AI 拍卖师自动开拍（房主也可以提前点开始）。';
      aiLater(room, g, ctx, AI_MS.aucStart, () => {
        if (g.phase !== 'prep') return;
        GAME_SRV.auction._begin(room, g, ctx, true);
      });
    } else {
      g.ai = '✅ ' + nameOf(room, p.id) + ' 的拍品已就位（' + ready + '/' + total + '），还差 ' + (total - ready) + ' 位兄弟，人齐自动开拍。';
    }
  },
  _begin(room, g, ctx, byAi) {
    IDS(room).forEach((id) => { if (!g.entries[id]) g.entries[id] = this._randGift(g); });
    g.lots = shuffle(IDS(room)).map((id) => ({ owner: id, name: g.entries[id].name, kw: g.entries[id].kw, price: 0, leader: null, bids: [], winner: null, passed: false }));
    g.lotIdx = 0; g.winners = {}; g.history = []; g.lastResult = null;
    g.ai = (byAi ? '⏰ 全员准备完毕，' : '') + '🔨 第 ' + g.round + ' 届拍卖会正式开始！' + g.lots.length + ' 件神秘拍品即将登场，每次加价 1 口，最高 ' + AUC_MAX + ' 口封顶。';
    this._startLot(room, g, ctx);
  },
  _startLot(room, g, ctx) {
    g.lot = g.lots[g.lotIdx];
    g.phase = 'bidding';
    g.ai = '🔔 第 ' + (g.lotIdx + 1) + '/' + g.lots.length + ' 件拍品上场！主人：' + nameOf(room, g.lot.owner) + ' · 关键词「' + g.lot.kw + '」。起拍 1 口，每次加价 1 口——' + aiSec(AI_MS.aucOpen) + ' 秒内无人出价将流拍！';
    aiLater(room, g, ctx, AI_MS.aucOpen, () => { GAME_SRV.auction._hammer(room, g, ctx, true); });
  },
  _hammer(room, g, ctx, byAi) {
    if (g.phase !== 'bidding' || !g.lot) return;
    const lot = g.lot;
    if (lot.leader) {
      lot.winner = lot.leader;
      g.winners[lot.leader] = { lotOwner: lot.owner, name: lot.name, kw: lot.kw, price: lot.price };
      ctx.addScore(room, lot.leader, lot.price);
    } else {
      lot.passed = true;
    }
    g.history.push({ idx: g.lotIdx, owner: lot.owner, kw: lot.kw, price: lot.price, winner: lot.winner, passed: lot.passed, name: lot.name });
    g.lastResult = { idx: g.lotIdx, owner: lot.owner, kw: lot.kw, name: lot.name, price: lot.price, winner: lot.winner, passed: lot.passed, byAi: !!byAi };
    if (lot.winner) {
      g.ai = '🔨 ' + (byAi ? '倒计时结束，' : '') + '成交！' + nameOf(room, lot.winner) + ' 出价 ' + lot.price + ' 口拍得「' + lot.name + '」（原主人 ' + nameOf(room, lot.owner) + '）——先喝 ' + lot.price + ' 口，再收下礼物！';
    } else {
      g.ai = '🔨 ' + (byAi ? '倒计时结束，' : '') + '无人出价，第 ' + (g.lotIdx + 1) + ' 件拍品流拍！';
    }
    g.lotIdx++;
    if (g.lotIdx >= g.lots.length) {
      aiCancel(g);
      g.phase = 'over'; g.lot = null;
      g.ai = g.ai + ' 🎉 全部拍品拍完，第 ' + g.round + ' 届拍卖会圆满结束！';
    } else {
      g.phase = 'gap'; g.lot = null;
      g.ai = g.ai + ' 稍等片刻，下一件拍品马上登场…';
      aiLater(room, g, ctx, AI_MS.aucGap, () => {
        if (g.phase !== 'gap') return;
        GAME_SRV.auction._startLot(room, g, ctx);
      });
    }
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'setGift') {
      if (g.phase !== 'prep') return '拍卖已经开始了';
      const name = cleanLine(msg.name, 16);
      const kw = cleanLine(msg.kw, 20);
      if (!name) return '先写一下你的礼物 / 整活承诺是什么';
      g.entries[p.id] = { name, kw: kw || '神秘' };
      this._afterGift(room, g, ctx, p);
      return true;
    }
    if (a === 'randomGift') {
      if (g.phase !== 'prep') return '拍卖已经开始了';
      g.entries[p.id] = this._randGift(g);
      this._afterGift(room, g, ctx, p);
      return true;
    }
    if (a === 'begin') {
      if (!isHost(room, p)) return '只有房主能提前开始拍卖';
      if (g.phase !== 'prep') return false;
      this._begin(room, g, ctx, false);
      return true;
    }
    if (a === 'bid') {
      if (g.phase !== 'bidding' || !g.lot) return '现在不在竞拍时间';
      const lot = g.lot;
      if (lot.owner === p.id) return '这是你自己的礼物，不能拍';
      if (g.winners[p.id]) return '你已经拍得一件礼物了，把机会留给兄弟';
      if (lot.leader === p.id) return '你已经是当前最高价了';
      if (lot.price >= AUC_MAX) return '已经封顶 ' + AUC_MAX + ' 口，等 AI 拍卖师落槌';
      lot.price++;
      lot.leader = p.id;
      lot.bids.push({ by: p.id, amount: lot.price });
      const maxed = lot.price >= AUC_MAX;
      g.ai = '💰 ' + nameOf(room, p.id) + ' 出价 ' + lot.price + ' 口！' + (maxed ? '已封顶 ' + AUC_MAX + ' 口，' + aiSec(AI_MS.aucMaxWait) + ' 秒后自动落槌！' : '还有更高的吗？' + aiSec(AI_MS.aucHammer) + ' 秒内无人加价自动落槌。');
      aiLater(room, g, ctx, maxed ? AI_MS.aucMaxWait : AI_MS.aucHammer, () => { GAME_SRV.auction._hammer(room, g, ctx, true); });
      return true;
    }
    if (a === 'hammer') {
      if (!isHost(room, p)) return '只有房主能代拍落槌';
      if (g.phase !== 'bidding' || !g.lot) return false;
      this._hammer(room, g, ctx, false);
      return true;
    }
    if (a === 'again') {
      if (!isHost(room, p)) return '只有房主能再开一场';
      if (g.phase !== 'over') return false;
      const round = g.round;
      const n = this.init(room);
      n.round = round + 1;
      Object.assign(g, n);
      g.ai = '🔨 第 ' + g.round + ' 届拍卖会开始准备！大家填好新拍品，全员准备好后 AI 拍卖师自动开拍。';
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 22. 你是谁（额头卡片：别人都看得到，只有自己看不到）
// =====================================================================
GAME_SRV.whoami = {
  init(room) {
    const ids = IDS(room);
    const deck = shuffle(range(WHO_WORDS.length));
    const words = {};
    ids.forEach((id) => { words[id] = deck.pop(); });
    return {
      phase: 'ask', turn: rndPick(room), round: 1, maxRounds: 3, turnNo: 0, totalTurns: 3 * ids.length,
      words, hintUsed: {}, hintLog: [], options: [], correctIdx: -1, guess: null, history: []
    };
  },
  view(room, g, vid) {
    const all = IDS(room);
    const isTurn = !!g.turn && vid === g.turn;
    const revealed = g.phase === 'result' || g.phase === 'over';
    const v = {
      phase: g.phase, turn: g.turn, round: g.round, maxRounds: g.maxRounds, turnNo: Math.min(g.turnNo + 1, g.totalTurns),
      totalTurns: g.totalTurns, youAreTurn: isTurn, hintUsed: !!g.hintUsed[g.turnNo],
      hintLog: g.hintLog.slice(-6), history: g.history.slice()
    };
    if (g.turn && g.words[g.turn] !== undefined && (!isTurn || revealed)) {
      const tw = WHO_WORDS[g.words[g.turn]];
      v.turnWord = { w: tw.w, c: tw.c };
    }
    if (g.phase === 'guess') v.options = g.options.map((i) => ({ w: WHO_WORDS[i].w, c: WHO_WORDS[i].c }));
    if (g.phase === 'result' && g.guess) v.guess = Object.assign({}, g.guess);
    if (g.phase === 'over') v.allWords = all.map((id) => ({ id, w: WHO_WORDS[g.words[id]].w, c: WHO_WORDS[g.words[id]].c }));
    return v;
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'hint') {
      if (g.phase !== 'ask') return '现在不能要提示';
      if (p.id !== g.turn) return '只有轮到的兄弟能要提示';
      if (g.hintUsed[g.turnNo]) return '这张卡的提示已经用过了';
      g.hintUsed[g.turnNo] = true;
      g.hintLog.push({ by: p.id, cat: WHO_WORDS[g.words[p.id]].c, round: g.round });
      return true;
    }
    if (a === 'toGuess') {
      if (g.phase !== 'ask') return '现在不能开始猜';
      if (p.id !== g.turn) return '还没轮到你猜';
      const own = g.words[p.id];
      const cat = WHO_WORDS[own].c;
      const same = shuffle(range(WHO_WORDS.length).filter((i) => i !== own && WHO_WORDS[i].c === cat)).slice(0, 5);
      const used = new Set([own].concat(same));
      if (same.length < 5) {
        const rest = shuffle(range(WHO_WORDS.length).filter((i) => !used.has(i)));
        for (const i of rest) { if (same.length >= 5) break; same.push(i); used.add(i); }
      }
      g.options = shuffle([own].concat(same));
      g.correctIdx = g.options.indexOf(own);
      g.phase = 'guess';
      return true;
    }
    if (a === 'guess') {
      if (g.phase !== 'guess') return '现在不是猜词时间';
      if (p.id !== g.turn) return '轮到的兄弟才能猜';
      const opt = Number(msg.opt);
      if (!Number.isInteger(opt) || opt < 0 || opt >= g.options.length) return '选一个候选词';
      const correct = opt === g.correctIdx;
      const word = WHO_WORDS[g.words[p.id]].w;
      const pick = WHO_WORDS[g.options[opt]].w;
      if (!correct) ctx.addScore(room, p.id, 1);
      g.guess = { pick, correct, word, round: g.round, hint: !!g.hintUsed[g.turnNo] };
      g.history.push({ turnPid: p.id, round: g.round, word, pick, correct, hint: !!g.hintUsed[g.turnNo] });
      g.phase = 'result';
      return true;
    }
    if (a === 'next') {
      if (g.phase !== 'result') return '先看猜词结果';
      g.turnNo++;
      g.options = []; g.correctIdx = -1; g.guess = null;
      if (g.turnNo >= g.totalTurns) { g.phase = 'over'; g.turn = null; }
      else {
        g.turn = nextId(room, g.turn, 1);
        g.round = Math.floor(g.turnNo / room.players.length) + 1;
        g.phase = 'ask';
      }
      return true;
    }
    if (a === 'again') {
      if (!isHost(room, p)) return '只有房主能再来一局';
      if (g.phase !== 'over') return false;
      Object.assign(g, this.init(room));
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 23. 酒桌大富翁（20 格环形棋盘，买地 + 踩地盘掷骰 PK）
// =====================================================================
const MONO_START = 1000, MONO_SALARY = 200, MONO_MAX_ROUNDS = 4;
function monoTotal(room, g, id) {
  let t = g.money[id] || 0;
  Object.keys(g.props).forEach((k) => { if (g.props[k] === id) t += MONOPOLY_BOARD[Number(k)].price || 0; });
  return t;
}
GAME_SRV.monopoly = {
  init(room) {
    const ids = IDS(room);
    const money = {}, pos = {};
    ids.forEach((id) => { money[id] = MONO_START; pos[id] = 0; });
    return {
      phase: 'ready', turn: ids[0], round: 1, maxRounds: MONO_MAX_ROUNDS, turnNo: 1, totalTurns: MONO_MAX_ROUNDS * ids.length,
      money, pos, props: {}, last: null, pending: null, log: [], final: null, _c: rndInt(MONOPOLY_CHANCE.length), _f: rndInt(MONOPOLY_FATE.length)
    };
  },
  _advance(room, g, ctx, byId) {
    g.pending = null;
    g.turnNo++;
    const alive = IDS(room);
    if (g.turnNo > g.totalTurns) {
      g.phase = 'over';
      const assets = alive.map((id) => ({ id, total: monoTotal(room, g, id), money: g.money[id], props: Object.keys(g.props).filter((k) => g.props[k] === id).map(Number) }));
      const min = Math.min.apply(null, assets.map((x) => x.total));
      const losers = assets.filter((x) => x.total === min).map((x) => x.id);
      losers.forEach((id) => ctx.addScore(room, id, 1));
      assets.sort((x, y) => y.total - x.total);
      g.final = { assets, losers };
      g.last = null;
      return;
    }
    g.turn = nextId(room, byId, 1);
    g.round = Math.floor((g.turnNo - 1) / alive.length) + 1;
    g.phase = 'ready';
  },
  _pushLog(g, by, text) {
    g.log.push({ round: g.round, by, text });
    if (g.log.length > 10) g.log = g.log.slice(-10);
  },
  view(room, g) {
    const all = IDS(room);
    return {
      phase: g.phase, turn: g.turn, round: g.round, maxRounds: g.maxRounds, turnNo: Math.min(g.turnNo, g.totalTurns), totalTurns: g.totalTurns,
      money: g.money, pos: g.pos, props: g.props, last: g.last, log: g.log.slice(-8), final: g.final,
      buy: g.phase === 'buy' && g.pending ? { tile: g.pending.tile, price: MONOPOLY_BOARD[g.pending.tile].price, canAfford: (g.money[g.turn] || 0) >= MONOPOLY_BOARD[g.pending.tile].price } : null,
      pick: g.phase === 'pick' && g.pending ? { by: g.turn, targets: all.filter((id) => id !== g.turn), card: g.pending.cardText } : null
    };
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    if (a === 'roll') {
      if (g.phase === 'buy') return '先决定买不买这块地';
      if (g.phase === 'pick') return '先把点将选完';
      if (g.phase !== 'ready') return '本局已经结束了';
      if (p.id !== g.turn) return '还没轮到你，等 ' + nameOf(room, g.turn) + ' 掷骰子';
      const d1 = rollDie(), d2 = rollDie(), sum = d1 + d2;
      const from = g.pos[p.id] || 0;
      const raw = from + sum;
      const to = raw % MONOPOLY_BOARD.length;
      const passedGo = raw >= MONOPOLY_BOARD.length;
      g.pos[p.id] = to;
      if (passedGo) g.money[p.id] = (g.money[p.id] || 0) + MONO_SALARY;
      const tile = MONOPOLY_BOARD[to];
      const me = nameOf(room, p.id);
      const ev = { d1, d2, sum, from, to, passedGo, tile: to, kind: tile.t, text: '', detail: '', tone: 'safe', pk: null, card: null, target: null, bought: false };
      if (tile.t === 'prop') {
        const owner = g.props[to];
        if (!owner) {
          if ((g.money[p.id] || 0) >= tile.price) {
            g.pending = { tile: to };
            g.phase = 'buy';
            ev.text = me + ' 走到无主的「' + tile.n + '」';
            ev.detail = '售价 ' + tile.price + ' 元，要买下吗？';
            ev.tone = 'gold';
            g.last = ev;
            return true;
          }
          ev.text = me + ' 走到「' + tile.n + '」，但钱不够，只能路过';
          ev.tone = 'safe';
        } else if (owner === p.id) {
          ev.text = me + ' 回到自家地盘「' + tile.n + '」，歇口气';
          ev.tone = 'safe';
        } else {
          const dl = rollDie(), dv = rollDie();
          const visitorWins = dv > dl;
          const loser = visitorWins ? owner : p.id;
          const sips = visitorWins ? 1 : tile.lvl;
          ctx.addScore(room, loser, sips);
          ev.pk = { landlord: owner, visitor: p.id, dl, dv, visitorWins, loser, sips };
          ev.text = me + ' 踩到 ' + nameOf(room, owner) + ' 的「' + tile.n + '」，掷骰 PK！';
          if (visitorWins) ev.detail = '房东 ' + nameOf(room, owner) + ' 掷出 ' + dl + ' 点，访客 ' + me + ' 掷出 ' + dv + ' 点 → 访客赢，房东喝 1 口';
          else if (dv === dl) ev.detail = '房东 ' + nameOf(room, owner) + ' 掷出 ' + dl + ' 点，访客 ' + me + ' 掷出 ' + dv + ' 点 → 平局地主主场，访客 ' + me + ' 喝 ' + sips + ' 口';
          else ev.detail = '房东 ' + nameOf(room, owner) + ' 掷出 ' + dl + ' 点，访客 ' + me + ' 掷出 ' + dv + ' 点 → 房东赢，访客 ' + me + ' 喝 ' + sips + ' 口';
          ev.tone = visitorWins ? 'gold' : 'warn';
          ev.target = loser;
        }
      } else if (tile.t === 'penalty') {
        ctx.addScore(room, p.id, 1);
        ev.text = me + ' 踩到罚酒格，自罚一口';
        ev.detail = '💀 罚酒格：' + me + ' 喝一口';
        ev.tone = 'danger'; ev.target = p.id;
      } else if (tile.t === 'rest') {
        ev.text = me + ' 走到「' + tile.n + '」，安全休息';
        ev.tone = 'safe';
      } else if (tile.t === 'go') {
        ev.text = me + ' 正好停在起点，领了工资歇口气';
        ev.tone = 'safe';
      } else if (tile.t === 'chance' || tile.t === 'fate') {
        const pool = tile.t === 'chance' ? MONOPOLY_CHANCE : MONOPOLY_FATE;
        let ci = rndInt(pool.length);
        if (tile.t === 'chance') { if (pool.length > 1 && ci === g._c) ci = (ci + 1) % pool.length; g._c = ci; }
        else { if (pool.length > 1 && ci === g._f) ci = (ci + 1) % pool.length; g._f = ci; }
        const card = pool[ci];
        ev.card = { deck: tile.t, text: card.text, icon: tile.t === 'chance' ? '❓' : '⚡' };
        ev.text = me + ' 抽到' + (tile.t === 'chance' ? '机会' : '命运') + '卡：' + card.text;
        if (card.t === 'gain') { g.money[p.id] = (g.money[p.id] || 0) + card.n; ev.detail = '现金 +' + card.n + ' 元'; ev.tone = 'gold'; }
        else if (card.t === 'lose') { g.money[p.id] = Math.max(0, (g.money[p.id] || 0) - card.n); ev.detail = '现金 -' + card.n + ' 元'; ev.tone = 'warn'; }
        else if (card.t === 'self') { ctx.addScore(room, p.id, 1); ev.detail = me + ' 喝一口'; ev.tone = 'danger'; ev.target = p.id; }
        else if (card.t === 'all') { IDS(room).forEach((id) => ctx.addScore(room, id, 1)); ev.detail = '全场各喝一口'; ev.tone = 'danger'; }
        else if (card.t === 'pick') {
          g.pending = { card: tile.t, cardText: card.text };
          g.phase = 'pick';
          ev.detail = me + ' 点将一位兄弟喝一口';
          ev.tone = 'gold';
          g.last = ev;
          return true;
        } else if (card.t === 'poorest' || card.t === 'richest') {
          const totals = IDS(room).map((id) => ({ id, t: monoTotal(room, g, id) }));
          const target = card.t === 'poorest'
            ? totals.reduce((m, x) => (x.t < m.t ? x : m), totals[0]).id
            : totals.reduce((m, x) => (x.t > m.t ? x : m), totals[0]).id;
          ctx.addScore(room, target, 1);
          ev.target = target;
          ev.detail = (card.t === 'poorest' ? '当前最穷的 ' : '当前最富的 ') + nameOf(room, target) + ' 喝一口';
          ev.tone = 'warn';
        } else { ev.detail = '平安无事'; ev.tone = 'safe'; }
      }
      this._pushLog(g, p.id, ev.text);
      g.last = ev;
      this._advance(room, g, ctx, p.id);
      return true;
    }
    if (a === 'buy') {
      if (g.phase !== 'buy' || !g.pending) return '现在不需要买地';
      if (p.id !== g.turn) return '这一步由当前玩家决定';
      const to = g.pending.tile, tile = MONOPOLY_BOARD[to];
      if ((g.money[p.id] || 0) < tile.price) return '钱不够，只能路过';
      g.money[p.id] -= tile.price;
      g.props[to] = p.id;
      const ev = g.last || {};
      ev.bought = true;
      ev.text = nameOf(room, p.id) + ' 花 ' + tile.price + ' 元买下「' + tile.n + '」';
      ev.detail = '现在这里是你的地盘，别人踩到要和你掷骰 PK';
      ev.tone = 'gold'; ev.target = p.id;
      g.last = ev;
      this._pushLog(g, p.id, ev.text);
      this._advance(room, g, ctx, p.id);
      return true;
    }
    if (a === 'skip') {
      if (g.phase !== 'buy' || !g.pending) return '现在不需要做决定';
      if (p.id !== g.turn && !isHost(room, p)) return '只有当前玩家或房主能跳过';
      const tile = MONOPOLY_BOARD[g.pending.tile];
      const ev = g.last || {};
      ev.detail = nameOf(room, g.turn) + ' 没买，路过「' + tile.n + '」';
      ev.tone = 'safe';
      g.last = ev;
      this._advance(room, g, ctx, g.turn);
      return true;
    }
    if (a === 'pickTarget') {
      if (g.phase !== 'pick' || !g.pending) return '现在不需要点将';
      if (p.id !== g.turn) return '这一步由当前玩家操作';
      const t = String(msg.target || '');
      if (!has(room, t) || t === p.id) return '要选一位其他的兄弟';
      ctx.addScore(room, t, 1);
      const ev = g.last || {};
      ev.target = t;
      ev.detail = nameOf(room, p.id) + ' 点将 → ' + nameOf(room, t) + ' 喝一口';
      ev.tone = 'warn';
      g.last = ev;
      this._advance(room, g, ctx, p.id);
      return true;
    }
    if (a === 'again') {
      if (!isHost(room, p)) return '只有房主能再来一局';
      if (g.phase !== 'over') return false;
      Object.assign(g, this.init(room));
      return true;
    }
    return '未知操作';
  }
};

// =====================================================================
// 24. 狼人杀（内置 AI 法官：发牌、夜晚计时、天亮播报、讨论计时、计票、下一夜全自动；房主也是普通玩家）
// =====================================================================
const WW_ROLE_NAME = { wolf: '狼人', seer: '预言家', witch: '女巫', hunter: '猎人', civil: '平民' };
const WW_ROLE_ICON = { wolf: '🐺', seer: '🔮', witch: '🧪', hunter: '🔫', civil: '👤' };
function wwConfig(n) {
  if (n <= 4) return ['wolf', 'seer', 'witch', 'civil'];
  if (n === 5) return ['wolf', 'seer', 'witch', 'civil', 'civil'];
  if (n === 6) return ['wolf', 'wolf', 'seer', 'witch', 'civil', 'civil'];
  if (n === 7) return ['wolf', 'wolf', 'seer', 'witch', 'hunter', 'civil', 'civil'];
  return ['wolf', 'wolf', 'seer', 'witch', 'hunter', 'civil', 'civil', 'civil'];
}
function wwWolves(room, g) { return g.alive.filter((id) => g.roles[id] === 'wolf'); }
function wwNew(room) {
  const ids = IDS(room);
  const list = shuffle(wwConfig(ids.length));
  const roles = {};
  ids.forEach((id, i) => { roles[id] = list[i]; });
  return {
    round: 0, phase: 'night', roles, alive: ids.slice(), order: ids.slice(),
    night: null, witch: { heal: true, poison: true }, seerLog: [], lastNight: null,
    votes: {}, voteResult: null, hunterShot: null, _afterHunter: null, winner: null, losers: [], log: [], ai: ''
  };
}
function wwNightReset(room, g) {
  g.round++;
  g.phase = 'night';
  g.night = { wolfLead: wwWolves(room, g)[0] || null, wolfPick: null, seerPick: null, seerResult: null, witchDone: false, witchUsed: null, witchTarget: null, resolved: false };
  g.lastNight = null; g.votes = {}; g.voteResult = null; g.hunterShot = null; g._afterHunter = null;
}
function wwNightReady(room, g) {
  const n = g.night;
  if (!n || n.resolved) return true;
  if (n.wolfLead && n.wolfPick === null) return false;
  if (g.alive.some((id) => g.roles[id] === 'seer') && n.seerPick === null) return false;
  if (g.alive.some((id) => g.roles[id] === 'witch') && !n.witchDone) return false;
  return true;
}
function wwOutcome(room, g) {
  const wolves = wwWolves(room, g).length;
  const goods = g.alive.length - wolves;
  if (wolves === 0) return 'good';
  if (wolves >= goods) return 'wolf';
  return null;
}
function wwFinish(room, g, ctx, winner) {
  g.phase = 'final';
  g.winner = winner;
  const losers = IDS(room).filter((id) => (winner === 'good' ? g.roles[id] === 'wolf' : g.roles[id] !== 'wolf'));
  losers.forEach((id) => ctx.addScore(room, id, 1));
  g.losers = losers;
  g.hunterShot = null;
  g.votes = {};
  g.ai = '🎉 游戏结束：' + (winner === 'good' ? '好人阵营' : '狼人阵营') + '获胜！输的一方（' + losers.map((id) => nameOf(room, id)).join('、') + '）各喝一口。';
  ctx.toastAll(room, '🎉 ' + (winner === 'good' ? '好人阵营' : '狼人阵营') + '获胜！输的一方各喝一口');
}
function wwAfterDeaths(room, g, ctx, next) {
  const w = wwOutcome(room, g);
  if (w) { wwFinish(room, g, ctx, w); return; }
  g.phase = next === 'dawn' ? 'dawn' : 'reveal';
}
// ---------- AI 法官：自动推进 ----------
function wwArmVote(room, g, ctx) {
  aiLater(room, g, ctx, AI_MS.wwVote, () => {
    if (g.phase !== 'vote') return;
    if (g.alive.some((id) => g.votes[id] !== undefined)) {
      wwTallyVotes(room, g, ctx);
    } else {
      g.ai = '🗳️ 还没人投票，AI 法官再等 ' + aiSec(AI_MS.wwVote) + ' 秒…';
      wwArmVote(room, g, ctx);
    }
  });
}
// 按当前阶段设置 AI 法官播报，并挂好下一步自动计时器（同一时刻只有一个 AI 定时器生效）
function wwAiSync(room, g, ctx) {
  if (g.phase === 'final') { aiCancel(g); if (!g.ai) g.ai = '🎉 游戏结束！'; return; }
  if (g.phase === 'night') {
    g.ai = '🌙 第 ' + g.round + ' 夜：天黑请闭眼——狼人请睁眼选目标，预言家请查验，女巫请用药。' + aiSec(AI_MS.wwNight) + ' 秒内没行动的玩家，AI 法官会自动代为处理。';
    aiLater(room, g, ctx, AI_MS.wwNight, () => {
      if (g.phase !== 'night' || !g.night || g.night.resolved) return;
      const nn = g.night; const notes = [];
      if (nn.wolfLead && nn.wolfPick === null) {
        const ts = g.alive.filter((id) => g.roles[id] !== 'wolf');
        if (ts.length) { nn.wolfPick = ts[rndInt(ts.length)]; notes.push('狼人超时，自动刀了 ' + nameOf(room, nn.wolfPick)); }
      }
      if (g.alive.some((id) => g.roles[id] === 'seer') && nn.seerPick === null) {
        const sid = g.alive.find((id) => g.roles[id] === 'seer');
        const ts = g.alive.filter((id) => id !== sid);
        if (ts.length) {
          const t = ts[rndInt(ts.length)]; const isWolf = g.roles[t] === 'wolf';
          nn.seerPick = t; nn.seerResult = { target: t, isWolf };
          g.seerLog.push({ round: g.round, target: t, isWolf });
          notes.push('预言家超时，自动查验了 ' + nameOf(room, t));
        }
      }
      if (!nn.witchDone) {
        nn.witchUsed = null; nn.witchTarget = null; nn.witchDone = true;
        if (g.alive.some((id) => g.roles[id] === 'witch')) notes.push('女巫超时，视为不用药');
      }
      wwResolveNight(room, g, ctx);
      if (notes.length) g.ai = (g.ai || '') + '（⏰ ' + notes.join('；') + '）';
    });
    return;
  }
  if (g.phase === 'dawn') {
    const ln = g.lastNight || { deaths: [], saved: false, hadKill: false, shot: null };
    let txt = ln.deaths.length
      ? '🌅 第 ' + g.round + ' 天天亮了！昨晚倒牌：' + ln.deaths.map((id) => nameOf(room, id)).join('、') + '（出局者身份暂不公开）。'
      : '🌅 第 ' + g.round + ' 天天亮了！昨晚是平安夜——' + (ln.saved ? '女巫用解药救回了被刀的人。' : (ln.hadKill ? '被刀的人被救下了。' : '狼人今晚没有刀人。'));
    if (ln.shot) txt += ' 猎人 ' + nameOf(room, ln.shot.by) + ' 临死开枪带走了 ' + nameOf(room, ln.shot.target) + '。';
    g.ai = txt + ' ' + aiSec(AI_MS.wwDawn) + ' 秒后自动进入白天讨论（任意玩家也可以点按钮提前进入）。';
    aiLater(room, g, ctx, AI_MS.wwDawn, () => {
      if (g.phase !== 'dawn') return;
      g.phase = 'discuss';
      wwAiSync(room, g, ctx);
    });
    return;
  }
  if (g.phase === 'discuss') {
    g.ai = '☀️ 第 ' + g.round + ' 天白天讨论开始！存活 ' + g.alive.length + ' 人：' + g.alive.map((id) => nameOf(room, id)).join('、') + '。大家现场讨论昨晚谁最可疑，' + aiSec(AI_MS.wwDiscuss) + ' 秒后自动开始投票；任意存活玩家可以点「讨论完了，开始投票」提前进入。';
    aiLater(room, g, ctx, AI_MS.wwDiscuss, () => {
      if (g.phase !== 'discuss') return;
      g.phase = 'vote'; g.votes = {}; g.voteResult = null;
      wwAiSync(room, g, ctx);
    });
    return;
  }
  if (g.phase === 'vote') {
    g.ai = '🗳️ 第 ' + g.round + ' 天投票开始！所有存活玩家同时暗投（不能投自己，也可以弃票），全部投完自动公开；' + aiSec(AI_MS.wwVote) + ' 秒后 AI 法官按已投票数计票。';
    wwArmVote(room, g, ctx);
    return;
  }
  if (g.phase === 'reveal') {
    const vr = g.voteResult || { eliminated: null, max: 0 };
    let txt;
    if (vr.eliminated) txt = '📢 第 ' + g.round + ' 天投票结果：' + nameOf(room, vr.eliminated) + ' 被放逐，身份是 ' + WW_ROLE_ICON[vr.role] + ' ' + WW_ROLE_NAME[vr.role] + '！';
    else txt = '📢 第 ' + g.round + ' 天投票结果：' + (vr.max <= 0 ? '全员弃票，无人出局。' : '平票，无人出局。');
    g.ai = txt + ' ' + aiSec(AI_MS.wwNext) + ' 秒后自动天黑进入第 ' + (g.round + 1) + ' 夜（任意玩家也可以点按钮提前）。';
    aiLater(room, g, ctx, AI_MS.wwNext, () => {
      if (g.phase !== 'reveal') return;
      wwNightReset(room, g);
      wwAiSync(room, g, ctx);
    });
    return;
  }
  if (g.phase === 'hunter') {
    const hs = g.hunterShot;
    g.ai = '🔫 ' + nameOf(room, hs.by) + ' 倒牌并亮出猎人身份，可以带走一名存活玩家。' + aiSec(AI_MS.wwHunter) + ' 秒内不选视为放弃开枪。';
    aiLater(room, g, ctx, AI_MS.wwHunter, () => {
      if (g.phase !== 'hunter' || !g.hunterShot || g.hunterShot.done) return;
      const by = g.hunterShot.by;
      wwHunterDone(room, g, ctx, null);
      g.ai = '⏰ 猎人 ' + nameOf(room, by) + ' 没有开枪，视为放弃。' + (g.ai || '');
    });
    return;
  }
}
function wwResolveNight(room, g, ctx) {
  const n = g.night;
  if (!n || n.resolved) return;
  n.resolved = true;
  const kill = n.wolfPick;
  const saved = !!kill && n.witchUsed === 'heal';
  const poison = n.witchUsed === 'poison' ? n.witchTarget : null;
  const deaths = [];
  if (kill && !saved) deaths.push(kill);
  if (poison && !deaths.includes(poison)) deaths.push(poison);
  const hunterDead = deaths.find((id) => g.roles[id] === 'hunter' && id !== poison);
  g.lastNight = { round: g.round, deaths: deaths.slice(), saved, hadKill: !!kill, shot: null };
  g.log.push({ round: g.round, type: 'night', deaths: deaths.slice() });
  if (g.log.length > 12) g.log = g.log.slice(-12);
  deaths.forEach((id) => { g.alive = g.alive.filter((x) => x !== id); });
  if (hunterDead && g.alive.length > 0) {
    g.phase = 'hunter';
    g.hunterShot = { by: hunterDead, source: 'night', done: false, target: null };
    g._afterHunter = 'dawn';
    wwAiSync(room, g, ctx);
    return;
  }
  wwAfterDeaths(room, g, ctx, 'dawn');
  wwAiSync(room, g, ctx);
}
function wwTallyVotes(room, g, ctx) {
  const counts = {};
  g.alive.forEach((id) => { counts[id] = 0; });
  const voters = g.alive.filter((id) => g.votes[id] !== undefined);
  voters.forEach((v) => { const t = g.votes[v]; if (t && counts[t] !== undefined) counts[t]++; });
  const entries = g.alive.map((id) => ({ id, n: counts[id], voters: voters.filter((v) => g.votes[v] === id) }));
  const max = Math.max.apply(null, entries.map((e) => e.n));
  let eliminated = null, role = null, tie = false;
  if (max <= 0) tie = true;
  else {
    const top = entries.filter((e) => e.n === max);
    if (top.length > 1) tie = true;
    else { eliminated = top[0].id; role = g.roles[eliminated]; }
  }
  g.voteResult = {
    eliminated, role, tie, counts: entries, max, round: g.round,
    abstain: g.alive.filter((id) => g.votes[id] === '')
  };
  g.log.push({ round: g.round, type: 'vote', eliminated, role, tie });
  if (g.log.length > 12) g.log = g.log.slice(-12);
  if (!eliminated) { g.phase = 'reveal'; wwAiSync(room, g, ctx); return; }
  g.alive = g.alive.filter((id) => id !== eliminated);
  if (role === 'hunter' && g.alive.length > 0) {
    g.phase = 'hunter';
    g.hunterShot = { by: eliminated, source: 'vote', done: false, target: null };
    g._afterHunter = 'afterVote';
    wwAiSync(room, g, ctx);
    return;
  }
  wwAfterDeaths(room, g, ctx, 'afterVote');
  wwAiSync(room, g, ctx);
}
function wwHunterDone(room, g, ctx, target) {
  const hs = g.hunterShot;
  if (!hs || hs.done) return;
  hs.done = true;
  hs.target = target || null;
  if (target) {
    g.alive = g.alive.filter((id) => id !== target);
    g.log.push({ round: g.round, type: 'shot', by: hs.by, target });
    if (g.log.length > 12) g.log = g.log.slice(-12);
    if (g.lastNight && hs.source === 'night') g.lastNight.shot = { by: hs.by, target };
  }
  const after = g._afterHunter || 'dawn';
  g._afterHunter = null;
  wwAfterDeaths(room, g, ctx, after);
  wwAiSync(room, g, ctx);
}
GAME_SRV.werewolf = {
  init(room, ctx) {
    const g = wwNew(room);
    wwNightReset(room, g);
    wwAiSync(room, g, ctx);
    return g;
  },
  view(room, g, vid) {
    const alive = g.alive;
    const youAlive = alive.includes(vid);
    const myRole = g.roles[vid] || null;
    const v = {
      round: g.round, phase: g.phase, alive: alive.slice(), order: g.order.slice(), total: IDS(room).length,
      youAlive, myRole, log: g.log.slice(-6), voteResult: g.voteResult, lastNight: g.lastNight,
      winner: g.winner, losers: g.losers || [], ai: g.ai || ''
    };
    if (g.phase === 'final') {
      v.roles = g.roles;
      v.roleNames = WW_ROLE_NAME;
      return v;
    }
    if (g.phase === 'night' && g.night) {
      const n = g.night;
      if (myRole === 'wolf') {
        v.wolf = {
          mates: IDS(room).filter((id) => g.roles[id] === 'wolf'),
          lead: n.wolfLead, leadAlive: alive.includes(n.wolfLead), yourPick: n.wolfPick,
          targets: alive.filter((id) => g.roles[id] !== 'wolf')
        };
      } else if (myRole === 'seer' && youAlive) {
        v.seer = { pick: n.seerPick, result: n.seerResult, checks: g.seerLog.map((x) => ({ round: x.round, target: x.target, isWolf: x.isWolf })), targets: alive.filter((id) => id !== vid) };
      } else if (myRole === 'witch' && youAlive) {
        v.witch = { heal: g.witch.heal, poison: g.witch.poison, victim: n.wolfPick, done: n.witchDone, used: n.witchUsed, target: n.witchTarget, targets: alive.filter((id) => id !== vid) };
      }
    }
    if (g.phase === 'vote') {
      v.vote = {
        myVote: g.votes[vid] === undefined ? null : g.votes[vid],
        votedIds: g.alive.filter((id) => g.votes[id] !== undefined),
        totalVoters: g.alive.length,
        targets: g.alive.filter((id) => id !== vid)
      };
    }
    if (g.hunterShot) {
      v.hunter = { by: g.hunterShot.by, source: g.hunterShot.source, done: g.hunterShot.done, target: g.hunterShot.target || null, youAreHunter: g.hunterShot.by === vid };
    }
    return v;
  },
  action(room, g, p, msg, ctx) {
    const a = msg.a;
    const n = g.night;
    if (a === 'wolfKill') {
      if (g.phase !== 'night' || !n) return '现在不是夜晚';
      if (g.roles[p.id] !== 'wolf' || !g.alive.includes(p.id)) return '只有存活的狼人能刀人';
      if (p.id !== n.wolfLead) return '由主刀狼选择目标（队友正在操作）';
      if (n.witchDone) return '女巫已经行动，不能再改目标';
      const t = String(msg.target || '');
      if (!g.alive.includes(t) || g.roles[t] === 'wolf') return '只能刀存活的好人';
      n.wolfPick = t;
      if (wwNightReady(room, g)) wwResolveNight(room, g, ctx);
      return true;
    }
    if (a === 'seerCheck') {
      if (g.phase !== 'night' || !n) return '现在不是夜晚';
      if (g.roles[p.id] !== 'seer' || !g.alive.includes(p.id)) return '只有存活的预言家能查验';
      if (n.seerPick !== null) return '今晚已经查验过了';
      const t = String(msg.target || '');
      if (!g.alive.includes(t) || t === p.id) return '选一位其他存活玩家查验';
      const isWolf = g.roles[t] === 'wolf';
      n.seerPick = t;
      n.seerResult = { target: t, isWolf };
      g.seerLog.push({ round: g.round, target: t, isWolf });
      if (wwNightReady(room, g)) wwResolveNight(room, g, ctx);
      return true;
    }
    if (a === 'witchAct') {
      if (g.phase !== 'night' || !n) return '现在不是夜晚';
      if (g.roles[p.id] !== 'witch' || !g.alive.includes(p.id)) return '只有存活的女巫能用药';
      if (n.witchDone) return '今晚已经行动过了';
      const use = String(msg.use || '');
      if (n.wolfPick === null) return '等狼人先行动，稍等一下';
      if (use === 'none') {
        n.witchUsed = null; n.witchTarget = null; n.witchDone = true;
      } else if (use === 'heal') {
        if (!g.witch.heal) return '解药已经用完了';
        n.witchUsed = 'heal'; n.witchTarget = n.wolfPick; n.witchDone = true; g.witch.heal = false;
      } else if (use === 'poison') {
        if (!g.witch.poison) return '毒药已经用完了';
        const t = String(msg.target || '');
        if (!g.alive.includes(t) || t === p.id) return '毒药要选一位其他存活玩家';
        n.witchUsed = 'poison'; n.witchTarget = t; n.witchDone = true; g.witch.poison = false;
      } else return '无效的用药操作';
      if (wwNightReady(room, g)) wwResolveNight(room, g, ctx);
      return true;
    }
    if (a === 'forceNight') {
      if (!isHost(room, p)) return '只有房主能跳过夜晚';
      if (g.phase !== 'night' || !n) return false;
      n.witchDone = true;
      wwResolveNight(room, g, ctx);
      return true;
    }
    if (a === 'hunterShoot') {
      if (g.phase !== 'hunter' || !g.hunterShot || g.hunterShot.done) return '现在不是猎人开枪时间';
      if (p.id !== g.hunterShot.by) return '只有倒牌的猎人能开枪';
      const t = String(msg.target || '');
      if (!g.alive.includes(t)) return '只能带走一位存活的玩家';
      wwHunterDone(room, g, ctx, t);
      return true;
    }
    if (a === 'hunterPass') {
      if (g.phase !== 'hunter' || !g.hunterShot || g.hunterShot.done) return '现在不是猎人开枪时间';
      if (p.id !== g.hunterShot.by && !isHost(room, p)) return '只有猎人本人或房主能放弃开枪';
      wwHunterDone(room, g, ctx, null);
      return true;
    }
    if (a === 'toDiscuss') {
      if (g.phase !== 'dawn') return false;
      g.phase = 'discuss';
      wwAiSync(room, g, ctx);
      return true;
    }
    if (a === 'toVote') {
      if (g.phase !== 'discuss') return '现在不是讨论阶段';
      g.votes = {}; g.voteResult = null; g.phase = 'vote';
      wwAiSync(room, g, ctx);
      return true;
    }
    if (a === 'vote') {
      if (g.phase !== 'vote') return '现在不是投票时间';
      if (!g.alive.includes(p.id)) return '你已经出局了，不能投票';
      if (g.votes[p.id] !== undefined) return '你已经投过票了，不能改票';
      const t = String(msg.target == null ? '' : msg.target);
      if (t !== '') {
        if (t === p.id) return '不能投自己（可以直接弃票）';
        if (!g.alive.includes(t)) return '只能投还在场的玩家';
      }
      g.votes[p.id] = t;
      if (g.alive.every((id) => g.votes[id] !== undefined)) wwTallyVotes(room, g, ctx);
      return true;
    }
    if (a === 'forceVote') {
      if (!isHost(room, p)) return '只有房主能提前计票';
      if (g.phase !== 'vote') return false;
      if (!g.alive.some((id) => g.votes[id] !== undefined)) return '还没有人投票';
      wwTallyVotes(room, g, ctx);
      return true;
    }
    if (a === 'continue') {
      if (g.phase !== 'reveal') return false;
      wwNightReset(room, g);
      wwAiSync(room, g, ctx);
      return true;
    }
    if (a === 'again') {
      if (!isHost(room, p)) return '只有房主能再来一局';
      if (g.phase !== 'final') return false;
      Object.assign(g, wwNew(room));
      wwNightReset(room, g);
      wwAiSync(room, g, ctx);
      return true;
    }
    return '未知操作';
  }
};

export const SRV_HELPERS = { nextId, rotatedFrom, rotatedAfter, shuffle, rndInt };
