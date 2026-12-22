# 🍻 兄弟局 · 酒桌游戏联机版

每人一部手机，打开同一个网址，输入 4 位房间号就能一起玩。2–8 人，共 24 款酒桌游戏。

- 纯网页（PWA），手机浏览器打开即玩，也可「添加到主屏幕」像 App 一样全屏运行
- 安卓可用 `/app.apk` 直接下载安装包
- 服务端单进程 Node.js（零数据库，房间只存在内存里），只依赖 `ws`
- 优先 WebSocket（`/ws`），网络不支持时自动降级为 HTTP 长轮询（`/api/poll`、`/api/send`）
- 🤖 内置 AI 主持人（规则驱动，不依赖外部大模型或 API Key）：海龟汤 = AI 汤主、礼品拍卖会 = AI 拍卖师、谁是卧底 = AI 主持、狼人杀 = AI 法官。这 4 款需要主持人的游戏由服务端定时器 + 关键词判定自动推进，大厅卡片带 `🤖 AI xxx` 徽标，房主和所有人一起参与；其余 20 款系统自动裁判。
- ⏭ 直接开下一局：24 款游戏页底部通用按钮，任意玩家点确认后立刻重新开局（服务端 `act.nextGame` 重新 init），罚酒榜分数保留；炸弹传递 / 闹钟炸弹自动点火并沿用难度模式，大话骰自动开始摇骰。
- 🎲 骰盅摇骰：大话骰、骰子 789 的摇骰子改成「喝酒摇骰子」同款形式（`public/games-ui.mjs` 的 `cupStage` / `SHAKE_BTN` + `public/mp.css` 的 `.cup-*` / `.shake-btn`）：蓝色骰盅 SVG + 红色圆形「摇」按钮，点击后骰盅摇动、约 1 秒后揭盅亮出骰子（大话骰 5 粒私密看，骰子 789 两粒公开判定）。

## 本地运行

需要 Node.js 18+。

```bash
npm ci --omit=dev
node server.mjs          # 默认 http://localhost:8080
```

局域网一起玩：同一 Wi-Fi 下，让朋友打开 `http://<本机局域网 IP>:8080`。

## 部署到 Render（免费）

> 🌐 线上地址：<https://xiongdiju-mp.onrender.com>（Render 免费套餐 / Singapore / `PUBLIC_URL` 已配置）。
> 免费实例闲置约 15 分钟会休眠，首次访问需等 30–60 秒唤醒。

本仓库自带 `render.yaml` 蓝图：

1. 在 Render 新建 Blueprint 并选择本仓库；
2. 部署完成后，把 Render 分配的 `https://xxxx.onrender.com` 填到环境变量 `PUBLIC_URL`；
3. 健康检查：`GET /healthz`。

免费实例闲置约 15 分钟后会休眠，第一次打开需要等几十秒唤醒；对局进行中会保持活跃。

也可用 Docker 部署（见 `Dockerfile`）。

## 目录

```
server.mjs          HTTP 静态托管 + /ws WebSocket + /api/poll、/api/send 长轮询
games.mjs           24 款游戏的服务端权威逻辑与私密视图
shared.mjs          游戏元数据、题库、规则文案（前后端共用）
public/             前端（原生 ES Module，无构建步骤）
  index.html  mp.css  client.mjs  games-ui.mjs  util.mjs
  manifest.webmanifest  sw.js  icon-*.png  app.apk
Dockerfile  render.yaml
```

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8080` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `PUBLIC_URL` | 空 | 公网地址，用于生成邀请链接 |
| `GRACE_MS` | `90000` | 掉线后保留座位时长（毫秒） |

适量饮酒，开心第一。
