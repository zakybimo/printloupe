import { useRef, useState } from 'preact/hooks';

const MAGNIFICATION = 3;
const DIAMETER = 230;
const STEPS: Record<string, [x: number, y: number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

interface Props {
  page: number;
  image: string;
  widthMm: number;
  heightMm: number;
}

/** A magnifier over one sheet. Position is in millimetres, the unit people measure paper in. */
export function Lens({ page, image, widthMm, heightMm }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);

  const follow = (event: PointerEvent) => {
    const box = area.current!.getBoundingClientRect();
    setAt({ x: ((event.clientX - box.left) / box.width) * widthMm, y: ((event.clientY - box.top) / box.height) * heightMm });
  };
  const move = (event: KeyboardEvent) => {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const distance = event.shiftKey ? 10 : 2;
    const from = at ?? { x: widthMm / 2, y: heightMm / 2 };
    setAt({
      x: Math.min(widthMm, Math.max(0, from.x + step[0] * distance)),
      y: Math.min(heightMm, Math.max(0, from.y + step[1] * distance)),
    });
  };

  const width = area.current?.clientWidth ?? 0;
  const height = area.current?.clientHeight ?? 0;
  const left = at ? (at.x / widthMm) * width : 0;
  const top = at ? (at.y / heightMm) * height : 0;
  return (
    <div
      ref={area}
      class="lens-area"
      role="group"
      aria-label={`Loupe over page ${page}`}
      tabIndex={0}
      onPointerMove={follow}
      onPointerDown={follow}
      onPointerLeave={() => setAt(null)}
      onFocus={() => setAt((now) => now ?? { x: widthMm / 2, y: heightMm / 2 })}
      onBlur={() => setAt(null)}
      onKeyDown={move}
    >
      {at && (
        <div class="lens" data-testid="lens" style={{ left: `${left}px`, top: `${top}px`, width: `${DIAMETER}px`, height: `${DIAMETER}px` }}>
          <div
            class="lens-glass"
            style={{
              backgroundImage: `url("${image}")`,
              backgroundSize: `${width * MAGNIFICATION}px ${height * MAGNIFICATION}px`,
              backgroundPosition: `${DIAMETER / 2 - left * MAGNIFICATION}px ${DIAMETER / 2 - top * MAGNIFICATION}px`,
            }}
          />
          <p class="lens-readout" data-testid="lens-readout" role="status">
            {millimetres(at.x)} mm from left, {millimetres(at.y)} mm from top
          </p>
        </div>
      )}
    </div>
  );
}

const millimetres = (value: number) => String(Math.round(value * 10) / 10);
