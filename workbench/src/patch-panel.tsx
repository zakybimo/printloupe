import { useEffect, useRef, useState } from 'preact/hooks';
import { LARGEST_CSS, type Preview, type View } from '../../src/core/api.js';
import { averageInk } from '../../src/core/ink.js';
import { PAPERS } from '../../src/core/paper.js';
import type { LostContent } from '../../src/core/types.js';

export type Proof = 'original' | 'compare' | 'patched';

const PROOFS: { proof: Proof; label: string; key?: string }[] = [
  { proof: 'original', label: 'Original' },
  { proof: 'compare', label: 'Compare', key: 'C' },
  { proof: 'patched', label: 'Patched', key: 'P' },
];

interface Props {
  base: View;
  /** Null while the patch is built and printed. */
  preview: Preview | null;
  proof: Proof;
  onProof(proof: Proof): void;
  backgrounds: boolean;
  shortcuts: boolean;
  /** Fixes the user left out. */
  skipped: string[];
  onSkipped(ids: string[]): void;
  /** CSS in the editor that differs from what was printed. */
  draft: string | null;
  onDraft(css: string | null): void;
  /** CSS written by hand that takes the place of the generated patch. */
  custom: string | null;
  onApply(css: string): void;
  onReset(): void;
}

export function PatchPanel({ base, preview, proof, onProof, backgrounds, shortcuts, skipped, onSkipped, draft, onDraft, custom, onApply, onReset }: Props) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const printed = custom ?? preview?.css ?? '';
  const css = draft ?? printed;
  useEffect(() => setCopied('idle'), [css]);

  const fixes = preview?.fixes ?? [];
  const hasFixes = fixes.length > 0 || base.papers.some(({ findings }) => findings.some(({ fix }) => fix)) || base.crossPaper.some(({ fix }) => fix);
  const byHand = custom !== null || !hasFixes;
  const usable = Boolean(preview?.css.trim());
  const tooLarge = new TextEncoder().encode(css).length > LARGEST_CSS;
  const canApply = draft !== null && draft.trim() !== '' && !tooLarge;
  const subject = custom === null ? 'This patch' : 'This CSS';

  const apply = () => canApply && onApply(css);
  const copy = () =>
    navigator.clipboard.writeText(css).then(
      () => setCopied('done'),
      () => setCopied('failed'),
    );
  const selectors = (content: LostContent[]) => [...new Set(content.map(({ selector }) => selector))].join(', ');

  return (
    <section class="patch" aria-label="Print patch">
      <h2>{byHand ? 'Custom print CSS' : 'Print patch'}</h2>
      {!hasFixes && custom === null && <p class="quiet">No fixes were generated for this page. Write print CSS below to see what it does to the sheets.</p>}
      {hasFixes && custom !== null && <p>Your CSS is printed in place of the fixes. Change a fix, or reset, to return to the generated patch.</p>}
      {preview && hasFixes && custom === null && !usable && <p class="quiet">Include at least one fix, or write your own CSS below.</p>}
      {!preview && custom === null && hasFixes && (
        <p class="quiet" role="status">
          Building a patch and printing the page with it
        </p>
      )}
      <fieldset class="segments proofs" disabled={!usable}>
        <legend class="hidden">Proof</legend>
        {PROOFS.map(({ proof: name, label, key }) => (
          <label key={name} title={key && shortcuts ? `${label} (${key})` : undefined}>
            <input type="radio" name="proof" checked={proof === name} onChange={() => onProof(name)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {preview && usable && (
        <ul class="counts">
          {base.papers.map(({ setup, sheets }, index) => {
            const after = preview.papers[index]!.sheets;
            return (
              <li key={setup.paper}>
                {PAPERS[setup.paper].label}: {sheets.length} {sheets.length === 1 ? 'page' : 'pages'} before, {after.length} after.
                <br />
                Average ink {averageInk(sheets, backgrounds)}% before, {averageInk(after, backgrounds)}% after.
              </li>
            );
          })}
        </ul>
      )}
      {preview && preview.hidden.length > 0 && (
        <p class="loss" role="alert">
          {subject} hides content that printed before: <code>{selectors(preview.hidden)}</code>.{custom === null && ' Leave out the fix that causes it.'}
        </p>
      )}
      {preview && preview.unreadable.length > 0 && (
        <p class="loss" role="alert">
          {subject} leaves text or graphics hard to read: <code>{selectors(preview.unreadable)}</code>.{' '}
          {custom === null ? 'Give it another colour in your print styles, or leave out the fix that causes it.' : 'Give it another colour.'}
        </p>
      )}
      {fixes.length > 0 && (
        <fieldset class={custom === null ? 'fixes' : 'fixes unused'}>
          <legend>{custom === null ? 'Included fixes' : 'Generated fixes, not in use'}</legend>
          {fixes.map(({ id, message, selector }) => (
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
      )}
      <label class="field" for="print-css">
        Print CSS
      </label>
      <textarea
        id="print-css"
        ref={editor}
        value={css}
        spellcheck={false}
        autocomplete="off"
        autocapitalize="off"
        rows={14}
        placeholder={hasFixes ? undefined : '@media print {\n  h2 { break-before: page }\n}'}
        aria-describedby="print-css-state"
        onInput={(event) => onDraft(event.currentTarget.value === printed ? null : event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          apply();
        }}
      />
      <p id="print-css-state" class="quiet">
        {draft === null ? 'Edit it here to try something else. Your files are never changed.' : 'Not applied yet. Ctrl+Enter or Cmd+Enter applies it.'}
      </p>
      {tooLarge && (
        <p class="loss" role="alert">
          This CSS is larger than {LARGEST_CSS / 1024} KB, so it cannot be applied.
        </p>
      )}
      <div class="commands">
        {/* Not "disabled", which would drop the keyboard focus once the CSS is applied. */}
        <button type="button" class="strong" aria-disabled={!canApply} onClick={apply}>
          Apply CSS
        </button>
        <button type="button" class="secondary" onClick={copy} disabled={css === ''}>
          {copied === 'done' ? 'Copied' : 'Copy CSS'}
        </button>
        {(draft !== null || custom !== null) && (
          <button
            type="button"
            class="plain"
            onClick={() => {
              onReset();
              editor.current!.focus();
            }}
          >
            Reset
          </button>
        )}
      </div>
      <span class="hidden" role="status">
        {copied === 'done' && 'Copied the CSS'}
      </span>
      {copied === 'failed' && <p role="alert">The browser blocked the clipboard. Select the CSS above and copy it.</p>}
    </section>
  );
}
