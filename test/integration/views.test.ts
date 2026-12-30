import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { resolveTarget } from '../../src/core/target.js';
import { SAMPLES } from '../../src/samples.js';
import { Views } from '../../src/server/views.js';
import { Session } from '../../src/session.js';

let session: Session;
beforeAll(async () => {
  session = await Session.start();
});
afterAll(() => session.close());

test('a cached view is rendered again once its sheets have been dropped', async () => {
  const views = new Views(session, () => {}, 2);
  const [document] = SAMPLES;
  const first = await views.view(document!, { papers: ['a4'] });
  expect((await views.view(document!, { papers: ['a4'] })).id).toBe(first.id);
  await views.view(document!, { papers: ['letter'] });
  await views.view(document!, { papers: ['legal'] });
  expect(views.find(first.id)).toBeUndefined();

  const again = await views.view(document!, { papers: ['a4'] });
  expect(again.id).not.toBe(first.id);
  expect(views.find(again.id)).toBeDefined();
});

test('dropping sheets also lets go of the audit behind them', async () => {
  const views = new Views(session, () => {}, 2);
  for (const papers of [['a4'], ['letter'], ['legal'], ['thermal']] as const) await views.view(SAMPLES[1]!, { papers: [...papers] });
  expect(views['pending'].size).toBe(2);
});

test('a view in use outlives older ones', async () => {
  const views = new Views(session, () => {}, 2);
  const [document] = SAMPLES;
  const a4 = await views.view(document!, { papers: ['a4'] });
  await views.view(document!, { papers: ['letter'] });
  await views.view(document!, { papers: ['a4'] });
  await views.view(document!, { papers: ['legal'] });
  expect(views.find(a4.id)).toBeDefined();
});

test('leaving out one fix keeps the others complete on every paper', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'printloupe-views-')), 'a.html');
  const css = 'body{margin:0}.box{width:900px}@media (max-width:500px){.box{white-space:nowrap}}.badge{background:#036;color:#fff;padding:10px;display:inline-block}';
  await writeFile(file, `<!doctype html><title>t</title><style>${css}</style><div class="box">${'word '.repeat(30)}</div><span class="badge">PAID</span>`);
  const document = { slug: 'a', title: 'a', summary: '', target: resolveTarget(file) };
  const { css: patch, papers } = await new Views(session, () => {}).preview(document, { papers: ['a4', 'thermal'] }, ['background-loss:.badge']);
  expect(patch).toContain('white-space: normal');
  expect(papers.flatMap(({ findings }) => findings.map(({ id }) => id))).toEqual(['background-loss:.badge', 'background-loss:.badge']);
});
