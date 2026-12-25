/** Everything that is drawn for one run, and how much of it. */
import * as THREE from "three";
import {
  buildLand,
  gridElevation,
  landTracks,
  localMap,
  meshOf,
  plantTrees,
  type LandPoint,
  type Look,
  type RunSegment,
} from "@snowmate/ride-track";
import type { Camera, MapRun, Terrain } from "../messages";
import { air, buildSky, setAir, thinAir } from "./air";
import { buildLines, type LineStrip } from "./lines";
import { STYLES, toward } from "./looks";
import { buildSpray, buildTrail } from "./marks";
import { buildRide } from "./ride";
import { buildRider } from "./rider";
import { buildLandscape, buildPoles, buildTrees, middleOf } from "./scenery";
import { buildView, eyeOf, wholeRun, type Shot } from "./view";
/** What a slow device leaves out, step by step. The ride is always complete. */
export const LEVELS = [
  { ratio: 2, shadow: 2048, trees: 1, reachM: 1000, flakes: 1 },
  { ratio: 2, shadow: 1024, trees: 0.6, reachM: 800, flakes: 0.6 },
  { ratio: 1.5, shadow: 0, trees: 0.35, reachM: 650, flakes: 0.35 },
  { ratio: 1, shadow: 0, trees: 0.15, reachM: 450, flakes: 0.15 },
] as const;
const SHADOW_M = 62;
/** A device may have WebGL and still refuse one more picture. */
export class NoWebGL extends Error {}
/** The runs in metres around the first point of the chosen one. */
export function plan(runs: readonly MapRun[], selected: number) {
  const run = runs.find((r) => r.number === selected) ?? runs[0],
    first = run?.pieces.flat()[0];
  if (!run || !first) throw new Error("no run");
  const [lon, lat] = first,
    tracks = landTracks(
      runs.map((r) => ({
        startUs: 0,
        altitudeConfidence: r.trust,
        track: r.pieces.map((piece) =>
          piece.map(([lon, lat, s, altitudeM, moving]) => ({
            timestampUs: s * 1e6,
            lat,
            lon,
            altitudeM,
            speedMps: 0,
            moving: !!moving,
          })),
        ),
      })) satisfies Pick<
        RunSegment,
        "track" | "startUs" | "altitudeConfidence"
      >[],
      lat,
      lon,
    );
  return { run, lat, lon, tracks, own: tracks[runs.indexOf(run)]! };
}
const line = (piece: readonly LandPoint[]) =>
  piece.map((p) => [p.x, p.z] as const);
export function buildWorld(
  host: HTMLElement,
  options: {
    runs: readonly MapRun[];
    selected: number;
    terrain: Terrain | null;
    seed: number;
  },
) {
  const { run, lat, lon, tracks, own } = plan(options.runs, options.selected),
    ride = buildRide(own.pieces, run.air),
    land = buildLand(tracks, {
      seed: options.seed,
      lat,
      lon,
      ...(options.terrain && {
        // The demo's mountain is invented, and says so.
        elevation: gridElevation(options.terrain, "generated"),
      }),
    }),
    lines = own.pieces.filter((p) => p.length).map(line),
    length = ride.pieces.reduce((sum, p) => sum + p.way(p.to), 0),
    // A very long run gets a wider net instead of more triangles.
    wider = Math.min(1.8, Math.max(1, Math.sqrt(length / 4500))),
    mesh = meshOf(land, lines, { fineM: 2.4 * wider, coarse: 0.12 * wider }),
    { surface, baseM } = mesh,
    middle = middleOf(ride);
  const canvas = document.createElement("canvas"),
    // three.js would write its own message to the console.
    context = canvas.getContext("webgl2", {
      alpha: false,
      antialias: true,
      powerPreference: "high-performance",
    });
  if (!context) throw new NoWebGL();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.prepend(renderer.domElement);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(58, 1, 0.12, 24_000),
    sky = buildSky(),
    snow = buildLandscape(mesh, middle),
    trees = buildTrees(plantTrees(land, lines), baseM),
    poles = buildPoles(mesh, land.toTrack, middle),
    trail = buildTrail(mesh, ride),
    spray = buildSpray(mesh),
    rider = buildRider(),
    /** Under the rider when there are no real shadows */
    spot = new THREE.Mesh(
      new THREE.CircleGeometry(0.75, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x2c1c5c,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -8,
        polygonOffsetUnits: -8,
      }),
    );
  const strips: LineStrip[] = [
    // The chosen run last, on top of the others
    ...options.runs
      .filter((r) => r !== run)
      .flatMap((r) =>
        tracks[options.runs.indexOf(r)]!.pieces.map((piece) => ({
          color: r.color,
          points: piece
            .filter((p, i) => p.moving && i % 2 === 0)
            .map((p): LineStrip["points"][number] => [
              p.x,
              land.height(p.x, p.z) - baseM + 1,
              p.z,
              0,
              0,
              0,
            ]),
        })),
      ),
    ...ride.pieces.map((piece) => {
      const points: LineStrip["points"] = [];
      let last = -Infinity;
      for (let t = piece.from; t <= piece.to; t += 0.25) {
        const m = piece.at(t),
          way = piece.way(t);
        if (way - last < 1.5) continue;
        last = way;
        points.push([m.x, surface(m.x, m.z) + 1, m.z, t, m.side, way]);
      }
      return { color: null, points };
    }),
  ];
  const map = buildLines(strips),
    parts = [snow, trees, poles, trail, spray, rider, map],
    sun = new THREE.DirectionalLight(),
    fill = new THREE.HemisphereLight();
  scene.add(sky, snow.group, trees.group, poles.group, trail.mesh, spot);
  scene.add(spray.mesh, map.mesh, rider.root, sun, sun.target, fill);
  Object.assign(sun.shadow.camera, {
    left: -SHADOW_M,
    right: SHADOW_M,
    top: SHADOW_M,
    bottom: -SHADOW_M,
    near: 1,
    far: 420,
  });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 3;
  let level: (typeof LEVELS)[number] = LEVELS[0],
    sunAt = new THREE.Vector3(0, 1, 0);
  const views = new Map(
      ride.pieces.map((p) => [p, buildView(p, mesh)] as const),
    ),
    normal = new THREE.Vector3(),
    at = new THREE.Vector3();
  const slopeAt = (x: number, z: number) => {
    const e = 0.8;
    return normal
      .set(
        surface(x - e, z) - surface(x + e, z),
        2 * e,
        surface(x, z - e) - surface(x, z + e),
      )
      .normalize();
  };
  const size = (): [number, number] => [
    Math.max(1, host.clientWidth),
    Math.max(1, host.clientHeight),
  ];
  function resize() {
    const [w, h] = size();
    renderer.setPixelRatio(Math.min(devicePixelRatio, level.ratio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
  }
  function quality(next: number) {
    level = LEVELS[next] ?? LEVELS[3];
    sun.castShadow = level.shadow > 0;
    spot.visible = !level.shadow;
    if (level.shadow) sun.shadow.mapSize.set(level.shadow, level.shadow);
    // A map of the old size would be kept.
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    resize();
  }
  /** Where the camera follows the rider. Null while the signal is lost. */
  function pose(t: number, mode: Camera, calm: boolean): Shot | null {
    const piece = ride.pieceAt(t);
    return piece && views.get(piece)!(t, mode, calm);
  }
  function aim(shot: Shot) {
    const eye = eyeOf(shot),
      { bearing: b, pitch: p, look } = shot;
    // On the way between two views a hill may stand in between.
    if (shot.distance > 20)
      eye[1] = Math.max(
        eye[1],
        land.height(eye[0], eye[2]) - baseM + Math.min(40, shot.distance / 4),
      );
    camera.fov = shot.lens;
    camera.near = Math.min(60, Math.max(0.12, shot.distance / 60));
    camera.position.set(...eye);
    camera.up.set(
      Math.sin(b) * Math.cos(p),
      Math.sin(p),
      -Math.cos(b) * Math.cos(p),
    );
    camera.lookAt(...look);
    camera.rotateZ(shot.tilt);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    // The size of a metre on the screen, for the flying snow
    spray.uniforms.uHigh.value =
      renderer.domElement.height / (2 * Math.tan((shot.lens * Math.PI) / 360));
  }
  function draw(
    t: number,
    shot: Shot,
    { camera: mode, calm }: { camera: Camera; calm: boolean },
  ) {
    const piece = ride.pieceAt(t),
      // Seen from far the rider is a dot, drawn by the page.
      close = shot.distance < 60,
      own = mode === "first" && shot.distance < 20;
    aim(shot);
    thinAir(Math.max(1, shot.distance - 20));
    const [, high] = size(),
      metre =
        (2 * shot.distance * Math.tan((shot.lens * Math.PI) / 360)) / high;
    map.show(t, metre, Math.min(1, Math.max(0, (shot.distance - 25) / 40)));
    trail.now(t);
    trail.mesh.visible = shot.distance < 400;
    rider.root.visible = !!piece && close;
    spot.visible = !level.shadow && !!piece && close;
    spray.mesh.visible = !!piece && close && !calm;
    air.uTime.value = calm ? 0 : t;
    if (piece) {
      const m = piece.at(t),
        y = surface(m.x, m.z),
        jump = piece.jumps.find(([a, b]) => t > a - 0.45 && t < b + 0.5);
      let crouch = 0.34 + 0.4 * Math.min(1, Math.abs(m.side) / 6);
      // Down before the jump and in the landing, both at measured times
      if (jump)
        crouch = m.lift
          ? 0.55
          : 0.45 +
            0.5 *
              Math.exp(
                -(
                  (Math.min(Math.abs(t - jump[0]), Math.abs(t - jump[1])) /
                    0.2) **
                  2
                ),
              );
      // The lean that balances the measured turn
      const lean = m.lift
        ? 0
        : Math.max(-0.75, Math.min(0.75, Math.atan(m.side / 9.8) * 1.15));
      rider.eyes(own);
      rider.root.position.set(m.x, y + m.lift, m.z);
      rider.pose(m, slopeAt(m.x, m.z), lean, crouch, calm ? 0 : t);
      spot.position.set(m.x, y + 0.06, m.z);
      if (spray.mesh.visible) spray.draw(piece, t, level.flakes);
      // In whole steps of a shadow pixel, or the edges would crawl
      const grid = ((2 * SHADOW_M) / 2048) * 8;
      sun.target.position.set(
        Math.round((m.x + m.cx * 26) / grid) * grid,
        y,
        Math.round((m.z + m.cz * 26) / grid) * grid,
      );
    }
    if (shot.distance < 400)
      trees.arrange(
        camera.position.x,
        camera.position.z,
        level.reachM,
        level.trees,
      );
    else trees.arrange(0, 0, 1e6, Math.min(0.6, level.trees));
    sun.position.copy(sun.target.position).addScaledVector(sunAt, 200);
    renderer.render(scene, camera);
  }
  const height = (x: number, z: number) => land.height(x, z) - baseM,
    local = localMap(lat, lon);
  quality(0);
  return {
    ride,
    canvas: renderer.domElement,
    /** Share of the land around the runs whose height was measured. */
    measured: land.areas(20).measured,
    pose,
    whole: (pitch: number) =>
      wholeRun(own.pieces.flat(), height, pitch, size()),
    draw,
    resize,
    quality,
    look(name: Look) {
      const style = STYLES[name];
      setAir(style);
      parts.forEach((p) => p.look(style));
      sun.color.set(style.sun);
      sun.intensity = style.sunPower;
      fill.color.set(style.shade);
      fill.groundColor.set(style.bounce);
      fill.intensity = style.shadePower * 2;
      sunAt = new THREE.Vector3(...toward(style.sunAt));
    },
    /** A place on the last picture in pixels, or null when it is behind. */
    onScreen(x: number, z: number, above = 1): [number, number] | null {
      const [w, h] = size();
      at.set(x, height(x, z) + above, z).project(camera);
      return at.z > 1 ? null : [((at.x + 1) / 2) * w, ((1 - at.y) / 2) * h];
    },
    xz(lon: number, lat: number): [number, number] {
      const [x, y] = local.toXY(lat, lon);
      return [x, -y];
    },
    /** Gives back everything on the graphics chip at once. */
    dispose() {
      scene.traverse((o) => {
        const { geometry, material } = o as Partial<THREE.Mesh>;
        geometry?.dispose();
        for (const m of [material ?? []].flat()) {
          (m as THREE.PointsMaterial).map?.dispose();
          m.dispose();
        }
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
      sun.shadow.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
export type World = ReturnType<typeof buildWorld>;
