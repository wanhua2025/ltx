# ltxlib-replica —— Cloudflare Workers 版

原项目是 Go/Gin 后端 + Vue3 前端。Workers 不支持 Go，因此后端用 JS 等价重写，
数据从 14MB JSON 迁到 D1 数据库。**响应结构与原 Go 版逐字段一致**（56 项对比全部通过）。

## 目录结构

```
cloudflare/
├── wrangler.toml          Workers 配置（静态资源 + D1 绑定）
├── src/
│   ├── index.js           全部 API 路由与业务逻辑
│   └── genre-labels.js    分类标签表（由 Go 源码自动转换）
├── scripts/
│   ├── gen-sql.mjs        JSON → D1 导入 SQL
│   ├── compare.mjs        与原 Go 版逐字段对比（回归测试）
│   └── browser-check.mjs  真实浏览器渲染验证
└── .tmp/                  生成的 SQL 与截图（可删）
```

## 本地运行

```bash
cd cloudflare
npm install

# 首次：建表并导入数据（约 1 分钟）
npm run db:init

# 启动
npm run dev        # http://127.0.0.1:8787
```

## 部署到 Cloudflare

需要先登录账号（当前环境未登录，无法代为部署）：

```bash
# 1. 登录（会打开浏览器授权）
npx wrangler login

# 2. 创建线上 D1 数据库，复制返回的 database_id
npx wrangler d1 create ltxlib

# 3. 把 database_id 填进 wrangler.toml 的 [[d1_databases]] 段

# 4. 导入数据到线上库
npm run db:init:remote

# 5. 部署
npm run deploy
```

## 数据更新

原项目用 `scripts/sync-data.mjs` 抓取并写 `data/ltxlib-items.json`，
后端靠 `store.Watch()` 每 5 秒热加载。Workers 没有文件系统，改为：

```bash
node scripts/sync-data.mjs      # 抓取新数据到 data/ltxlib-items.json
cd cloudflare
npm run db:init:remote          # 重新灌入线上 D1
```

## 与 Go 版的差异说明

| 项 | 说明 |
|---|---|
| `updated_at` | Go 版为进程加载时间，Worker 版为导入 D1 的时间 |
| `actors`/`genres` 数组顺序 | Go 用 map 遍历，顺序不确定；前端显式按 count 排序，不依赖顺序 |
| 图片代理 | Go 版对 cf.javfree.me 用 PowerShell 绕过 TLS 指纹检测；Worker 从 Cloudflare 边缘出站，无需绕过 |
| 缓存 | Go 版进程内 LRU（2 小时 TTL）；Worker 用边缘 Cache API |

## 已知限制

`cf.javfree.me`（截图图床）在本地网络环境不可达，本地调试时详情页截图区会显示"加载失败"。
部署到 Cloudflare 后从边缘网络出站，通常可正常访问。若线上仍失败，
可在 `src/index.js` 的 `ALLOW_PREFIXES` 与代理逻辑中改用其他图床源。
