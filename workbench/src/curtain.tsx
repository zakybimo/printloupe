import { useRef } from 'preact/hooks';
import { steppedSplit, within } from './split.js';

interface Props {
  /** Names the sheet, for example "page 1 on A4". */
  sheet: string;
  split: number;
  onSplit(percent: number): void;
}

/** The divider between the original on the left and the patched print on the right. */
export function Curtain({ sheet, split, onSplit }: Props) {
  /** Distance from the pointer to the line, so that the line does not jump when it is picked up. */
  const grip = useRef(0);
  const drag = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = event.currentTarget.parentElement!.getBoundingClientRect();
    onSplit(within(((event.clientX - grip.current - box.left) / box.width) * 100));
  };
  const now = Math.round(split);
  return (
    <div
      class="curtain"
      role="slider"
      tabIndex={0}
      aria-label={`Divider between before and after, ${sheet}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={now}
      aria-valuetext={`${now}% before, ${100 - now}% after`}
      style={{ left: `${split}%` }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const box = event.currentTarget.getBoundingClientRect();
        grip.current = event.clientX - (box.left + box.width / 2);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={drag}
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const next = steppedSplit(split, event.key, event.shiftKey);
        if (next === null) return;
        event.preventDefault();
        onSplit(next);
      }}
    />
  );
}
