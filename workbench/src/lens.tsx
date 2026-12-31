import { useLayoutEffect, useRef, useState } from 'preact/hooks';

const MAGNIFICATION = 3;
const DIAMETER = 230;
const RIM = 5;
const CENTRE = DIAMETER / 2 - RIM;
const STEPS: Record<string, [x: number, y: number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** One print under the glass. Its size is a share of the area the loupe moves over. */
export interface LensLayer {
  image: string;
  width: number;
  height: number;
}

interface Props {
  page: number;
  /** One print, or the prints on the left and on the right of the divider. Null is a page that one of them does not have. */
  layers: (LensLayer | null)[];
  /** Position of the divider in percent. */
  split?: number;
  widthMm: number;
  heightMm: number;
}

/** A magnifier over one sheet. Position is in millimetres, the unit people measure paper in. */
export function Lens({ page, layers, split = 100, widthMm, heightMm }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const place = (x: number, y: number) => setAt({ x: Math.min(widthMm, Math.max(0, x)), y: Math.min(heightMm, Math.max(0, y)) });

  // On the whole sheet, because the divider lies on top of this area. Before the first paint, so no movement is missed.
  useLayoutEffect(() => {
    const sheet = area.current!.parentElement!;
    const follow = (event: PointerEvent) => {
      const box = area.current!.getBoundingClientRect();
      place(((event.clientX - box.left) / box.width) * widthMm, ((event.clientY - box.top) / box.height) * heightMm);
    };
    const leave = () => setAt(null);
    sheet.addEventListener('pointermove', follow);
    sheet.addEventListener('pointerdown', follow);
    sheet.addEventListener('pointerleave', leave);
    return () => {
      sheet.removeEventListener('pointermove', follow);
      sheet.removeEventListener('pointerdown', follow);
      sheet.removeEventListener('pointerleave', leave);
    };
  }, [widthMm, heightMm]);

  const move = (event: KeyboardEvent) => {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const distance = event.shiftKey ? 10 : 2;
    const from = at ?? { x: widthMm / 2, y: heightMm / 2 };
    place(from.x + step[0] * distance, from.y + step[1] * distance);
  };

  const width = area.current?.clientWidth ?? 0;
  const height = area.current?.clientHeight ?? 0;
  const left = at ? (at.x / widthMm) * width : 0;
  const top = at ? (at.y / heightMm) * height : 0;
  /** Where the divider crosses the glass. */
  const cut = CENTRE + ((split / 100) * width - left) * MAGNIFICATION;
  const clips = layers.length > 1 ? [`inset(0 calc(100% - ${cut}px) 0 0)`, `inset(0 0 0 ${cut}px)`] : [];
  return (
    <div
      ref={area}
      class="lens-area"
      role="group"
      aria-label={`Loupe over page ${page}`}
      tabIndex={0}
      onFocus={() => setAt((now) => now ?? { x: widthMm / 2, y: heightMm / 2 })}
      onBlur={() => setAt(null)}
      onKeyDown={move}
    >
      {at && (
        <div class="lens" data-testid="lens" style={{ left: `${left}px`, top: `${top}px`, width: `${DIAMETER}px`, height: `${DIAMETER}px` }}>
          <div class="lens-glass">
            {layers.map(
              (layer, index) =>
                layer && (
                  <div
                    key={index}
                    class="lens-layer"
                    style={{
                      backgroundImage: `url("${layer.image}")`,
                      backgroundSize: `${width * layer.width * MAGNIFICATION}px ${height * layer.height * MAGNIFICATION}px`,
                      backgroundPosition: `${CENTRE - left * MAGNIFICATION}px ${CENTRE - top * MAGNIFICATION}px`,
                      clipPath: clips[index],
                    }}
                  />
                ),
            )}
            {layers.length > 1 && <span class="lens-cut" style={{ left: `${cut}px` }} />}
          </div>
          <p class="lens-readout" data-testid="lens-readout" role="status">
            {millimetres(at.x)} mm from left, {millimetres(at.y)} mm from top
          </p>
        </div>
      )}
    </div>
  );
}

const millimetres = (value: number) => String(Math.round(value * 10) / 10);
