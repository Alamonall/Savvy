// После npm run build. Playwright и Chromium требуются только для этого сценария.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { URL } from 'node:url';
const browser = await chromium.launch({ headless: true, args: ['--allow-file-access-from-files'] });
const p = await browser.newPage({ viewport: { width: 728, height: 870 } });
const click = async (selector) => p.locator(selector).first().click();
try {
  await p.goto(new URL('../../out/renderer/index.html', import.meta.url).href);
  await p.evaluate(() => {
    const dt = new globalThis.DataTransfer();
    dt.setData('text/plain', 'https://example.org/one');
    globalThis.document.dispatchEvent(
      new globalThis.ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
    );
  });
  assert.equal(await p.inputValue('#url-input'), 'https://example.org/one');
  await p.press('#url-input', 'Enter');
  await p.waitForSelector('.entry.done');
  await click('[data-more]');
  await click('[data-layout=list]');
  assert.equal(await p.locator('.commands').count(), 0);
  assert.equal(await p.getAttribute('#task-list', 'data-layout'), 'list');
  await click('[data-hide-inactive-toggle]');
  await click('[data-filter=all]');
  assert.equal(await p.locator('.entry').count(), 1);
  await click('[data-layout=grid]');
  await click('[data-toggle-theme]');
  await click('[data-tab=settings]');
  for (let i = 0; i < 12; i++) {
    await click('[data-cat="' + i + '"]');
    assert.ok(await p.locator('.settings-list h2:visible').count());
    assert.equal(await p.locator('#agent-api-status-box:visible').count(), i === 11 ? 1 : 0);
  }
  await click('[data-cat="0"]');
  await click('[data-step="5"]');
  await p.waitForFunction(() =>
    globalThis.ytdlp.getSettings().then((s) => s.maxConcurrentDownloads === 5)
  );
  await click('[data-settings-mode=text]');
  await p.fill('#text-config-input', '--write-subs');
  await click('[data-settings-mode=ui]');
  await p.evaluate(() => {
    const api = globalThis.ytdlp;
    const load = api.getEffectiveConfigText.bind(api);
    const gate = new Promise((resolve) => {
      globalThis.releaseConfig = resolve;
    });
    api.getEffectiveConfigText = async () => {
      await gate;
      return load();
    };
  });
  await p.fill('#setting-outputTemplate', 'new.%(ext)s');
  await p.press('#setting-outputTemplate', 'Tab');
  await p.waitForFunction(() =>
    globalThis.ytdlp.getSettings().then((s) => s.outputTemplate === 'new.%(ext)s')
  );
  await click('[data-settings-mode=text]');
  assert.equal(await p.isDisabled('#save-text-config'), true);
  await p.evaluate(() => globalThis.releaseConfig());
  await p.waitForSelector('#save-text-config:enabled');
  let prompted = false;
  p.once('dialog', async (d) => {
    prompted = true;
    await d.dismiss();
  });
  await click('#save-text-config');
  assert.ok(prompted);
  assert.equal(await p.inputValue('#text-config-input'), '--write-subs');
  console.log('ok');
} finally {
  await browser.close();
}
