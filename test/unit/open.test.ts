import { expect, test } from 'vitest';
import { openCommand } from '../../src/cli/open.js';

const URL = 'http://127.0.0.1:4747/';

test('Windows gets the system cmd.exe by its full path, so one in the current folder is never run', () => {
  expect(openCommand(URL, 'win32', { SystemRoot: 'D:\\Windows' })).toEqual(['D:\\Windows\\System32\\cmd.exe', '/d', '/c', 'start', '""', URL]);
  expect(openCommand(URL, 'win32', {})[0]).toBe('C:\\Windows\\System32\\cmd.exe');
});

test('macOS and Linux use their own openers', () => {
  expect(openCommand(URL, 'darwin', {})).toEqual(['open', URL]);
  expect(openCommand(URL, 'linux', {})).toEqual(['xdg-open', URL]);
});
