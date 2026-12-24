const RADIUS = 6_371_008.8,
  RAD = Math.PI / 180;
/** Flat map around one point. Good to a few centimetres across a ski area. */
export function localMap(lat0: number, lon0: number) {
  const k = Math.cos(lat0 * RAD);
  return {
    toXY: (lat: number, lon: number): [number, number] => {
      // The short way round, also across the date line.
      const d = ((((lon - lon0 + 180) % 360) + 360) % 360) - 180;
      return [d * RAD * RADIUS * k, (lat - lat0) * RAD * RADIUS];
    },
    toLatLon: (x: number, y: number): [number, number] => {
      const lon = lon0 + x / (RAD * RADIUS * k);
      return [
        lat0 + y / (RAD * RADIUS),
        ((((lon + 180) % 360) + 360) % 360) - 180,
      ];
    },
  };
}
/** Standard atmosphere. Only differences matter here. */
export const altitudeOf = (hPa: number) =>
  44_330.77 * (1 - (hPa / 1013.25) ** 0.190263);
export const pressureAt = (altitudeM: number) =>
  1013.25 * (1 - altitudeM / 44_330.77) ** (1 / 0.190263);
