import type { Ride, RideLabel } from "./schema";

/** Identifies the video alignment in use; null without one. It depends only on
 * the video and its marks, so undoing a change brings the same value back.
 * Not a security hash (cyrb53). */
export function alignmentId(ride: Pick<Ride, "video">): string | null {
  if (!ride.video?.sync.length) return null;
  const { fileName, durationUs, sync } = ride.video,
    text = JSON.stringify([
      fileName,
      durationUs,
      ...sync
        .map((p) => [p.event, p.knock, p.referenceUs, p.targetUs].join())
        .sort(),
    ]);
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0))
    .toString(16)
    .padStart(14, "0");
}
/** Labels made or confirmed with another alignment. They are never moved: only
 * a person knows whether they followed the picture or the curve. */
export function labelsToReview(ride: Ride): RideLabel[] {
  const current = alignmentId(ride);
  return ride.labels.filter((l) => l.alignment !== current);
}
