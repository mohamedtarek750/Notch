/** Display domain only: no inferred units, trends, assessment or academic logic. */
export function plotPresentation(points: [number, number][]) {
  const domain = (values: number[]) => {
    const min = Math.min(...values), max = Math.max(...values);
    const pad = min === max ? Math.max(1, Math.abs(min) * .1) : 0;
    return { min: min - pad, max: max + pad };
  };
  const x = domain(points.map(p => p[0])), y = domain(points.map(p => p[1]));
  const mapX = (v: number) => 48 + 324 * (v - x.min) / (x.max - x.min);
  const mapY = (v: number) => 218 - 194 * (v - y.min) / (y.max - y.min);
  return { x, y, mapX, mapY, ticksX: [x.min, (x.min + x.max) / 2, x.max], ticksY: [y.min, (y.min + y.max) / 2, y.max] };
}
