import type { Severity } from '../../src/core/types.js';
import type { ListedFinding } from './findings.js';

const WORDS: Record<Severity, string> = { error: 'Error', warn: 'Warning', info: 'Info' };

interface Props {
  findings: ListedFinding[];
  selected: string | null;
  onSelect(id: string | null): void;
}

export function FindingsPanel({ findings, selected, onSelect }: Props) {
  const open = findings.filter(({ cleared }) => !cleared);
  return (
    <section aria-label="Findings">
      <div role="status">
        <h2>{heading(open)}</h2>
      </div>
      {findings.length === 0 && <p class="quiet">Pages break cleanly, nothing is cut off, and no interface elements reach the paper.</p>}
      <ol class="findings">
        {findings.map((finding, index) => {
          const expanded = selected === finding.id;
          return (
            <li key={finding.id}>
              <button type="button" class={finding.cleared ? 'finding cleared' : 'finding'} aria-expanded={expanded} onClick={() => onSelect(expanded ? null : finding.id)}>
                <Glyph severity={finding.severity} number={index + 1} />
                <span class="problem">
                  {finding.message}
                  {finding.count > 1 && ` (${finding.count} elements)`}
                </span>
                <code>{finding.selector}</code>
                {finding.cleared && <span class="verdict">Cleared by the patch</span>}
              </button>
              {expanded && (
                <div class="detail">
                  <p>{finding.evidence}</p>
                  <p>{finding.advice}</p>
                  <p class="quiet">
                    {WORDS[finding.severity]}, rule {finding.rule}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Severity is a shape as well as a colour. The number matches the marker on the sheet. */
function Glyph({ severity, number }: { severity: Severity; number: number }) {
  return (
    <span class={`glyph ${severity}`}>
      <span class="hidden">{WORDS[severity]} </span>
      {number}
    </span>
  );
}

function heading(open: ListedFinding[]): string {
  if (open.length === 0) return 'No print problems found';
  const count = (severity: Severity, noun: string) => {
    const total = open.filter((finding) => finding.severity === severity).length;
    return total === 0 ? [] : [`${total} ${noun}${total === 1 ? '' : 's'}`];
  };
  const parts = [...count('error', 'error'), ...count('warn', 'warning')];
  return parts.length > 0 ? parts.join(', ') : `${open.length} for information`;
}
