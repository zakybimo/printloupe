import { mkdtemp, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { startCli } from './cli-process.js';

const test = base.extend<{ problems: string[] }, { demo: string }>({
  demo: [
    async ({}, use) => {
      const demo = await startCli(['demo', '--no-open']);
      await use(demo.url);
      await demo.stop();
    },
    { scope: 'worker' },
  ],
  problems: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await use(problems);
  },
});

const sheets = (page: Page) => page.getByRole('img', { name: /^Page \d/ });
const finding = (page: Page, text: string | RegExp) => page.getByRole('region', { name: 'Findings' }).getByRole('button', { name: text });
const ready = (page: Page) => expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false');
const open = async (page: Page, url: string, sample?: string) => {
  await page.goto(url);
  if (sample) await page.getByRole('radio', { name: sample }).check({ force: true });
  await ready(page);
};
/** Reads one pixel of a rendered sheet, at a position given as a share of its size. */
const pixel = (page: Page, x: number, y: number) =>
  sheets(page).first().evaluate(async (node, at) => {
    const image = node as HTMLImageElement;
    await image.decode();
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(canvas.width * at.x, canvas.height * at.y, 1, 1).data].slice(0, 3);
  }, { x, y });

test('shows the real sheets of the invoice with its findings', async ({ page, demo, problems }) => {
  await open(page, demo);
  await expect(sheets(page)).toHaveCount(3);
  const oversampling = () => sheets(page).first().evaluate((image: HTMLImageElement) => image.naturalWidth / (image.offsetWidth * devicePixelRatio));
  await expect.poll(oversampling).toBeGreaterThanOrEqual(1);
  await expect(finding(page, 'Page 3 is blank')).toBeVisible();
  await expect(finding(page, 'Table row is cut between pages 1 and 2')).toBeVisible();
  expect(problems).toEqual([]);
});

test('paper, orientation and margins each change the sheet', async ({ page, demo }) => {
  await open(page, demo);
  const ratio = () => sheets(page).first().evaluate((image: HTMLImageElement) => image.naturalWidth / image.naturalHeight);
  for (const [name, expected] of [['US Letter', 8.5 / 11], ['US Legal', 8.5 / 14], ['Thermal 80mm', 80 / 200], ['A4', 210 / 297]] as const) {
    await page.getByRole('radio', { name, exact: true }).check({ force: true });
    await ready(page);
    await expect.poll(ratio).toBeCloseTo(expected, 2);
  }
  await page.getByRole('radio', { name: 'Landscape' }).check({ force: true });
  await ready(page);
  await expect.poll(ratio).toBeCloseTo(297 / 210, 2);
  await page.getByRole('radio', { name: 'Portrait' }).check({ force: true });
  await page.getByLabel('Margins').selectOption('wide');
  await ready(page);
  const guide = page.locator('.printable').first();
  await expect.poll(() => guide.evaluate((node: HTMLElement) => node.offsetLeft / node.parentElement!.offsetWidth)).toBeCloseTo(25 / 210, 2);
});

test('a thermal roll cannot be turned sideways', async ({ page, demo }) => {
  await open(page, demo);
  await page.getByRole('radio', { name: 'Thermal 80mm' }).check({ force: true });
  await expect(page.getByRole('radio', { name: 'Landscape' })).toBeDisabled();
  // axe skips disabled controls, but people still read them.
  const colors = (name: string) => page.getByRole('radio', { name }).evaluate((input) => getComputedStyle(input.nextElementSibling!).color);
  expect(await colors('Portrait')).toBe(await colors('Landscape'));
});

test('turning background graphics off removes the badge colour', async ({ page, demo }) => {
  await open(page, demo);
  const badge = { x: 0.055, y: 0.088 };
  await expect.poll(() => pixel(page, badge.x, badge.y)).toEqual([179, 38, 30]);
  await page.getByRole('checkbox', { name: 'Background graphics', exact: true }).uncheck();
  await expect.poll(() => pixel(page, badge.x, badge.y)).toEqual([255, 255, 255]);
});

test('compare puts A4 next to Letter and shows where they part', async ({ page, demo }) => {
  await open(page, demo, 'Resume');
  await expect(page.getByRole('radio', { name: 'A4 and Letter' })).toBeChecked();
  await expect(page.getByRole('heading', { name: 'A4, 1 page' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'US Letter, 2 pages' })).toBeVisible();
  await expect(page.getByText('A4 has no page 2')).toBeVisible();
  await expect(finding(page, '1 page on A4 but 2 on US Letter')).toBeVisible();

  // Both findings mark the whole second page, and both numbers have to stay readable.
  const numbers = page.locator('.mark b');
  await expect(numbers).toHaveCount(2);
  const [one, two] = await Promise.all([numbers.first().boundingBox(), numbers.last().boundingBox()]);
  expect(Math.abs(one!.x - two!.x)).toBeGreaterThanOrEqual(one!.width);
});

test('each sample opens on the papers that show its problem, unless you picked others', async ({ page, demo }) => {
  await open(page, demo, 'Resume');
  await page.getByRole('radio', { name: 'Invoice' }).check({ force: true });
  await expect(page.getByRole('radio', { name: 'A4', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: 'US Legal' }).check({ force: true });
  await page.getByRole('radio', { name: 'Resume' }).check({ force: true });
  await expect(page.getByRole('radio', { name: 'US Legal' })).toBeChecked();
  await ready(page);
  await page.getByRole('radio', { name: 'A4', exact: true }).check({ force: true });
  await expect(page.getByText('No print problems found')).toBeVisible();
});

test('findings and markers select each other', async ({ page, demo }) => {
  await open(page, demo);
  const row = finding(page, 'Table row is cut');
  await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('of its 56pt height is on page 1')).toBeVisible();
  const marks = page.getByRole('button', { name: /^Marker 2: Table row is cut/ });
  await expect(marks).toHaveCount(2);
  await expect(marks.first()).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: /^Marker 3: Background disappears.*\.status/ }).click();
  await expect(finding(page, /Background disappears.*\.status/)).toHaveAttribute('aria-expanded', 'true');
  await expect(row).toHaveAttribute('aria-expanded', 'false');

  await page.getByRole('checkbox', { name: 'Markers' }).uncheck();
  await expect(marks).toHaveCount(0);
});

test('j and k walk through the findings', async ({ page, demo }) => {
  await open(page, demo);
  await page.keyboard.press('j');
  await expect(finding(page, 'Page 3 is blank')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('j');
  await expect(finding(page, 'Table row is cut')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('k');
  await expect(finding(page, 'Page 3 is blank')).toHaveAttribute('aria-expanded', 'true');
});

test('the patch previews, copies and can be narrowed down', async ({ page, demo }) => {
  await open(page, demo);
  const patch = page.getByRole('region', { name: 'Print patch' });
  await patch.getByRole('checkbox', { name: 'Preview with patch' }).check();
  await ready(page);
  await expect(sheets(page)).toHaveCount(2);
  await expect(patch.getByText('A4: 3 pages before, 2 after')).toBeVisible();
  await expect(finding(page, 'Page 3 is blank')).toContainText('Cleared');

  await patch.getByRole('button', { name: 'Copy CSS' }).click();
  await expect(patch.getByRole('button', { name: 'Copied' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^@media print \{/);
  expect(copied).toContain('break-inside: avoid');

  await patch.getByRole('checkbox', { name: /Page 3 is blank/ }).uncheck();
  await ready(page);
  await expect(sheets(page)).toHaveCount(3);
  await expect(patch.locator('pre')).not.toContainText('break-after');

  await patch.getByRole('checkbox', { name: 'Preview with patch' }).uncheck();
  await ready(page);
  await expect(finding(page, 'Table row is cut')).not.toContainText('Cleared');
});

test('the loupe magnifies under the pointer and from the keyboard', async ({ page, demo }) => {
  await open(page, demo);
  await page.keyboard.press('l');
  await expect(page.getByRole('button', { name: 'Loupe' })).toHaveAttribute('aria-pressed', 'true');
  await sheets(page).first().hover({ position: { x: 60, y: 60 }, force: true });
  const lens = page.getByTestId('lens');
  await expect(lens).toBeVisible();
  const readout = page.getByTestId('lens-readout');
  const before = await readout.textContent();
  expect(before).toMatch(/^\d+(\.\d)? mm from left, \d+(\.\d)? mm from top$/);
  await page.getByRole('group', { name: 'Loupe over page 1' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(readout).not.toHaveText(before!);
  await page.keyboard.press('Escape');
  await expect(lens).toHaveCount(0);
});

test('zoom changes the size of the sheets', async ({ page, demo }) => {
  await open(page, demo);
  const width = async () => (await sheets(page).first().boundingBox())!.width;
  const before = await width();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  expect(await width()).toBeGreaterThan(before);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await page.getByRole('button', { name: 'Fit' }).click();
  expect(await width()).toBeCloseTo(before, 0);
});

test('two sheets fit side by side without scrolling sideways', async ({ page, demo }) => {
  await open(page, demo, 'Resume');
  await page.getByRole('radio', { name: 'A4 and Letter' }).check({ force: true });
  await ready(page);
  const stage = page.getByRole('main');
  expect(await stage.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  await expect(page.getByRole('img', { name: 'Page 1 as printed on US Letter' })).toBeInViewport({ ratio: 0.9 });
});

test('a sheet says that it is loading instead of looking blank', async ({ page, demo }) => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/1.png?**', async (route) => {
    await held;
    await route.continue();
  });
  await open(page, demo);
  await expect(page.getByText('Drawing page 1')).toBeVisible();
  release();
  await expect(page.getByText('Drawing page 1')).toHaveCount(0);
});

test('the PDF downloads', async ({ page, demo }) => {
  await open(page, demo);
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download PDF' }).click();
  expect((await download).suggestedFilename()).toBe('invoice-a4.pdf');
});

test('choices survive a reload', async ({ page, demo }) => {
  await open(page, demo, 'Resume');
  await page.getByRole('radio', { name: 'US Letter' }).check({ force: true });
  await ready(page);
  await page.reload();
  await ready(page);
  await expect(page.getByRole('radio', { name: 'Resume' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'US Letter' })).toBeChecked();
});

for (const theme of ['light', 'dark'] as const) {
  test(`has no accessibility violations in the ${theme} theme`, async ({ page, demo, problems }) => {
    await page.emulateMedia({ colorScheme: theme === 'light' ? 'dark' : 'light' });
    await open(page, demo);
    await page.getByRole('button', { name: `Use ${theme} theme` }).click();
    await finding(page, 'Table row is cut').click();
    await expect(page.getByRole('region', { name: 'Print patch' }).locator('pre')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('checkbox', { name: 'Preview with patch' }).check();
    await expect(page.getByText('Cleared by the patch').first()).toBeVisible();
    await ready(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    expect(problems).toEqual([]);
  });
}

test('single-key shortcuts can be turned off for good and back on', async ({ page, demo }) => {
  const toggle = page.getByRole('checkbox', { name: 'Single-key shortcuts' });
  const results = () =>
    page.evaluate(() => ({
      finding: document.querySelector('.finding[aria-expanded="true"] .problem')?.textContent ?? null,
      loupe: document.querySelector('.lens-area') !== null,
      backgrounds: document.querySelector<HTMLInputElement>('.toolbar [type="checkbox"]')!.checked,
      cleared: document.querySelector('.cleared') !== null,
    }));
  const untouched = { finding: null, loupe: false, backgrounds: true, cleared: false };
  const patchReady = () => expect(page.getByRole('region', { name: 'Print patch' }).locator('pre')).toBeVisible();
  const pressAll = async () => {
    for (const key of ['j', 'j', 'k', 'l', 'b', 'p']) await page.keyboard.press(key);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };

  await open(page, demo);
  await patchReady();
  await expect(toggle).toBeChecked();
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).not.toBeChecked();
  await pressAll();
  expect(await results()).toEqual(untouched);

  await page.reload();
  await ready(page);
  await patchReady();
  await expect(toggle).not.toBeChecked();
  await pressAll();
  expect(await results()).toEqual(untouched);

  await page.getByRole('button', { name: 'Loupe' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.lens-area')).toHaveCount(0);

  await toggle.focus();
  await page.keyboard.press('Space');
  await pressAll();
  await expect.poll(results).toEqual({ finding: 'Page 3 is blank', loupe: true, backgrounds: false, cleared: true });

  await page.reload();
  await expect(toggle).toBeChecked();
});

test('no step is lost when j is pressed faster than the screen repaints', async ({ page, demo }) => {
  await open(page, demo);
  await page.evaluate(async () => {
    for (let press = 0; press < 3; press++) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
      await new Promise((done) => setTimeout(done));
    }
  });
  await expect(page.locator('.finding').nth(2)).toHaveAttribute('aria-expanded', 'true');
});

test('names the document in the tab and announces results and copying', async ({ page, demo, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, demo);
  await expect(page).toHaveTitle('Invoice, printloupe');
  await expect(page.getByRole('status').filter({ hasText: '2 errors, 2 warnings' })).toBeVisible();
  await page.getByRole('button', { name: 'Copy CSS' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied' })).toBeAttached();
});

test('reflows on a 320px screen, as at high zoom', async ({ page, demo }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const sample of ['Invoice', 'Analytics report']) {
    await open(page, demo, sample);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }
});

test('fits a phone, with targets large enough to tap', async ({ browser, demo }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await open(page, demo);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const small = await page.locator('button:visible:not(.mark), a:visible, select:visible, label:visible').evaluateAll((nodes) =>
    nodes.filter((node) => node.getBoundingClientRect().height < 44).map((node) => node.outerHTML.slice(0, 90)),
  );
  expect(small).toEqual([]);

  const width = () => page.locator('.sheet').first().evaluate((node) => node.getBoundingClientRect().width);
  const fitted = await width();
  expect(fitted).toBeGreaterThan(300);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(width).toBeGreaterThan(fitted);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(width).toBeLessThan(fitted * 1.05);

  await expect(page.getByRole('region', { name: 'Print patch' }).locator('pre')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('checkbox', { name: 'Single-key shortcuts' }).uncheck();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await context.close();
});

test.describe('a local file', () => {
  const page1 = '<!doctype html><html lang="en"><title>t</title><p>One</p>';

  test('is rendered again when it changes', async ({ page }) => {
    const folder = await mkdtemp(join(tmpdir(), 'printloupe-watch-'));
    const file = join(folder, 'live.html');
    await writeFile(file, page1);
    const cli = await startCli(['inspect', file, '--watch']);
    await open(page, cli.url);
    await expect(sheets(page)).toHaveCount(1);
    await writeFile(file, `${page1}<p style="break-before:page">Two</p>`.repeat(1) + '<p>x</p>'.repeat(20));
    await expect(sheets(page)).toHaveCount(2);
    await cli.stop();
    await expect(page.getByRole('alert')).toContainText('printloupe has stopped');
  });

  test('names each paper on its download', async ({ page }) => {
    const folder = await mkdtemp(join(tmpdir(), 'printloupe-papers-'));
    await writeFile(join(folder, 'a.html'), page1);
    const cli = await startCli(['inspect', join(folder, 'a.html'), '--paper', 'letter,legal']);
    await open(page, cli.url);
    await expect(page.getByRole('link')).toHaveText(['Download US Letter PDF', 'Download US Legal PDF']);
    await cli.stop();
  });

  test('is shown again, with working sheets, after printloupe restarts', async ({ page }) => {
    const folder = await mkdtemp(join(tmpdir(), 'printloupe-restart-'));
    const file = join(folder, 'a.html');
    await writeFile(file, page1);
    const first = await startCli(['inspect', file]);
    await open(page, first.url);
    await expect(sheets(page)).toHaveCount(1);
    const before = await sheets(page).getAttribute('src');
    await first.stop();
    await expect(page.getByRole('alert')).toContainText('printloupe has stopped');
    const second = await startCli(['inspect', file], { port: Number(new URL(first.url).port) });
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(sheets(page)).not.toHaveAttribute('src', before!);
    await page.getByRole('checkbox', { name: 'Background graphics', exact: true }).uncheck();
    await expect.poll(() => sheets(page).evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBeGreaterThan(0);
    await second.stop();
  });

  test('renders again when its sheets have been dropped by the server', async ({ page }) => {
    const folder = await mkdtemp(join(tmpdir(), 'printloupe-expired-'));
    await writeFile(join(folder, 'a.html'), page1);
    const cli = await startCli(['inspect', join(folder, 'a.html')]);
    let expired = 0;
    await page.route('**/api/render/**', (route) => (expired++ === 0 ? route.fulfill({ status: 404, json: { error: 'Expired.' } }) : route.continue()));
    await open(page, cli.url);
    await expect.poll(() => sheets(page).evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBeGreaterThan(0);
    await cli.stop();
  });

  test('says when the patch hides something that should print', async ({ page }) => {
    const folder = await mkdtemp(join(tmpdir(), 'printloupe-hidden-'));
    const css = '.page{display:flex}.main{flex:1;container-type:inline-size}@container (min-width:600px){.total{display:none}}';
    const body = '<div class="page"><nav class="side" style="width:300px">Menu</nav><div class="main"><p class="total">TOTAL 900</p><p>x</p></div></div>';
    await writeFile(join(folder, 'a.html'), `<!doctype html><html lang="en"><title>t</title><style>${css}</style>${body}`);
    const cli = await startCli(['inspect', join(folder, 'a.html')]);
    await open(page, cli.url);
    const patch = page.getByRole('region', { name: 'Print patch' });
    await expect(patch.getByRole('alert')).toContainText('This patch hides content that printed before: .total');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await patch.getByRole('checkbox', { name: /Navigation is printed/ }).uncheck();
    await ready(page);
    await expect(patch.getByRole('alert')).toHaveCount(0);
    await cli.stop();
  });

  test('says when the patch leaves text or graphics hard to read', async ({ page }) => {
    const folder = await mkdtemp(join(tmpdir(), 'printloupe-unreadable-'));
    const css = '.art{position:absolute;inset:0;height:1000px;background:#111}.over{position:relative;color:#fff}';
    await writeFile(join(folder, 'a.html'), `<!doctype html><html lang="en"><title>t</title><style>${css}</style><div class="art"></div><p class="over">TOTAL 900</p>`);
    const cli = await startCli(['inspect', join(folder, 'a.html')]);
    await open(page, cli.url);
    const patch = page.getByRole('region', { name: 'Print patch' });
    await expect(patch.getByRole('alert')).toContainText('This patch leaves text or graphics hard to read: .over');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await patch.getByRole('checkbox', { name: /Large dark surface/ }).uncheck();
    await ready(page);
    await expect(patch.getByRole('alert')).toHaveCount(0);
    await cli.stop();
  });

  test('that cannot be loaded shows the reason and recovers', async ({ page }) => {
    const folder = await mkdtemp(join(tmpdir(), 'printloupe-error-'));
    const file = join(folder, 'page.html');
    await writeFile(file, page1);
    const cli = await startCli(['inspect', file]);
    await rename(file, `${file}.bak`);
    await page.goto(cli.url);
    await expect(page.getByRole('alert')).toContainText('ERR_FILE_NOT_FOUND');
    await rename(`${file}.bak`, file);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(sheets(page)).toHaveCount(1);
    await cli.stop();
  });
});

for (const width of [1280, 1366]) {
  test(`the toolbar stays on one row on a ${width}px screen`, async ({ page, demo }) => {
    await page.setViewportSize({ width, height: 768 });
    await open(page, demo);
    const toolbar = await page.getByRole('region', { name: 'Page setup and view' }).boundingBox();
    expect(toolbar!.height).toBeLessThan(60);
  });
}
