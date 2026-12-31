import { expect, test } from 'vitest';
import { withoutFolders } from '../../src/core/errors.js';

test.each([
  ["EISDIR: illegal operation, open 'C:\\Users\\Jo Smith\\out\\report.html'\n    at async open (node:fs)", "EISDIR: illegal operation, open 'report.html'"],
  ["ENOENT: no such file, open '/home/jo/my files/a.html'", "ENOENT: no such file, open 'a.html'"],
  ['page.evaluate: TypeError at file:///C:/Users/jo/app/dist/capture.js:12:3', 'page.evaluate: TypeError at capture.js:12:3'],
  ['Cannot find module /home/jo/app/node_modules/x/index.js', 'Cannot find module index.js'],
  ['Could not reach http://localhost:3000/invoices/42 and/or 1/2 of it', 'Could not reach http://localhost:3000/invoices/42 and/or 1/2 of it'],
])('an unexpected error keeps its first line and loses its folders: %s', (message, shown) => {
  expect(withoutFolders(message)).toBe(shown);
});
