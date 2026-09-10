/**
 * Full browser end-to-end test (Playwright + Chromium).
 *
 * Drives the real UI across two browser contexts:
 *   Context A (sender): enter text → create transfer → code/QR/link/waiting
 *   Context B (receiver): open share link → WebRTC connects → receives text
 *   Then: copy, download, one-time reuse rejection, invalid code, bad link.
 *
 * Prereqs (from repo root):
 *   1. MySQL + Redis running, .env configured, `npm run db:migrate`
 *   2. backend:  npm run dev --workspace=backend   (http://localhost:4000)
 *   3. frontend: npm run dev --workspace=frontend  (http://localhost:3000)
 *   4. npx playwright install chromium
 *   5. node e2e/playwright.e2e.cjs
 */
const { chromium } = require('playwright');

const FRONT = process.env.E2E_FRONTEND_URL || 'http://localhost:3000';
const RESULTS = [];
const check = (name, cond, extra = '') => {
  RESULTS.push({ name, ok: !!cond });
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
};

const SAMPLE = 'Hello from Device A!\nThis is a text transfer test. 🎉 café 日本語';

async function makeContext(browser, name) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [pageerror:${name}]`, e.message.slice(0, 180)));
  return { ctx, page };
}

(async () => {
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-ui-for-media-stream', '--no-sandbox'],
  });

  const { page: sender } = await makeContext(browser, 'sender');
  const { page: receiver, ctx: rctx } = await makeContext(browser, 'receiver');

  await sender.goto(FRONT, { waitUntil: 'domcontentloaded' });
  check('sender homepage renders', (await sender.textContent('h1')).includes('Transfer text'));

  // Click first to ensure the page is hydrated, then type like a real user
  // (fill() can set the value before React attaches its onChange listener).
  await sender.click('#transfer-text');
  await sender.keyboard.type(SAMPLE, { delay: 1 });
  await sender.waitForFunction(
    () => {
      const b = document.querySelector('main button');
      return b && !b.disabled;
    },
    { timeout: 15000 },
  );
  const counter = await sender.textContent('#char-count');
  check('character counter updates', /[1-9][0-9,]*/.test(counter), counter.trim());

  await sender.click('main button:has-text("Create transfer")');

  await sender.waitForSelector('text=Your transfer is ready', { timeout: 15000 });
  const code = (await sender.locator('code.font-mono.text-3xl').textContent()).replace(/\s/g, '');
  check('6-char transfer code shown', /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(code), code);

  await sender.waitForSelector('img[alt*="QR"]', { timeout: 10000 });
  check('QR code rendered', await sender.locator('img[alt*="QR"]').isVisible());

  const link = await sender.locator('input[aria-label="Shareable transfer link"]').inputValue();
  check('share link uses secure token', /\/r\/[A-Za-z0-9_-]{43}/.test(link));

  await sender.waitForSelector('text=Waiting for receiver', { timeout: 10000 });
  check('sender shows "Waiting for receiver"', true);

  await receiver.goto(link, { waitUntil: 'domcontentloaded' });
  await receiver.waitForSelector('text=Ready to receive text', { timeout: 15000 });
  check('receiver page renders "Ready to receive text"', true);

  await receiver.waitForSelector('text=Text received', { timeout: 40000 });
  check('receiver sees "Text received"', true);

  const pre = await receiver.locator('pre[aria-label="Received text"]').textContent();
  check('receiver got exact text (multiline + unicode + emoji)', pre === SAMPLE,
    `${pre?.length} chars match=${pre === SAMPLE}`);

  await receiver.click('button:has-text("Copy text")');
  await receiver.waitForSelector('button:has-text("Copied!")', { timeout: 5000 });
  check('copy confirms "Copied!"', true);

  const [download] = await Promise.all([
    rctx.waitForEvent('download', { timeout: 10000 }),
    receiver.click('button:has-text("Download TXT")'),
  ]);
  check('Download TXT produces a .txt file', download.suggestedFilename().endsWith('.txt'),
    download.suggestedFilename());

  await sender.waitForSelector('text=Transfer complete', { timeout: 15000 });
  check('sender shows "Transfer complete"', true);

  const { page: late } = await makeContext(browser, 'late');
  await late.goto(link, { waitUntil: 'commit', timeout: 15000 });
  await late.waitForLoadState('domcontentloaded').catch(() => {});
  await late.waitForSelector('text=Transfer already received', { timeout: 30000 });
  check('one-time transfer cannot be reopened', true);

  await late.goto(`${FRONT}/receive`, { waitUntil: 'domcontentloaded' });
  await late.waitForSelector('#code');
  await late.click('#code');
  await late.keyboard.type('ZZ9ZZ9', { delay: 20 });
  await late.click('main button:has-text("Receive text")');
  await late.waitForSelector('text=No transfer matches', { timeout: 15000 });
  check('invalid code shows friendly error', true);

  const { page: bad } = await makeContext(browser, 'bad');
  const res = await bad.goto(`${FRONT}/r/shrort`, { waitUntil: 'commit', timeout: 15000 });
  await bad.waitForLoadState('domcontentloaded').catch(() => {});
  check('malformed token link → 404', res.status() === 404);

  await browser.close();

  const failed = RESULTS.filter((r) => !r.ok);
  console.log(`\n${RESULTS.length - failed.length}/${RESULTS.length} browser checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('E2E FATAL:', e);
  process.exit(1);
});
