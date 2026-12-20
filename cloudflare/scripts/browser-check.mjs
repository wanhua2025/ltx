// scripts/browser-check.mjs
// 用真实浏览器打开 Worker 版页面，验证渲染、数据加载与控制台错误。
// 用法：npx playwright install chromium && node scripts/browser-check.mjs
import { chromium } from 'playwright';

const B = 'http://127.0.0.1:8787';

const browser = await chromium.launch({
  // 使用本机已安装的 Chrome，避免依赖 playwright 自带浏览器下载
  channel: 'chrome',
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

const consoleErrors = [];
const failedReqs = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('requestfailed', (r) => {
  failedReqs.push(`${r.method()} ${r.url()} — ${r.failure()?.errorText}`);
});

function report(name, ok, extra = '') {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) process.exitCode = 1;
}

console.log('=== 首页 ===');
await page.goto(B + '/', { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(1500);

const title = await page.title();
report('页面标题', title.includes('Jasna-LTX'), title);

const cardCount = await page.locator('.card, .movie-card, [class*="card"]').count();
report('影片卡片渲染', cardCount > 0, `${cardCount} 个卡片元素`);

const bodyText = await page.locator('body').innerText();
report('页面含数据(番号)', /[A-Z]{2,6}-\d{2,4}/.test(bodyText));
report('女优侧栏有内容', bodyText.includes('全部') && bodyText.length > 200, `${bodyText.length} 字符`);

const imgs = await page.locator('img').count();
let loaded = 0;
let broken = 0;
for (let i = 0; i < Math.min(imgs, 12); i++) {
  const ok = await page
    .locator('img')
    .nth(i)
    .evaluate((el) => el.complete && el.naturalWidth > 0)
    .catch(() => false);
  if (ok) loaded++;
  else broken++;
}
console.log(`  ℹ 封面图片: 共 ${imgs} 个，前 ${Math.min(imgs, 12)} 个中加载成功 ${loaded}，失败 ${broken}`);

const sidebarActors = await page.locator('.actor').count();
report('女优列表渲染', sidebarActors > 1, `${sidebarActors} 项`);

console.log('\n=== 搜索交互 ===');
const searchBox = page.locator('input.search');
await searchBox.fill('HMN-463');
await searchBox.press('Enter');
await page.waitForTimeout(2500);
const afterSearch = await page.locator('body').innerText();
report('搜索 HMN-463 有结果', afterSearch.includes('HMN-463'));

console.log('\n=== 详情页 ===');
await page.goto(B + '/movie/HMN-463', { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(2000);
const detailText = await page.locator('body').innerText();
report('详情页显示番号', detailText.includes('HMN-463'));
report('详情页显示女优', detailText.includes('新村あかり'));
report('详情页显示厂商', detailText.includes('本中'));

const genreChips = await page.locator('.genre-chip').count();
report('分类标签渲染', genreChips > 0, `${genreChips} 个`);

console.log('\n=== 女优筛选页 ===');
await page.goto(B + '/actor/' + encodeURIComponent('新村あかり'), {
  waitUntil: 'networkidle',
  timeout: 60000,
});
await page.waitForTimeout(2000);
const actorPageText = await page.locator('body').innerText();
report('女优页有影片', /[A-Z]{2,6}-\d{2,4}/.test(actorPageText));

console.log('\n=== 控制台与网络 ===');
report('无控制台错误', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
report('无失败请求', failedReqs.length === 0, failedReqs.slice(0, 3).join(' | '));

await page.screenshot({ path: '.tmp/shot-home.png', fullPage: false });

await browser.close();

console.log('\n════════════════════════════════');
console.log(process.exitCode ? '存在失败项' : '浏览器验证全部通过');
