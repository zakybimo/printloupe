const KEY = 'printloupe-shortcuts';
const KEYS: [keys: string[], action: string][] = [
  [['j', 'k'], 'next and previous finding'],
  [['l'], 'loupe'],
  [['b'], 'background graphics'],
  [['g'], 'grayscale'],
  [['c'], 'compare before and after'],
  [['p'], 'patched sheets'],
];

export const shortcutsEnabled = (): boolean => localStorage.getItem(KEY) !== 'off';

export function storeShortcuts(on: boolean): void {
  localStorage.setItem(KEY, on ? 'on' : 'off');
}

/** Speech input can trigger single letters by accident, so there has to be a way to turn them off. */
export function ShortcutsPanel({ enabled, onEnabled }: { enabled: boolean; onEnabled(on: boolean): void }) {
  return (
    <section class="shortcuts" aria-label="Shortcuts">
      <label class="field">
        <input type="checkbox" checked={enabled} onChange={(event) => onEnabled(event.currentTarget.checked)} />
        Single-key shortcuts
      </label>
      {enabled && (
        <ul class="quiet">
          {KEYS.map(([keys, action]) => (
            <li key={action}>
              <span>
                {keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </span>
              {action}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
