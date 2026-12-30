const WIDTH = 21;
const HEIGHT = 17;

/** How far right, in pixels, each mark's number has to move so that no two numbers overlap. */
export function labelShifts(corners: { x: number; y: number }[], pxPerPt: number): number[] {
  const placed: { left: number; top: number }[] = [];
  return corners.map(({ x, y }) => {
    const start = x * pxPerPt;
    const top = y * pxPerPt;
    let left = start;
    const row = placed.filter((label) => Math.abs(label.top - top) < HEIGHT).sort((a, b) => a.left - b.left);
    for (const label of row) if (Math.abs(label.left - left) < WIDTH) left = label.left + WIDTH;
    placed.push({ left, top });
    return left - start;
  });
}
