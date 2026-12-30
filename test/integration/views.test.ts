import { afterAll, beforeAll, expect, test } from 'vitest';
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
