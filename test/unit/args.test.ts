import { describe, expect, test } from 'vitest';
import { parseCli } from '../../src/cli/args.js';

describe('parseCli', () => {
  test('a bare target means inspect', () => {
    expect(parseCli(['invoice.html'])).toMatchObject({ command: 'inspect', target: 'invoice.html', papers: ['a4'], watch: false, open: false, port: null });
    expect(parseCli(['inspect', 'invoice.html', '--watch', '--port', '5000', '--open'])).toMatchObject({ watch: true, port: 5000, open: true });
  });

  test('check collects audit options', () => {
    expect(parseCli(['check', 'a.html', '--paper', 'a4,letter', '--landscape', '--margins', 'none', '--fail-on', 'warn', '--html', 'r.html', '--pdf', 'o.pdf'])).toMatchObject({
      command: 'check', papers: ['a4', 'letter'], orientation: 'landscape', margins: 'none', failOn: 'warn', format: 'text', html: 'r.html', pdf: 'o.pdf',
    });
    expect(parseCli(['check', 'a.html'])).toMatchObject({ failOn: 'error', format: 'text', html: null, pdf: null });
  });

  test('demo opens a browser unless told not to', () => {
    expect(parseCli(['demo'])).toMatchObject({ command: 'demo', open: true });
    expect(parseCli(['demo', '--no-open'])).toMatchObject({ open: false });
  });

  test('mcp stays in the working folder and on this computer unless told otherwise', () => {
    expect(parseCli(['mcp'])).toEqual({ command: 'mcp', root: '.', remote: false, browser: undefined, sandbox: undefined });
    expect(parseCli(['mcp', '--root', 'site', '--allow-remote'])).toMatchObject({ root: 'site', remote: true });
    expect(parseCli(['mcp', '--help'])).toEqual({ command: 'help', topic: 'mcp' });
  });

  test('the sandbox is only given up when asked', () => {
    for (const argv of [['a.html'], ['check', 'a.html'], ['demo'], ['mcp']]) {
      expect(parseCli(argv)).toMatchObject({ sandbox: undefined });
      expect(parseCli([...argv, '--no-sandbox'])).toMatchObject({ sandbox: false });
    }
  });

  test('help and version', () => {
    expect(parseCli([])).toEqual({ command: 'help', topic: null });
    expect(parseCli(['check', '--help'])).toEqual({ command: 'help', topic: 'check' });
    expect(parseCli(['-v'])).toEqual({ command: 'version' });
  });

  test.each([
    [['check'], 'check needs a URL or an HTML file'],
    [['check', 'a.html', 'b.html'], 'one target at a time'],
    [['check', 'a.html', '--json', '--markdown'], 'Pick one of --json and --markdown'],
    [['check', 'a.html', '--fail-on', 'info'], 'Use --fail-on error or --fail-on warn'],
    [['check', 'a.html', '--watch'], '--watch'],
    [['a.html', '--port', 'abc'], '--port needs a number from 0 to 65535'],
    [['a.html', '--port', '70000'], '--port needs a number'],
    [['a.html', '--colour'], '--colour'],
    [['demo', 'a.html'], 'demo takes no target'],
    [['mcp', 'a.html'], 'mcp takes no target'],
  ])('%j is refused', (argv, message) => {
    expect(() => parseCli(argv)).toThrow(message);
  });
});
