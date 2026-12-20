// scripts/compare.mjs
// 把 Worker 版(8787) 与原 Go 版(8080) 的响应逐字段对比，确保移植无偏差。
// 用法：node scripts/compare.mjs
const GO = 'http://localhost:8080';
const WK = 'http://127.0.0.1:8787';

let pass = 0;
let fail = 0;
const failures = [];

// 以下差异属于"无害差异"，对比时忽略：
// 1. updated_at / updatedAt：两边加载时间不同，必然不等
// 2. actors / genres / makers 及其派生数组的顺序：Go 用 map 遍历，
//    顺序不确定且前端不依赖（App.vue 显式按 count 排序），仅比较集合内容
const IGNORED_KEYS = new Set(['updated_at', 'updatedAt']);

function canonicalize(key, v) {
  if (key === 'actors' || key === 'genres' || key === 'makers') {
    return Array.isArray(v) ? [...v].sort() : v;
  }
  if (key === 'actorCounts' || key === 'genreCounts' || key === 'makerCounts') {
    // 形如 [[name,count],...] 或 {name:count}，统一按 name 排序
    if (Array.isArray(v)) return [...v].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    if (v && typeof v === 'object') {
      return Object.keys(v).sort().map((k) => [k, v[k]]);
    }
    return v;
  }
  if (key === 'actorTotals' || key === 'genreTotals') {
    // 与上面数组一一对应，顺序随数组变化，同样归一化
    return Array.isArray(v) ? [...v].sort((a, b) => a - b) : v;
  }
  return v;
}

function diff(a, b, path, out, key) {
  if (out.length > 12) return;
  if (IGNORED_KEYS.has(key)) return;
  a = canonicalize(key, a);
  b = canonicalize(key, b);
  const ta = Array.isArray(a) ? 'array' : a === null ? 'null' : typeof a;
  const tb = Array.isArray(b) ? 'array' : b === null ? 'null' : typeof b;
  if (ta !== tb) {
    out.push(`${path}: 类型 ${ta} vs ${tb}`);
    return;
  }
  if (ta === 'array') {
    if (a.length !== b.length) out.push(`${path}: 长度 ${a.length} vs ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff(a[i], b[i], `${path}[${i}]`, out);
    return;
  }
  if (ta === 'object') {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    for (const k of ka) if (!kb.includes(k)) out.push(`${path}.${k}: Worker 缺失`);
    for (const k of kb) if (!ka.includes(k)) out.push(`${path}.${k}: Worker 多余`);
    for (const k of ka) if (kb.includes(k)) diff(a[k], b[k], `${path}.${k}`, out, k);
    return;
  }
  if (a !== b) {
    // 浮点误差容忍
    if (ta === 'number' && Math.abs(a - b) < 1e-9) return;
    out.push(`${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  }
}

async function cmp(name, path, opts = {}) {
  try {
    const [rg, rw] = await Promise.all([
      fetch(GO + path, opts),
      fetch(WK + path, opts),
    ]);
    if (rg.status !== rw.status) {
      fail++;
      failures.push(`${name}: 状态码 Go=${rg.status} Worker=${rw.status}`);
      console.log(`  ✗ ${name} — 状态码 Go=${rg.status} Worker=${rw.status}`);
      return;
    }
    const [jg, jw] = await Promise.all([rg.json(), rw.json()]);
    const out = [];
    diff(jg, jw, '', out, '');
    if (out.length === 0) {
      pass++;
      console.log(`  ✓ ${name}`);
    } else {
      fail++;
      failures.push(`${name}:\n    ` + out.slice(0, 8).join('\n    '));
      console.log(`  ✗ ${name}`);
      for (const l of out.slice(0, 8)) console.log('      ' + l);
    }
  } catch (e) {
    fail++;
    failures.push(`${name}: 请求异常 ${e.message}`);
    console.log(`  ✗ ${name} — ${e.message}`);
  }
}

console.log('=== 基础接口 ===');
await cmp('GET /health', '/health');
await cmp('GET /healthz', '/healthz');

console.log('\n=== 列表分页 ===');
await cmp('默认(无参数)', '/api/items');
await cmp('limit=2', '/api/items?limit=2');
await cmp('offset=10&limit=5', '/api/items?offset=10&limit=5');
await cmp('limit=9999(钳制)', '/api/items?limit=9999');
await cmp('limit=0(钳制)', '/api/items?limit=0');
await cmp('limit=500(上限)', '/api/items?limit=500');
await cmp('limit=-5', '/api/items?limit=-5');
await cmp('offset=9590&limit=20(尾页)', '/api/items?offset=9590&limit=20');
await cmp('offset=99999(越界)', '/api/items?offset=99999&limit=10');
await cmp('offset=-1', '/api/items?offset=-1&limit=5');

console.log('\n=== 搜索 ===');
await cmp('q=HMN-463', '/api/items?q=HMN-463&limit=5');
await cmp('q=hmn-463(小写)', '/api/items?q=hmn-463&limit=5');
await cmp('q=HMN(多结果)', '/api/items?q=HMN&limit=10');
await cmp('q=本中(中文厂商)', '/api/items?q=%E6%9C%AC%E4%B8%AD&limit=10');
await cmp('q=新村あかり(日文)', '/api/items?q=%E6%96%B0%E6%9D%91%E3%81%82%E3%81%8B%E3%82%8A&limit=10');
await cmp('q=无匹配串', '/api/items?q=zzzznotexist999&limit=5');
await cmp('q含百分号(通配符转义)', '/api/items?q=100%25&limit=5');
await cmp('q含下划线', '/api/items?q=_&limit=5');
await cmp('q带空格', '/api/items?q=%20HMN%20&limit=5');
await cmp('q分页', '/api/items?q=HMN&offset=20&limit=10');

console.log('\n=== 过滤 ===');
const A = encodeURIComponent('新村あかり');
const M = encodeURIComponent('本中');
await cmp('actor', `/api/items?actor=${A}&limit=10`);
await cmp('maker', `/api/items?maker=${M}&limit=10`);
await cmp('genre', '/api/items?genre=c1=2&limit=10');
await cmp('actor+maker(交集)', `/api/items?actor=${A}&maker=${M}&limit=10`);
await cmp('actor+maker+genre', `/api/items?actor=${A}&maker=${M}&genre=c1=51&limit=10`);
await cmp('actor不存在', '/api/items?actor=Nobody&limit=5');
await cmp('maker不存在', '/api/items?maker=NoSuchMaker&limit=5');
await cmp('genre不存在', '/api/items?genre=c9=999&limit=5');
await cmp('actor+q', `/api/items?actor=${A}&q=HMN&limit=10`);
await cmp('maker+q', `/api/items?maker=${M}&q=HMN&limit=10`);
await cmp('过滤+分页', `/api/items?actor=${A}&offset=5&limit=10`);

console.log('\n=== metadata ===');
await cmp('metadata=true', '/api/items?metadata=true&limit=1');
await cmp('metadata=false', '/api/items?metadata=false&limit=1');
await cmp('metadata=1', '/api/items?metadata=1&limit=1');

console.log('\n=== 详情 ===');
await cmp('大写番号', '/api/items/HMN-463');
await cmp('小写番号', '/api/items/hmn-463');
await cmp('带空格', '/api/items/%20HMN-463%20');
await cmp('含resources的番号', '/api/items/MIAA-636');
await cmp('不存在(404)', '/api/items/ZZZ-999');

console.log('\n=== meta ===');
await cmp('GET /api/meta', '/api/meta');

console.log('\n=== POST query ===');
const post = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
await cmp('POST 常规', '/api/items/query', post({ limit: 3, offset: 0 }));
await cmp('POST 带q', '/api/items/query', post({ limit: 5, q: 'HMN' }));
await cmp('POST 带actor', '/api/items/query', post({ limit: 5, actor: '新村あかり' }));
await cmp('POST 带maker', '/api/items/query', post({ limit: 5, maker: '本中' }));
await cmp('POST 带genre', '/api/items/query', post({ limit: 5, genre: 'c1=2' }));
await cmp('POST wantCodes', '/api/items/query', post({ wantCodes: ['MIAA-636', 'HMN-463'] }));
await cmp('POST wantCodes含不存在', '/api/items/query', post({ wantCodes: ['HMN-463', 'ZZZ-999'] }));
await cmp('POST wantCodes全不存在', '/api/items/query', post({ wantCodes: ['ZZZ-999'] }));
await cmp('POST 空body', '/api/items/query', post({}));
await cmp('POST limit钳制', '/api/items/query', post({ limit: 9999 }));

console.log('\n=== 导出 ===');
await cmp('GET /api/export', '/api/export');

console.log('\n=== 代理白名单(仅状态码) ===');
for (const [name, u, expect] of [
  ['非https', 'http://c0.jdbstatic.com/a.jpg', 400],
  ['缺u', '', 400],
  ['白名单外', 'https://evil.example.com/x.jpg', 403],
]) {
  const q = u ? `?u=${encodeURIComponent(u)}` : '';
  const rg = await fetch(GO + '/api/img' + q);
  const rw = await fetch(WK + '/api/img' + q);
  if (rg.status === rw.status && rw.status === expect) {
    pass++;
    console.log(`  ✓ ${name} (HTTP ${rw.status})`);
  } else {
    fail++;
    failures.push(`代理 ${name}: Go=${rg.status} Worker=${rw.status} 期望=${expect}`);
    console.log(`  ✗ ${name} — Go=${rg.status} Worker=${rw.status} 期望=${expect}`);
  }
}

console.log('\n════════════════════════════════');
console.log(`通过 ${pass} 项，失败 ${fail} 项`);
if (failures.length) {
  console.log('\n失败明细:');
  for (const f of failures) console.log('  - ' + f);
  process.exitCode = 1;
}
