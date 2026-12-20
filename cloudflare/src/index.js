// ltxlib-replica —— Cloudflare Worker 版后端
// 由原 Go/Gin 后端 (backend/internal) 等价移植，响应结构与语义保持一致。
//
// 路由：
//   GET  /health | /healthz        健康检查
//   GET  /api/items                列表(分页/搜索/女优/厂商/分类过滤)
//   GET  /api/items/:code          单条详情
//   POST /api/items/query          列表查询(支持 wantCodes 批量取回)
//   GET  /api/meta                 女优/分类/厂商 计数元数据
//   GET  /api/export               全量导出
//   GET  /api/img?u=...            图片/字幕代理(白名单校验)
//   其余路径交给静态资源(SPA 回退)

import { labelGenre } from './genre-labels.js';

// ---------- 工具函数 ----------

const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });

const jsonError = (msg, status) => json({ error: msg }, status);

/** Go 版 clampLimit：<=0 或 >500 时回落到 60 */
function clampLimit(limit) {
  if (!Number.isFinite(limit) || limit <= 0 || limit > 500) return 60;
  return Math.trunc(limit);
}

/** 安全解析整数查询参数，非法值返回 0（与 Go form 绑定失败不同，这里更宽容） */
function parseIntParam(v) {
  if (v === null || v === undefined || v === '') return 0;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
}

function parseBoolParam(v) {
  if (v === null || v === undefined) return false;
  return v === 'true' || v === '1';
}

/** 转义 SQL LIKE 通配符，配合 ESCAPE '\' 使用 */
function escapeLike(s) {
  return s.replace(/[\\%_]/g, (m) => '\\' + m);
}

// ---------- 数据转换（对齐 Go 版 transformItem） ----------

const PROXYABLE_PREFIXES = ['http://', 'https://'];

/**
 * 把原始链接改写为代理地址。
 * 规则与 Go 版 ProxyURL 一致：
 *  - 空串原样返回
 *  - 已是 /api/ 开头原样返回
 *  - 非 http(s)（如 magnet: / ed2k:）原样返回，不代理
 *
 * 注意：Go 版用 url.QueryEscape，会转义 ( ) ! * ' 等字符；
 * JS 的 encodeURIComponent 不转义它们，会导致上游 URL 解析错乱，
 * 因此这里补齐转义。
 */
export function proxyURL(u) {
  if (!u) return '';
  if (u.startsWith('/api/')) return u;
  if (!PROXYABLE_PREFIXES.some((p) => u.startsWith(p))) return u;
  return '/api/img?u=' + encodeURIComponent(u).replace(
    /[!'()*]/g,
    (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

/**
 * Go 版 model.Item 的字段语义：
 *  - 数值字段声明为 float64/int，JSON 的 null 会被解码为 0，序列化时输出 0 而非 null。
 *  - 字符串字段无 omitempty，JSON 中缺失时会被补成 ""。
 * 为保持与 Go 版响应逐字节一致，这里统一补全。
 * 注意：resources 与 genre_labels 带 omitempty，缺失时不应补。
 */
const NUMERIC_FIELDS = [
  'score', 'votes', 'added_at', 'rawScore', 'comments',
  'people', 'likers', 'lists', 'size',
];
const STRING_FIELDS = [
  'code', 'title', 'title_zh', 'date', 'maker', 'cover', 'url',
  'shot', 'director', 'subtitle', 'link', 'linkType',
];
const BOOL_FIELDS = ['pending', 'missing', 'waiting', 'linkPending'];
const ARRAY_FIELDS = ['actors', 'genres'];

/**
 * Go 版 model.Res 只有 link / type / size / added_at 四个字段，
 * 数据里多出来的 pending 等字段在序列化时会被丢弃，这里对齐。
 */
function normalizeRes(r) {
  if (!r || typeof r !== 'object') return r;
  const out = {
    link: r.link === null || r.link === undefined ? '' : r.link,
    type: r.type === null || r.type === undefined ? '' : r.type,
    size: r.size === null || r.size === undefined ? 0 : r.size,
    added_at: r.added_at === null || r.added_at === undefined ? 0 : r.added_at,
  };
  return out;
}

function normalizeItem(it) {
  const out = { ...it };
  for (const f of NUMERIC_FIELDS) {
    if (out[f] === null || out[f] === undefined) out[f] = 0;
  }
  for (const f of STRING_FIELDS) {
    if (out[f] === null || out[f] === undefined) out[f] = '';
  }
  for (const f of BOOL_FIELDS) {
    if (out[f] === null || out[f] === undefined) out[f] = false;
  }
  for (const f of ARRAY_FIELDS) {
    if (out[f] === null || out[f] === undefined) out[f] = [];
  }
  // resources 带 omitempty：为空数组或缺失时不输出
  if (Array.isArray(out.resources)) {
    if (out.resources.length === 0) delete out.resources;
    else out.resources = out.resources.map(normalizeRes);
  } else {
    delete out.resources;
  }
  return out;
}

/** 给单条数据补 genre_labels，并改写需要代理的链接 */
export function transformItem(it) {
  const out = normalizeItem(it);
  out.cover = proxyURL(out.cover);
  out.shot = proxyURL(out.shot);
  out.subtitle = proxyURL(out.subtitle);
  if (out.link && !String(out.link).startsWith('magnet:')) {
    out.link = proxyURL(out.link);
  }
  if (Array.isArray(out.resources)) {
    out.resources = out.resources.map((r) => {
      if (!r || !r.link) return r;
      if (String(r.link).startsWith('magnet:')) return r;
      return { ...r, link: proxyURL(r.link) };
    });
  }  if (Array.isArray(out.genres) && out.genres.length > 0 && !out.genre_labels) {
    const labels = {};
    for (const g of out.genres) labels[g] = labelGenre(g);
    out.genre_labels = labels;
  }
  return out;
}

function transformItems(items) {
  return items.map(transformItem);
}

// ---------- D1 查询 ----------

const META_KEYS = [
  'total',
  'updatedAt',
  'actors',
  'genres',
  'makers',
  'actorCounts',
  'genreCounts',
  'makerCounts',
];

/** 读取 meta 快照并缓存到 isolate 内存（同一 isolate 内复用） */
let metaCache = null;
let metaCacheAt = 0;
const META_TTL_MS = 60 * 1000;

async function getMeta(env) {
  const now = Date.now();
  if (metaCache && now - metaCacheAt < META_TTL_MS) return metaCache;

  const { results } = await env.DB.prepare('SELECT key, value FROM meta').all();
  const map = {};
  for (const row of results || []) map[row.key] = row.value;

  const meta = {
    total: parseInt(map.total || '0', 10) || 0,
    updatedAt: parseInt(map.updatedAt || '0', 10) || 0,
    actors: safeParse(map.actors, []),
    genres: safeParse(map.genres, []),
    makers: safeParse(map.makers, []),
    actorCounts: safeParse(map.actorCounts, {}),
    genreCounts: safeParse(map.genreCounts, {}),
    makerCounts: safeParse(map.makerCounts, {}),
  };
  metaCache = meta;
  metaCacheAt = now;
  return meta;
}

function safeParse(s, fallback) {
  if (typeof s !== 'string' || s === '') return fallback;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}

/**
 * 构造过滤条件。
 * 与 Go 版 candidates() 语义一致：actor/maker/genre 三者取交集；
 * 任一过滤值在数据中不存在时结果为空。
 * 返回 { where, params, empty }
 */
function buildFilter(q, actor, maker, genre) {
  const clauses = [];
  const params = [];

  if (actor) {
    clauses.push(
      'EXISTS (SELECT 1 FROM item_actors ia WHERE ia.item_seq = items.seq AND ia.actor = ?)'
    );
    params.push(actor);
  }
  if (maker) {
    clauses.push('items.maker = ?');
    params.push(maker);
  }
  if (genre) {
    clauses.push(
      'EXISTS (SELECT 1 FROM item_genres ig WHERE ig.item_seq = items.seq AND ig.genre = ?)'
    );
    params.push(genre);
  }
  if (q) {
    clauses.push("items.hay LIKE ? ESCAPE '\\'");
    params.push('%' + escapeLike(q) + '%');
  }

  return {
    where: clauses.length ? 'WHERE ' + clauses.join(' AND ') : '',
    params,
  };
}

/**
 * 执行列表查询。返回 { items, total }。
 * 排序恒为 items.seq ASC，即原 JSON 数组顺序，与 Go 版一致。
 */
async function queryItems(env, { offset, limit, q, actor, maker, genre }) {
  if (offset < 0) offset = 0;
  if (!Number.isFinite(limit) || limit <= 0) limit = 60;

  const filter = buildFilter(q, actor, maker, genre);

  // 无任何过滤时走全表分页（等价于 Go 版 candidates==nil && q==""）
  if (!filter.where) {
    const totalRow = await env.DB.prepare('SELECT COUNT(*) AS c FROM items').first();
    const total = totalRow ? totalRow.c : 0;
    if (offset >= total) return { items: [], total };
    const { results } = await env.DB.prepare(
      'SELECT json FROM items ORDER BY seq ASC LIMIT ? OFFSET ?'
    )
      .bind(limit, offset)
      .all();
    return {
      items: (results || []).map((r) => safeParse(r.json, null)).filter(Boolean),
      total,
    };
  }

  // 过滤值不存在时直接返回空（与 Go 版 !ok 分支一致）
  if (actor) {
    const hit = await env.DB.prepare('SELECT 1 AS x FROM item_actors WHERE actor = ? LIMIT 1')
      .bind(actor)
      .first();
    if (!hit) return { items: [], total: 0 };
  }
  if (maker) {
    const hit = await env.DB.prepare('SELECT 1 AS x FROM items WHERE maker = ? LIMIT 1')
      .bind(maker)
      .first();
    if (!hit) return { items: [], total: 0 };
  }
  if (genre) {
    const hit = await env.DB.prepare('SELECT 1 AS x FROM item_genres WHERE genre = ? LIMIT 1')
      .bind(genre)
      .first();
    if (!hit) return { items: [], total: 0 };
  }

  const countSql = `SELECT COUNT(*) AS c FROM items ${filter.where}`;
  const totalRow = await env.DB.prepare(countSql)
    .bind(...filter.params)
    .first();
  const total = totalRow ? totalRow.c : 0;

  if (offset >= total) return { items: [], total };

  const listSql = `SELECT json FROM items ${filter.where} ORDER BY seq ASC LIMIT ? OFFSET ?`;
  const { results } = await env.DB.prepare(listSql)
    .bind(...filter.params, limit, offset)
    .all();

  return {
    items: (results || []).map((r) => safeParse(r.json, null)).filter(Boolean),
    total,
  };
}

/** 按番号取单条（大小写不敏感，与 Go 版 ToUpper+TrimSpace 一致） */
async function getItemByCode(env, code) {
  const codeUp = String(code || '').trim().toUpperCase();
  if (!codeUp) return null;
  const row = await env.DB.prepare('SELECT json FROM items WHERE code_up = ? LIMIT 1')
    .bind(codeUp)
    .first();
  if (!row) return null;
  return safeParse(row.json, null);
}

// ---------- 响应组装（对齐 Go 版 APIResponse 字段） ----------

function buildCounts(names, counts) {
  return (names || []).map((n) => [n, (counts && counts[n]) || 0]);
}

function buildTotals(names, counts) {
  return (names || []).map((n) => (counts && counts[n]) || 0);
}

function apiResponse(meta, { total, items, offset, limit, metadataIncluded, withMeta }) {
  const resp = {
    total,
    catalogTotal: meta.total,
    baseTotal: meta.total,
    hasPending: false,
    detailsPending: 0,
    statusCounts: { all: total, ok: total, pending: 0 },
    actorCounts: null,
    genreCounts: null,
    makerCounts: null,
    typeCounts: null,
    subCount: 0,
    actors: null,
    actorTotals: null,
    genreTotals: null,
    updated_at: meta.updatedAt,
    nyaa: null,
    avatars: null,
    genres: null,
    items,
    offset,
    limit,
    metadataIncluded,
    snapshot: null,
  };
  if (withMeta) {
    resp.actorTotals = buildTotals(meta.actors, meta.actorCounts);
    resp.genreTotals = buildTotals(meta.genres, meta.genreCounts);
    resp.actors = meta.actors;
    resp.genres = meta.genres;
    resp.actorCounts = buildCounts(meta.actors, meta.actorCounts);
    resp.genreCounts = buildCounts(meta.genres, meta.genreCounts);
    resp.makerCounts = buildCounts(meta.makers, meta.makerCounts);
  }
  return resp;
}

// ---------- 路由处理 ----------

async function handleItems(request, env, url) {
  const sp = url.searchParams;
  const offset = parseIntParam(sp.get('offset'));
  const limit = clampLimit(parseIntParam(sp.get('limit')));
  const q = (sp.get('q') || '').trim().toLowerCase();
  const actor = sp.get('actor') || '';
  const maker = sp.get('maker') || '';
  const genre = sp.get('genre') || '';
  const metadata = parseBoolParam(sp.get('metadata'));

  const meta = await getMeta(env);
  const { items, total } = await queryItems(env, { offset, limit, q, actor, maker, genre });

  return json(
    apiResponse(meta, {
      total,
      items: transformItems(items),
      offset,
      limit,
      metadataIncluded: metadata,
      withMeta: metadata,
    })
  );
}

async function handleItemDetail(env, code) {
  const it = await getItemByCode(env, code);
  if (!it) return jsonError('not found', 404);
  return json(transformItem(it));
}

async function handleItemsQuery(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError('invalid json body', 400);
  }
  if (!body || typeof body !== 'object') body = {};

  const limit = clampLimit(parseIntParam(body.limit));
  const offset = parseIntParam(body.offset);
  const meta = await getMeta(env);

  // wantCodes：按给定顺序批量取回
  if (Array.isArray(body.wantCodes) && body.wantCodes.length > 0) {
    const items = [];
    for (const code of body.wantCodes) {
      const it = await getItemByCode(env, code);
      if (it) items.push(it);
    }
    return json({
      total: items.length,
      catalogTotal: 0,
      baseTotal: 0,
      hasPending: false,
      detailsPending: 0,
      statusCounts: { all: 0, ok: 0, pending: 0 },
      actorCounts: null,
      genreCounts: null,
      makerCounts: null,
      typeCounts: null,
      subCount: 0,
      actors: null,
      actorTotals: null,
      genreTotals: null,
      updated_at: 0,
      nyaa: null,
      avatars: null,
      genres: null,
      items: transformItems(items),
      offset: 0,
      limit,
      metadataIncluded: false,
      snapshot: null,
    });
  }

  const q = String(body.q || '').trim().toLowerCase();
  const actor = body.actor || '';
  const maker = body.maker || '';
  const genre = body.genre || '';
  const { items, total } = await queryItems(env, { offset, limit, q, actor, maker, genre });

  return json({
    total,
    catalogTotal: 0,
    baseTotal: 0,
    hasPending: false,
    detailsPending: 0,
    statusCounts: { all: 0, ok: 0, pending: 0 },
    actorCounts: null,
    genreCounts: null,
    makerCounts: null,
    typeCounts: null,
    subCount: 0,
    actors: null,
    actorTotals: null,
    genreTotals: null,
    updated_at: 0,
    nyaa: null,
    avatars: null,
    genres: null,
    items: transformItems(items),
    offset,
    limit,
    metadataIncluded: false,
    snapshot: null,
  });
}

async function handleMeta(env) {
  const meta = await getMeta(env);
  return json({
    actors: meta.actors,
    genres: meta.genres,
    makers: meta.makers,
    actorCounts: meta.actorCounts,
    genreCounts: meta.genreCounts,
    makerCounts: meta.makerCounts,
    total: meta.total,
    updatedAt: meta.updatedAt,
    statusCounts: { all: meta.total, ok: meta.total, pending: 0 },
  });
}

/** 全量导出：分批拉取后流式拼接，避免单次响应过大 */
async function handleExport(env) {
  const meta = await getMeta(env);
  const BATCH = 500;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        controller.enqueue(encoder.encode('{"fetched_at":"","total":' + meta.total + ',"items":['));
        let lastSeq = 0;
        let first = true;
        for (;;) {
          const { results } = await env.DB.prepare(
            'SELECT seq, json FROM items WHERE seq > ? ORDER BY seq ASC LIMIT ?'
          )
            .bind(lastSeq, BATCH)
            .all();
          const rows = results || [];
          if (rows.length === 0) break;
          let chunk = '';
          for (const r of rows) {
            // 导出同样经 Go 结构体序列化，需补全字段
            chunk += (first ? '' : ',') + JSON.stringify(normalizeItem(safeParse(r.json, {})));
            first = false;
            lastSeq = r.seq;
          }
          controller.enqueue(encoder.encode(chunk));
          if (rows.length < BATCH) break;
        }
        controller.enqueue(encoder.encode(']}'));
        controller.close();
      } catch (e) {
        controller.error(e);
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename=ltxlib-items.json',
    },
  });
}

// ---------- 图片/字幕代理 ----------

const ALLOW_PREFIXES = [
  'https://c0.jdbstatic.com/',
  'https://c1.jdbstatic.com/',
  'https://c2.jdbstatic.com/',
  'https://cf.javfree.me/',
  'https://www.subtitlecat.com/',
];

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** 上游抓取超时（毫秒）。原 Go 版为 30s，Worker 单次请求不宜过长，取 25s。 */
const UPSTREAM_TIMEOUT_MS = 25000;

async function proxyAllowed(env, u) {
  for (const p of ALLOW_PREFIXES) if (u.startsWith(p)) return true;
  const hit = await env.DB.prepare('SELECT 1 AS x FROM proxy_urls WHERE url = ? LIMIT 1')
    .bind(u)
    .first();
  return !!hit;
}

function guessCT(u) {
  const i = u.lastIndexOf('.');
  const ext = i >= 0 ? u.slice(i).toLowerCase() : '';
  switch (ext) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.srt':
      return 'text/plain; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

/** 依据魔数嗅探真实类型（等价于 Go 的 http.DetectContentType） */
function sniffCT(buf) {
  const b = new Uint8Array(buf);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return 'image/png';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  )
    return 'image/webp';
  return '';
}

async function handleProxy(request, env, url, ctx) {
  let u = url.searchParams.get('u');
  if (!u) return jsonError('missing u', 400);
  try {
    u = decodeURIComponent(u);
  } catch {
    /* 已是解码后的值，忽略 */
  }
  if (!u.startsWith('https://')) return jsonError('bad url', 400);
  if (!(await proxyAllowed(env, u))) return jsonError('forbidden host', 403);

  // 边缘缓存：替代 Go 版进程内 LRU
  const cache = caches.default;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  let parsed;
  try {
    parsed = new URL(u);
  } catch {
    return jsonError('bad url', 400);
  }

  // 上游抓取：加超时保护，避免慢速图床挂起整个请求。
  // Cloudflare 边缘出站通常无需代理；若个别上游在部分地区不可达，会在此快速失败并返回 502。
  let resp;
  try {
    resp = await fetch(u, {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'image/avif,image/webp,image/png,image/*,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        Referer: env.UPSTREAM_REFERER || parsed.origin + '/',
        'Cache-Control': 'no-cache',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (e) {
    const timedOut = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return json({ error: 'upstream fail', reason: timedOut ? 'timeout' : 'network' }, 502);
  }

  const body = await resp.arrayBuffer();
  let ct = resp.headers.get('Content-Type') || '';
  if (!ct || ct.includes('application/octet-stream')) {
    ct = sniffCT(body) || guessCT(u);
  }

  const out = new Response(body, {
    status: resp.status,
    headers: {
      'Content-Type': ct,
      'Cache-Control': 'public, max-age=86400',
    },
  });

  if (resp.status === 200 && body.byteLength > 0) {
    ctx.waitUntil(cache.put(cacheKey, out.clone()));
  }
  return out;
}

// ---------- 入口 ----------

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
      if (path === '/health' || path === '/healthz') {
        return json({ status: 'ok' });
      }

      if (path === '/api/items' && method === 'GET') return handleItems(request, env, url);

      if (path === '/api/items/query' && method === 'POST') {
        return handleItemsQuery(request, env);
      }

      if (path.startsWith('/api/items/') && method === 'GET') {
        const code = decodeURIComponent(path.slice('/api/items/'.length));
        return handleItemDetail(env, code);
      }

      if (path === '/api/meta' && method === 'GET') return handleMeta(env);
      if (path === '/api/export' && method === 'GET') return handleExport(env);
      if (path === '/api/img' && method === 'GET') return handleProxy(request, env, url, ctx);

      if (path.startsWith('/api/')) return jsonError('api not found', 404);

      // 其余交给静态资源（SPA 回退由 not_found_handling 处理）
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not Found', { status: 404 });
    } catch (e) {
      return json({ error: 'internal error', detail: String(e && e.message ? e.message : e) }, 500);
    }
  },
};
