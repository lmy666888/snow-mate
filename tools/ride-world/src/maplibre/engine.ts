/** The same clip drawn with what MapLibre itself offers: raised ground, hill
 * shading, mist, sky, lines and extruded trees. The fairest picture of it. */
import type * as MapLibre from "maplibre-gl";
import { localMap } from "@snowmate/ride-track";
import { buildGround, plantTrees } from "../ground";
import { buildRide } from "../ride";
import { STYLES } from "../looks";
import { buildView } from "../view";
import type { Camera, ClipData, Engine, Look } from "../types";
declare const maplibregl: typeof MapLibre;
async function tile(height: (lon: number, lat: number) => number, url: string) {
  const [z, x, y] = url.replace("ground://", "").split("/").map(Number) as [
      number,
      number,
      number,
    ],
    size = 256,
    n = 2 ** z * size,
    image = new ImageData(size, size);
  // Every fourth pixel is worked out, the rest lies between.
  const cells = 65,
    grid = new Float64Array(cells * cells);
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++)
      grid[j * cells + i] = height(
        ((x * size + i * 4) / n) * 360 - 180,
        (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * size + j * 4)) / n))) *
          180) /
          Math.PI,
      );
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / 4,
        v = (j + 0.5) / 4,
        a = Math.floor(u),
        b = Math.floor(v),
        g = (p: number, q: number) => grid[(b + q) * cells + a + p]!,
        f = u - a,
        h = v - b,
        value =
          (g(0, 0) * (1 - f) + g(1, 0) * f) * (1 - h) +
          (g(0, 1) * (1 - f) + g(1, 1) * f) * h +
          32_768;
      image.data.set(
        [value >> 8, value & 255, (value % 1) * 256, 255],
        (j * size + i) * 4,
      );
    }
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, "image/png"),
  );
  return blob!.arrayBuffer();
}
export function maplibreEngine(
  host: HTMLElement,
  clip: ClipData,
  ready: () => void,
): Engine {
  const ground = buildGround(clip),
    ride = buildRide(clip),
    flat = localMap(clip.lat, clip.lon),
    lonLat = (x: number, z: number): [number, number] => {
      const [lat, lon] = flat.toLatLon(x, -z);
      return [lon, lat];
    };
  maplibregl.addProtocol("ground", async ({ url }) => ({
    data: await tile((lon, lat) => {
      const [x, y] = flat.toXY(lat, lon);
      return ground.height(x, -y) + clip.baseM;
    }, url),
  }));
  const dem = {
    type: "raster-dem" as const,
    tiles: ["ground://{z}/{x}/{y}"],
    tileSize: 256,
    maxzoom: 15,
    encoding: "terrarium" as const,
  };
  const ring = (x: number, z: number, r: number, turn: number) =>
    Array.from({ length: 7 }, (_, i) =>
      lonLat(
        x + r * Math.cos(turn + (i * Math.PI) / 3),
        z + r * Math.sin(turn + (i * Math.PI) / 3),
      ),
    );
  const woods = {
    type: "FeatureCollection" as const,
    features: plantTrees(clip, ground)
      .filter((t) => t.near)
      .flatMap((t) =>
        [2.1, 1.7, 1.2, 0.7].map((r, i) => ({
          type: "Feature" as const,
          properties: {
            from: t.size * (1 + i * 1.9),
            to: t.size * (2.9 + i * 1.9),
            white: i % 2,
          },
          geometry: {
            type: "Polygon" as const,
            coordinates: [ring(t.x, t.z, r * t.size, t.turn)],
          },
        })),
      ),
  };
  const START = -8,
    path: [number, number][] = [],
    steps: { t: number; side: number }[] = [];
  for (let t = START; t <= clip.seconds + 0.01; t += 0.1) {
    const m = ride.at(t);
    path.push(lonLat(m.x, m.z));
    steps.push({ t, side: m.side });
  }
  const total = ride.way(clip.seconds) - ride.way(START),
    share = (t: number) => (ride.way(t) - ride.way(START)) / total;
  const map = new maplibregl.Map({
    container: host,
    attributionControl: false,
    interactive: false,
    center: [clip.lon, clip.lat],
    zoom: 16,
    maxZoom: 24,
    maxPitch: 89,
    centerClampedToGround: false,
    fadeDuration: 0,
    pixelRatio: Math.min(devicePixelRatio, 2),
    canvasContextAttributes: { antialias: true },
    style: {
      version: 8,
      transition: { duration: 0, delay: 0 },
      sources: {
        ground: dem,
        shade: dem,
        woods: { type: "geojson", data: woods },
        way: {
          type: "geojson",
          lineMetrics: true,
          data: {
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: path },
          },
        },
      },
      terrain: { source: "ground", exaggeration: 1 },
      layers: [
        { id: "snow", type: "background" },
        { id: "shade", type: "hillshade", source: "shade" },
        {
          id: "halo",
          type: "line",
          source: "way",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-blur": 14 },
        },
        {
          id: "way",
          type: "line",
          source: "way",
          layout: { "line-cap": "round", "line-join": "round" },
        },
        { id: "woods", type: "fill-extrusion", source: "woods" },
      ],
    },
  });
  const dot = document.createElement("div");
  dot.className = "dot";
  const rider = new maplibregl.Marker({ element: dot })
    .setLngLat([clip.lon, clip.lat])
    .addTo(map);
  const view = buildView(ride, ground);
  let look: Look = "sunset",
    mode: Camera = "third",
    calm = false,
    loaded = false,
    now = 0;
  function paint() {
    const s = STYLES[look];
    map.setPaintProperty("snow", "background-color", s.snow);
    map.setPaintProperty("shade", "hillshade-shadow-color", s.shade);
    map.setPaintProperty("shade", "hillshade-highlight-color", s.sun);
    map.setPaintProperty("shade", "hillshade-accent-color", s.bounce);
    map.setPaintProperty("shade", "hillshade-exaggeration", 1);
    map.setPaintProperty(
      "shade",
      "hillshade-illumination-direction",
      s.sunAt[0],
    );
    map.setPaintProperty("shade", "hillshade-illumination-anchor", "map");
    map.setPaintProperty("woods", "fill-extrusion-color", [
      "case",
      ["==", ["get", "white"], 1],
      s.shade,
      s.tree,
    ]);
    map.setPaintProperty("woods", "fill-extrusion-base", ["get", "from"]);
    map.setPaintProperty("woods", "fill-extrusion-height", ["get", "to"]);
    map.setLight({
      anchor: "map",
      color: s.sun,
      intensity: 0.6,
      position: [1.5, s.sunAt[0], 90 - s.sunAt[1]],
    });
    map.setSky({
      "sky-color": s.zenith,
      "horizon-color": s.horizon,
      "fog-color": s.middle,
      "sky-horizon-blend": 0.9,
      "horizon-fog-blend": 0.5,
      "fog-ground-blend": 0.6,
    });
    if (look === "night")
      map.setPaintProperty("snow", "background-color", "#5866B8");
  }
  function trail(t: number) {
    const s = STYLES[look],
      at = Math.min(0.9999, Math.max(0.0001, share(t))),
      stops: (number | string)[] = [];
    let last = -1;
    for (const step of steps) {
      const f = share(step.t);
      if (f >= at) break;
      if (f <= last) continue;
      last = f;
      stops.push(f, step.side > 0 ? s.left : s.right);
    }
    const gradient = [
      "interpolate",
      ["linear"],
      ["line-progress"],
      ...stops,
      at,
      stops.at(-1) ?? s.left,
      Math.min(1, at + 0.0001),
      "rgba(255,255,255,0)",
    ] as unknown as MapLibre.ExpressionSpecification;
    map.setPaintProperty("way", "line-gradient", gradient);
    map.setPaintProperty("halo", "line-gradient", gradient);
    map.setPaintProperty("way", "line-width", mode === "app" ? 5 : 26);
    map.setPaintProperty("halo", "line-width", mode === "app" ? 14 : 70);
    map.setPaintProperty("halo", "line-opacity", 0.45);
  }
  function draw(t: number) {
    now = t;
    if (!loaded) return;
    const m = ride.at(t),
      { eye, aim, lens, tilt } = view(t, mode, calm),
      at = ([x, , z]: number[]) => new maplibregl.LngLat(...lonLat(x!, z!));
    if (Math.abs(map.getVerticalFieldOfView() - lens) > 0.01)
      map.setVerticalFieldOfView(lens);
    map.jumpTo({
      ...map.calculateCameraOptionsFromTo(
        at(eye),
        eye[1] + clip.baseM,
        at(aim),
        aim[1] + clip.baseM,
      ),
      roll: (-tilt * 180) / Math.PI,
    });
    dot.style.display = mode === "first" ? "none" : "";
    rider.setLngLat(lonLat(m.x, m.z));
    trail(t);
  }
  map.once("idle", () => {
    loaded = true;
    paint();
    draw(now);
    map.once("idle", ready);
  });
  const canvas = map.getCanvas(),
    gl = (canvas.getContext("webgl2") ??
      canvas.getContext("webgl")) as WebGLRenderingContext,
    pixel = new Uint8Array(4);
  return {
    name: "MapLibre",
    look(next) {
      look = next;
      if (loaded) paint();
    },
    camera: (next) => (mode = next),
    calm: (v) => (calm = v),
    draw,
    resize: () => map.resize(),
    finish() {
      map.redraw();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    },
    size: () => ({ triangles: 0, calls: 0 }),
    dispose() {
      map.remove();
      maplibregl.removeProtocol("ground");
    },
  };
}
