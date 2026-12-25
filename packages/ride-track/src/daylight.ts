/** Which light suits the time of a ride. Works without the network. */
export type Look = "dawn" | "sunset" | "night";
const RAD = Math.PI / 180;
/** Height of the sun above the horizon in degrees, good to about half a degree.
 * After NOAA's public solar equations. `rising` is true before solar noon. */
export function sunAt(epochMs: number, lat: number, lon: number) {
  const days = epochMs / 86_400_000 - 10_957.5,
    mean = (280.46 + 0.9856474 * days) * RAD,
    g = (357.528 + 0.9856003 * days) * RAD,
    ecliptic = mean + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD,
    tilt = (23.439 - 4e-7 * days) * RAD,
    up = Math.asin(Math.sin(tilt) * Math.sin(ecliptic)),
    right = Math.atan2(Math.cos(tilt) * Math.sin(ecliptic), Math.cos(ecliptic)),
    sidereal = (280.46062 + 360.98564737 * days + lon) * RAD,
    hour = Math.atan2(Math.sin(sidereal - right), Math.cos(sidereal - right));
  return {
    degrees:
      Math.asin(
        Math.sin(lat * RAD) * Math.sin(up) +
          Math.cos(lat * RAD) * Math.cos(up) * Math.cos(hour),
      ) / RAD,
    rising: hour < 0,
  };
}
/** Below this the snow is dark: the end of civil twilight, a little early. */
const DARK_DEG = -5,
  /** About the last hour and a half before sunset in the mountains. */
  LOW_DEG = 12;
/**
 * Daylight gives dawn, the time around sunset gives sunset, darkness gives
 * night. The sun's height at the place decides, so no time zone or season can
 * mislead it. In deep winter the sun stays low, so sunset also needs the
 * afternoon. Without a place the phone's own clock decides.
 */
export function lookFor(ride: {
  /** Real time in ms since 1970, or null when it is not known. */
  epochMs: number | null;
  place: { lat: number; lon: number } | null;
  /** What the phone's clock showed during the ride, in minutes since midnight. */
  phoneMinutes: number | null;
}): Look | null {
  const { epochMs, place, phoneMinutes } = ride;
  if (epochMs !== null && place) {
    const { degrees, rising } = sunAt(epochMs, place.lat, place.lon);
    if (degrees < DARK_DEG) return "night";
    if (rising) return "dawn";
    // How far the sun has come down since noon tells a low winter sun from evening.
    const later = sunAt(epochMs + 100 * 60_000, place.lat, place.lon).degrees;
    return degrees < LOW_DEG && later < 0 ? "sunset" : "dawn";
  }
  if (phoneMinutes === null) return null;
  const hour = phoneMinutes / 60;
  return hour < 6 || hour >= 18 ? "night" : hour >= 15.5 ? "sunset" : "dawn";
}
