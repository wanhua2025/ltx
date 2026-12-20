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

### 已完成的部署（临时账号）

当前已部署到 Cloudflare **临时预览账号**，线上地址：

```
https://ltxlib-replica.plume-crepe.workers.dev
```

- D1 数据库 `ltxlib`：`358d9501-df62-479c-9bd8-311077e199dc`（WNAM，24.6MB）
- 已导入 9596 条数据，与本地完全一致
- Worker 版本 ID：`baaa45c5-73bf-413f-9486-b240698ec9e9`

⚠️ **临时账号 60 分钟后失效**，需要长期使用请认领账号：
打开部署时输出的 Claim URL（`https://dash.cloudflare.com/claim-preview?claimToken=...`）。

### 部署到你自己的账号

```bash
npx wrangler login              # 浏览器授权
npx wrangler d1 create ltxlib   # 创建数据库
# 把返回的 database_id 填进 wrangler.toml 的 [[d1_databases]] 段
npm run db:init:remote          # 导入数据到线上
npm run deploy
```

### 注意事项

**远程 D1 不允许 `BEGIN TRANSACTION` / `COMMIT` 语句**（本地 miniflare 支持）。
`gen-sql.mjs` 已移除事务包装；若自行改写 SQL 请勿加入事务语句，否则报：
`To execute a transaction, please use the state.storage.transaction()...`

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
