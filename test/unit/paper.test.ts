import { describe, expect, test } from 'vitest';
import { parseMargins, parsePapers, resolveSetup } from '../../src/core/paper.js';

describe('resolveSetup', () => {
  test('A4 with default margins leaves a 190 x 277 mm printable box', () => {
    const setup = resolveSetup({ paper: 'a4' });
    expect(setup).toMatchObject({ orientation: 'portrait', margins: 'default', widthMm: 210, heightMm: 297, marginMm: 10 });
  });

  test('landscape swaps the sheet dimensions', () => {
    const setup = resolveSetup({ paper: 'letter', orientation: 'landscape' });
    expect([setup.widthMm, setup.heightMm]).toEqual([279.4, 215.9]);
  });

  test('a thermal roll has no landscape', () => {
    const setup = resolveSetup({ paper: 'thermal', orientation: 'landscape' });
    expect(setup).toMatchObject({ orientation: 'portrait', widthMm: 80, heightMm: 200 });
  });

  test('thermal default margins fit a narrow roll', () => {
    expect(resolveSetup({ paper: 'thermal' }).marginMm).toBe(4);
  });
});

describe('parsePapers', () => {
  test('accepts a comma separated list, ignoring case, spaces and repeats', () => {
    expect(parsePapers('A4, letter,a4')).toEqual(['a4', 'letter']);
  });

  test('names the bad value and the valid ones', () => {
    expect(() => parsePapers('a4,a5')).toThrow('Unknown paper "a5". Use a4, letter, legal or thermal.');
  });

  test('rejects an empty list', () => {
    expect(() => parsePapers(' , ')).toThrow('Name at least one paper');
  });
});

test('parseMargins names the bad value', () => {
  expect(parseMargins('Wide')).toBe('wide');
  expect(() => parseMargins('huge')).toThrow('Unknown margins "huge". Use none, narrow, default or wide.');
});
