import { useEffect, useState } from 'preact/hooks';
import type { Preview, View } from '../../src/core/api.js';

const NAMES = { a4: 'A4', letter: 'US Letter', legal: 'US Legal', thermal: 'Thermal 80mm' };

interface Props {
  base: View;
  preview: Preview;
  previewing: boolean;
  onPreviewing(on: boolean): void;
  /** Fixes the user left out. */
  skipped: string[];
  onSkipped(ids: string[]): void;
}

export function PatchPanel({ base, preview, previewing, onPreviewing, skipped, onSkipped }: Props) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  useEffect(() => setCopied('idle'), [preview.css]);

  const copy = () =>
    navigator.clipboard.writeText(preview.css).then(
      () => setCopied('done'),
      () => setCopied('failed'),
    );

  return (
    <section class="patch" aria-label="Print patch">
      <h2>Print patch</h2>
      <label class="field">
        <input type="checkbox" checked={previewing} onChange={(event) => onPreviewing(event.currentTarget.checked)} />
        Preview with patch
      </label>
      <ul class="counts">
        {base.papers.map(({ setup, sheets }, index) => (
          <li key={setup.paper}>
            {NAMES[setup.paper]}: {sheets.length} {sheets.length === 1 ? 'page' : 'pages'} before, {preview.papers[index]?.sheets.length ?? sheets.length} after
          </li>
        ))}
      </ul>
      <fieldset class="fixes">
        <legend>Included fixes</legend>
        {preview.fixes.map(({ id, message, selector }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={!skipped.includes(id)}
              onChange={(event) => onSkipped(event.currentTarget.checked ? skipped.filter((other) => other !== id) : [...skipped, id])}
            />
            <span>
              {message} <code>{selector}</code>
            </span>
          </label>
        ))}
      </fieldset>
      {preview.css ? (
        <>
          <pre tabIndex={0} aria-label="Patch CSS">
            {preview.css}
          </pre>
          <button type="button" class="strong" onClick={copy}>
            {copied === 'done' ? 'Copied' : 'Copy CSS'}
          </button>
          <span class="hidden" role="status">
            {copied === 'done' && 'Copied the CSS'}
          </span>
          {copied === 'failed' && <p role="alert">The browser blocked the clipboard. Select the CSS above and copy it.</p>}
        </>
      ) : (
        <p class="quiet">Include at least one fix to build a patch.</p>
      )}
    </section>
  );
}
