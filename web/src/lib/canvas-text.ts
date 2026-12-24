// Text that has to stay inside its column on a drawn share image (My Stats' recap and game images, AppStats.tsx).
// A label that's too wide for its column goes onto two lines, broken at the space that leaves the shorter longest
// line, and only then gets smaller. Found in the 2026-12-23 sweep: "Best win streak" is 218 to 349 px wide at 24 px in
// 18 of the 22 languages ("Leghosszabb győzelmi sorozat"), over the next tile in a 216 px column.

/** The lines a label is drawn on: itself when it fits, else the two halves (at a space) whose longer one is shortest. */
export function labelLines(text: string, width: (s: string) => number, max: number): string[] {
  if (width(text) <= max) return [text];
  const words = text.split(" ").filter(Boolean);
  if (words.length < 2) return [text];
  let best: string[] = [text];
  let top = Infinity;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const w = Math.max(...lines.map(width));
    if (w < top) [top, best] = [w, lines];
  }
  return best;
}

type Ctx = Pick<CanvasRenderingContext2D, "font" | "measureText" | "fillText">;

/** Draws `text` at (x, y) within `max` px: on two lines when needed (`two` false keeps one), then smaller down to
 *  `min` px. Returns how far below y the last line sits. */
export function fitText(g: Ctx, text: string, x: number, y: number, max: number, o: { weight: number; size: number; font: string; min?: number; two?: boolean }): number {
  const set = (px: number) => (g.font = `${o.weight} ${px}px ${o.font}`);
  const width = (s: string) => g.measureText(s).width;
  let px = o.size;
  set(px);
  const lines = o.two === false ? [text] : labelLines(text, width, max);
  while (px > (o.min ?? 12) && Math.max(...lines.map(width)) > max) set(--px);
  const step = Math.round(px * 1.2);
  lines.forEach((l, i) => g.fillText(l, x, y + i * step));
  return (lines.length - 1) * step;
}
