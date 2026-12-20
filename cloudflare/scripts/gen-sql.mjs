// scripts/gen-sql.mjs
// 把 data/ltxlib-items.json 转成 D1(SQLite) 的建表与导入 SQL。
// 设计要点：
//  1. items.seq 保留原始数组顺序，查询排序一律按 seq，保证与 Go 版一致。
//  2. items.hay 为小写拼接串(code/title/title_zh/maker/actors)，用于 LIKE 子串搜索。
//  3. item_actors / item_genres 为关联表，用于按女优/分类过滤。
//  4. proxy_urls 保存数据集中出现过的全部 http(s) 链接，用于 /api/img 白名单校验。
//  5. meta 表保存计数快照与 updatedAt，避免每次请求全表聚合。
// 用法：node scripts/gen-sql.mjs  → 生成 .tmp/schema.sql 与 .tmp/data.sql
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, '..', 'data', 'ltxlib-items.json');
const OUT = join(ROOT, '.tmp');
mkdirSync(OUT, { recursive: true });

const raw = JSON.parse(readFileSync(DATA, 'utf8'));
const items = raw.items || [];

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

const schema = `-- 自动生成，请勿手改。重新生成：node scripts/gen-sql.mjs
DROP TABLE IF EXISTS items;
DROP TABLE IF EXISTS item_actors;
DROP TABLE IF EXISTS item_genres;
DROP TABLE IF EXISTS proxy_urls;
DROP TABLE IF EXISTS meta;

CREATE TABLE items (
  seq      INTEGER PRIMARY KEY,
  code     TEXT NOT NULL,
  code_up  TEXT NOT NULL,
  hay      TEXT NOT NULL,
  maker    TEXT NOT NULL DEFAULT '',
  json     TEXT NOT NULL
);
CREATE INDEX idx_items_code    ON items(code);
CREATE INDEX idx_items_code_up ON items(code_up);
CREATE INDEX idx_items_maker   ON items(maker);

CREATE TABLE item_actors (
  item_seq INTEGER NOT NULL,
  actor    TEXT NOT NULL
);
CREATE INDEX idx_ia_actor ON item_actors(actor, item_seq);
CREATE INDEX idx_ia_item  ON item_actors(item_seq);

CREATE TABLE item_genres (
  item_seq INTEGER NOT NULL,
  genre    TEXT NOT NULL
);
CREATE INDEX idx_ig_genre ON item_genres(genre, item_seq);
CREATE INDEX idx_ig_item  ON item_genres(item_seq);

CREATE TABLE proxy_urls (url TEXT PRIMARY KEY);

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const BATCH = 200; // 每个 INSERT 语句的行数，避免单语句过大

// items 行含完整 JSON，单条很长；D1 对单条 SQL 长度有限制(SQLITE_TOOBIG)，需单独用小批次
const ITEM_BATCH = 20;
const itemRows = [];
const actorRows = [];
const genreRows = [];
const urls = new Set();

const rememberURL = (u) => {
  if (typeof u !== 'string') return;
  const t = u.trim();
  if (!t || t.startsWith('magnet:')) return;
  if (t.startsWith('http://') || t.startsWith('https://')) urls.add(t);
};

items.forEach((it, i) => {
  const seq = i + 1;
  const actors = Array.isArray(it.actors) ? it.actors : [];
  const genres = Array.isArray(it.genres) ? it.genres : [];
  const maker = typeof it.maker === 'string' ? it.maker : '';

  // 与 Go 版 buildHay 完全一致：code title title_zh maker + 每个 actor，以空格连接后转小写
  const hay = [it.code || '', it.title || '', it.title_zh || '', maker, ...actors]
    .join(' ')
    .toLowerCase();

  // 与 Go 版 byCode 一致：以 大写+去空格 的番号 作为唯一键
  const codeUp = String(it.code || '').trim().toUpperCase();

  itemRows.push(
    `(${seq},${q(it.code || '')},${q(codeUp)},${q(hay)},${q(maker)},${q(JSON.stringify(it))})`
  );

  for (const a of actors) actorRows.push(`(${seq},${q(a)})`);
  for (const g of genres) genreRows.push(`(${seq},${q(g)})`);

  rememberURL(it.cover);
  rememberURL(it.shot);
  rememberURL(it.subtitle);
  rememberURL(it.link);
  if (Array.isArray(it.resources)) for (const r of it.resources) rememberURL(r && r.link);
});

function emitInserts(table, cols, rows, batch = BATCH) {
  const out = [];
  for (let i = 0; i < rows.length; i += batch) {
    const chunk = rows.slice(i, i + batch);
    out.push(`INSERT INTO ${table} (${cols}) VALUES\n${chunk.join(',\n')};\n`);
  }
  return out.join('\n');
}

// 计数快照：与 Go 版 Meta() 语义一致（setToSlice 顺序不保证，这里统一按名称排序以保证稳定）
const actorCounts = new Map();
const genreCounts = new Map();
const makerCounts = new Map();
for (const it of items) {
  for (const a of it.actors || []) actorCounts.set(a, (actorCounts.get(a) || 0) + 1);
  for (const g of it.genres || []) genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
  if (it.maker) makerCounts.set(it.maker, (makerCounts.get(it.maker) || 0) + 1);
}
const sortNames = (m) => [...m.keys()].sort();

const actors = sortNames(actorCounts);
const genres = sortNames(genreCounts);
const makers = sortNames(makerCounts);

const metaRows = [
  `('total', ${q(String(items.length))})`,
  `('updatedAt', ${q(String(Date.now()))})`,
  `('actors', ${q(JSON.stringify(actors))})`,
  `('genres', ${q(JSON.stringify(genres))})`,
  `('makers', ${q(JSON.stringify(makers))})`,
  `('actorCounts', ${q(JSON.stringify(Object.fromEntries(actorCounts)))})`,
  `('genreCounts', ${q(JSON.stringify(Object.fromEntries(genreCounts)))})`,
  `('makerCounts', ${q(JSON.stringify(Object.fromEntries(makerCounts)))})`,
];

const urlRows = [...urls].map((u) => `(${q(u)})`);

const data = `-- 自动生成，请勿手改。重新生成：node scripts/gen-sql.mjs
-- 注意：远程 D1 不允许 BEGIN/COMMIT 事务语句（仅本地 miniflare 支持），
-- 因此这里不使用显式事务；导入失败时重跑 gen-sql + execute 即可全量重建。

${emitInserts('items', 'seq, code, code_up, hay, maker, json', itemRows, ITEM_BATCH)}
${emitInserts('item_actors', 'item_seq, actor', actorRows)}
${emitInserts('item_genres', 'item_seq, genre', genreRows)}
${emitInserts('proxy_urls', 'url', urlRows)}
${emitInserts('meta', 'key, value', metaRows)}
`;

writeFileSync(join(OUT, 'schema.sql'), schema);
writeFileSync(join(OUT, 'data.sql'), data);

console.log('条目       :', items.length);
console.log('女优关联   :', actorRows.length, '(', actors.length, '位女优 )');
console.log('分类关联   :', genreRows.length, '(', genres.length, '个分类 )');
console.log('厂商       :', makers.length);
console.log('代理白名单 :', urls.size, '条 URL');
console.log('输出       : .tmp/schema.sql, .tmp/data.sql');
