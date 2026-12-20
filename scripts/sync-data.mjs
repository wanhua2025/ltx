// scripts/sync-data.mjs
// 在真实浏览器会话中完成源站的加密 API 全量抓取，并把结果写入 data/ltxlib-items.json。
// 后端 store.Watch() 每 5 秒检测文件变更并自动热加载，无需重启。
// 用法：node scripts/sync-data.mjs
//   - 默认自行启动本机 Chrome/Edge（真实窗口 + 独立 profile），通过 Cloudflare 后抓取；
//   - 想连接已开好调试端口的浏览器，设置环境变量 CDP_HTTP，例如：
//       $env:CDP_HTTP='http://127.0.0.1:9222'; node scripts/sync-data.mjs
import { writeFileSync, renameSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const SRC = 'https://ltxlib.dpdns.org/';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'ltxlib-items.json');
const TMP = OUT + '.tmp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 若设置了 CDP_HTTP，则直接连接一个已开好调试端口的浏览器；
// 否则脚本会自行启动本机 Chrome/Edge（真实窗口，用于通过 Cloudflare 质询）。
// 默认用 9223 端口 + 独立持久化 profile，避开 IDE 自带的 9222 无头浏览器（会被 Cloudflare 拦截）。
const LAUNCH_PORT = parseInt(process.env.CDP_PORT || '9223', 10);
const PROFILE_DIR = process.env.CDP_PROFILE || join(process.env.LOCALAPPDATA || tmpdir(), 'ltxlib-sync-chrome');

// ---------- 轻量 CDP 客户端 ----------
function makeCdp(ws) {
  let id = 0;
  const pend = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) {
      const { res, rej } = pend.get(m.id);
      pend.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    }
  });
  return (method, params = {}) =>
    new Promise((res, rej) => {
      const mid = ++id;
      pend.set(mid, { res, rej });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
}

async function wsOpen(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', () => rej(new Error('WebSocket 连接失败: ' + url)));
  });
  return ws;
}

async function getJSON(url) {
  const r = await fetch(url);
  return r.json();
}

// ---------- 启动本机真实浏览器 ----------
function findBrowser() {
  const pf = process.env['PROGRAMFILES'];
  const pf86 = process.env['PROGRAMFILES(X86)'];
  const la = process.env.LOCALAPPDATA;
  const candidates = [
    process.env.CHROME_PATH,
    pf && join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    pf86 && join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    la && join(la, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    pf && join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    pf86 && join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ].filter(Boolean);
  for (const p of candidates) if (existsSync(p)) return p;
  return null;
}

async function launchBrowser() {
  const base = 'http://127.0.0.1:' + LAUNCH_PORT;
  // 端口已就绪则直接复用（例如上次运行残留的浏览器，profile cookie 仍在）
  try {
    const r = await fetch(base + '/json/version');
    if (r.ok) return base;
  } catch {}
  const exe = findBrowser();
  if (!exe) throw new Error('未找到 Chrome/Edge，请设置 CHROME_PATH 或 CDP_HTTP 指向已运行的浏览器');
  const args = [
    '--remote-debugging-port=' + LAUNCH_PORT,
    '--user-data-dir=' + PROFILE_DIR,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-session-crashed-bubble',
    '--disable-background-networking',
    '--disable-features=Translate',
    'about:blank',
  ];
  const child = spawn(exe, args, { stdio: 'ignore', detached: true });
  child.unref();
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    try {
      const r = await fetch(base + '/json/version');
      if (r.ok) return base;
    } catch {}
  }
  throw new Error('启动浏览器超时（端口 ' + LAUNCH_PORT + ' 未就绪）');
}

// ---------- 注入页面内的抓取脚本（复用已验证的加密逻辑） ----------
const FETCH_SCRIPT = String.raw`(async () => {
  const SESSION_PATH = '/api/crypto/session';
  const HDR_SESSION = 'X-LTX-Session';
  const HDR_REQUEST = 'X-LTX-Request';
  const INFO_PREFIX = 'ltx-api-response-v1';
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8', { fatal: true });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function b64u2bytes(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4);
    const b = atob(s); const a = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
    return a;
  }
  function bytes2b64u(bytes) {
    let s = ''; for (let n of bytes) s += String.fromCharCode(n);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function randBytes(n) { return crypto.getRandomValues(new Uint8Array(n)); }

  console.log('🔑 建立 ECDH 会话...');
  const ecdh = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', ecdh.publicKey));
  const sr = await (await fetch(SESSION_PATH, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ v: 1, publicKey: bytes2b64u(pubRaw) })
  })).json();
  if (!sr.publicKey || !sr.sid) throw new Error('会话建立失败: ' + JSON.stringify(sr));
  const srvPub = b64u2bytes(sr.publicKey);
  const salt = b64u2bytes(sr.salt);
  const srvKey = await crypto.subtle.importKey('raw', srvPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: srvKey }, ecdh.privateKey, 256);
  const hkdfKey = await crypto.subtle.importKey('raw', shared, { name: 'HKDF' }, false, ['deriveKey']);
  const aesKey = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(INFO_PREFIX + ':' + sr.sid) },
    hkdfKey, { name: 'AES-GCM', length: 256 }, false, ['decrypt']
  );
  console.log('✅ 会话就绪');

  async function apiGet(path, retries = 0) {
    const MAX_RETRY = 5;
    const url = new URL(path, location.origin);
    const rid = bytes2b64u(randBytes(16));
    let resp;
    try {
      resp = await fetch(path, {
        headers: { [HDR_SESSION]: sr.sid, [HDR_REQUEST]: rid },
        credentials: 'include'
      });
    } catch (e) {
      if (retries < MAX_RETRY) {
        const wait = 1000 * Math.pow(2, retries);
        console.log('  ⏳ 网络错，等', wait, 'ms 重试...');
        await sleep(wait);
        return apiGet(path, retries + 1);
      }
      throw e;
    }
    if (resp.status === 429) {
      if (retries < MAX_RETRY) {
        const retryAfter = parseInt(resp.headers.get('retry-after')) || 3;
        const wait = Math.max(retryAfter * 1000, 1000 * Math.pow(2, retries));
        console.log('  ⏳ 429 限速，等', Math.round(wait / 1000), 's 重试 (' + (retries + 1) + '/' + MAX_RETRY + ')...');
        await sleep(wait);
        return apiGet(path, retries + 1);
      }
      throw new Error('429 重试耗尽');
    }
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error('HTTP ' + resp.status + ': ' + txt.slice(0, 200));
    }
    const encJ = await resp.json();
    const iv = b64u2bytes(encJ.iv);
    const body = b64u2bytes(encJ.body);
    const aadStr = JSON.stringify([INFO_PREFIX, encJ.sid, encJ.rid, 'GET', url.pathname + url.search, resp.status, encJ.encoding]);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aadStr) }, aesKey, body);
    let bytes = new Uint8Array(plain);
    if (encJ.encoding === 'gzip') {
      const r = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
      const chunks = []; let total = 0;
      while (true) { const { done, value } = await r.read(); if (done) break; chunks.push(value); total += value.length; }
      bytes = new Uint8Array(total); let off = 0;
      for (const c of chunks) { bytes.set(c, off); off += c.length; }
    }
    return JSON.parse(dec.decode(bytes));
  }

  const FIRST = await apiGet('/api/items');
  const TOTAL = FIRST.total;
  const LIMIT = FIRST.limit || 60;
  const ALL = FIRST.items || [];
  console.log('📦 总数:', TOTAL, '  每页:', LIMIT);

  let offset = (FIRST.offset || 0) + LIMIT;
  let pacer = 1500;
  while (offset < TOTAL) {
    await sleep(pacer);
    try {
      const d = await apiGet('/api/items?offset=' + offset);
      const batch = d.items || [];
      ALL.push(...batch);
      pacer = 1500;
      console.log('  ✅', ALL.length, ' / ', TOTAL);
      if (batch.length < LIMIT) break;
      offset += LIMIT;
    } catch (e) {
      console.error('  ❌', e.message);
      pacer = Math.min(pacer * 2, 15000);
      if (pacer >= 15000) {
        console.log('  🔴 节奏已达上限 15s，暂停 30s 后继续...');
        await sleep(30000);
        pacer = 1500;
      }
    }
  }

  console.log('✅ 抓取完成，共', ALL.length, '条');
  return JSON.stringify({ fetched_at: new Date().toISOString(), total: ALL.length, items: ALL }, null, 2);
})()`;

// ---------- 主流程 ----------
let CDP_HTTP = process.env.CDP_HTTP;
let launched = false;
if (!CDP_HTTP) {
  console.log('🚀 启动本机浏览器（真实窗口，用于通过 Cloudflare）...');
  CDP_HTTP = await launchBrowser();
  launched = true;
}
console.log('🌐 连接浏览器 ' + CDP_HTTP);
const ver = await getJSON(CDP_HTTP + '/json/version');
const bws = await wsOpen(ver.webSocketDebuggerUrl);
const bsend = makeCdp(bws);

console.log('🧭 打开源站 ' + SRC);
const t = await bsend('Target.createTarget', { url: SRC });
const targetId = t.targetId;

let pageUrl = null;
for (let i = 0; i < 40 && !pageUrl; i++) {
  await sleep(500);
  const list = await getJSON(CDP_HTTP + '/json');
  const p = list.find((x) => x.id === targetId);
  if (p) pageUrl = p.webSocketDebuggerUrl;
}
if (!pageUrl) {
  await bsend('Target.closeTarget', { targetId }).catch(() => {});
  throw new Error('找不到新页面的调试端口');
}

const pws = await wsOpen(pageUrl);
const send = makeCdp(pws);
pws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method === 'Runtime.consoleAPICalled' && m.params && m.params.args) {
    const line = m.params.args
      .map((a) => (a.value !== undefined ? String(a.value) : a.description || ''))
      .join(' ');
    console.log('  [页] ' + line);
  }
});
await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');

const evaljs = async (expr, awaitPromise = false) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) {
    throw new Error(
      (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text
    );
  }
  return r.result.value;
};

// 等待页面通过 Cloudflare 质询（cf_clearance 为 HttpOnly，页面 JS 读不到，
// 故改用 CDP Network.getCookies 精确检测，首次质询通过后立即继续）
console.log('⏳ 等待页面与 Cloudflare 通过...');
const hasCfClearance = async () => {
  try {
    const c = await send('Network.getCookies', { urls: [SRC] });
    return (c.cookies || []).some((x) => x.name === 'cf_clearance');
  } catch {
    return false;
  }
};
let cleared = false;
for (let i = 0; i < 120; i++) {
  await sleep(1000);
  if (await hasCfClearance()) {
    cleared = true;
    break;
  }
  if ((i + 1) % 15 === 0) console.log('  ... 已等待 ' + (i + 1) + 's');
}
console.log(cleared ? '✅ Cloudflare 已通过' : '⚠️ 未检测到 cf_clearance，直接尝试（可能被拦）');

// 抓取（整体重试 3 次）
let json = null;
for (let attempt = 1; attempt <= 3 && json === null; attempt++) {
  try {
    console.log('📥 开始抓取全量数据（约 3 分钟）...');
    json = await evaljs(FETCH_SCRIPT, true);
  } catch (e) {
    console.log('  ❌ 第 ' + attempt + ' 次失败: ' + e.message);
    if (attempt < 3) {
      console.log('  10s 后重试...');
      await sleep(10000);
    }
  }
}
if (json === null) {
  await bsend('Target.closeTarget', { targetId }).catch(() => {});
  throw new Error('全量抓取失败');
}

// 原子落盘：先写临时文件再重命名，避免后端 Watch 读到半截数据
writeFileSync(TMP, json, 'utf8');
renameSync(TMP, OUT);
const parsed = JSON.parse(json);
console.log('✅ 已写入 ' + OUT + '（共 ' + parsed.items.length + ' 条）');

await bsend('Target.closeTarget', { targetId }).catch(() => {});
if (launched) {
  // 关闭脚本自己启动的浏览器（profile cookie 会落盘，下次运行可复用）
  await bsend('Browser.close').catch(() => {});
}
process.exit(0);