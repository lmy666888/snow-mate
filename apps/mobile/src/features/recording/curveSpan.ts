/** The part of a recording on the screen, in seconds. */
export type Span = [from: number, to: number];
/** Closer than this shows nothing new: the curves have one value a second. */
const LEAST_S = 60;
const inside = (from: number, length: number, whole: Span): Span => {
  const start = Math.min(whole[1] - length, Math.max(whole[0], from));
  return [start, start + length];
};
/** Keeps the moment under the finger on the screen. */
export function zoomed(
  span: Span,
  whole: Span,
  at: number,
  factor: number,
): Span {
  const all = whole[1] - whole[0],
    length = Math.min(
      all,
      Math.max(Math.min(LEAST_S, all), (span[1] - span[0]) * factor),
    );
  return inside(at - length / 2, length, whole);
}
export const moved = (span: Span, whole: Span, share: number): Span =>
  inside(span[0] + (span[1] - span[0]) * share, span[1] - span[0], whole);
