/** What the board leaves behind: the band on the snow and the flying snow. */
import * as THREE from "three";
import { random, step, type LandMesh } from "@snowmate/ride-track";
import type { Moment, Piece, Ride } from "./ride";
import type { Style } from "./looks";
import { inAir } from "./air";
/** Sideways acceleration from which a turn counts as one, in m/s². */
const TURN = 1.6;
export function buildTrail({ surface }: LandMesh, ride: Ride) {
  const ROWS = 9,
    WIDE = 1.35,
    position: number[] = [],
    info: number[] = [],
    air: number[] = [],
    index: number[] = [];
  let count = 0,
    before = 0;
  for (const piece of ride.pieces) {
    let last = -Infinity,
      begin = true;
    for (let t = piece.from; t <= piece.to; t += 0.05) {
      const way = before + piece.way(t);
      // Not one row on top of the other while the rider is slow or stands
      if (way - last < 0.45) continue;
      last = way;
      const m = piece.at(t);
      for (let r = 0; r < ROWS; r++) {
        const s = ((r / (ROWS - 1)) * 2 - 1) * WIDE,
          x = m.x + m.dz * s,
          z = m.z - m.dx * s,
          k = count * ROWS + r;
        position.push(x, surface(x, z) + 0.05, z);
        info.push(t, s, Math.tanh(m.side / TURN), way);
        air.push(m.lift > 0.02 ? 1 : 0);
        // Nothing joins two pieces: the signal was lost in between.
        if (!begin && r)
          index.push(k - ROWS - 1, k - ROWS, k - 1, k - 1, k - ROWS, k);
      }
      begin = false;
      count++;
    }
    before += piece.way(piece.to);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  geometry.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 4));
  geometry.setAttribute("aAir", new THREE.Float32BufferAttribute(air, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const uniforms = {
    uNow: { value: 0 },
    uLeft: { value: new THREE.Color() },
    uRight: { value: new THREE.Color() },
    uNeon: { value: 0 },
  };
  const material = inAir(
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
      toneMapped: false,
    }),
    {
      uniforms,
      vertex: `attribute vec4 aInfo; attribute float aAir; varying vec4 vInfo; varying float vAir;`,
      vertexMain: `vInfo = aInfo; vAir = aAir;`,
      fragment: `varying vec4 vInfo; varying float vAir; uniform float uNow, uNeon; uniform vec3 uLeft, uRight;`,
      diffuse: `
        float side = abs(vInfo.y), left = smoothstep(-0.25, 0.25, vInfo.z), strong = smoothstep(0.1, 0.8, abs(vInfo.z));
        vec3 band = mix(uRight, uLeft, left);
        float core = smoothstep(0.27, 0.19, side);
        // Left is one bright band with a light middle. Right is darker, cut into arrows.
        float middle = smoothstep(0.08, 0.04, side) * left * strong;
        float arrow = smoothstep(0.30, 0.38, abs(fract((vInfo.w + side * 1.3) / 1.1) - 0.5) * 2.0);
        float cut = mix(mix(1.0, arrow, strong), 1.0, left);
        vec3 shown = mix(band, vec3(1.0, 0.93, 0.86), middle * 0.8);
        float ridden = smoothstep(0.03, -0.03, vInfo.x - uNow);
        float fresh = exp(-max(uNow - vInfo.x, 0.0) * 0.55);
        // The newest part glows, older parts grow deeper.
        shown = mix(shown * (0.78 + 0.22 * fresh), vec3(1.0, 0.95, 0.9), fresh * 0.035);
        float halo = 0.5 * pow(max(0.0, 1.0 - side / 1.35), 2.2) * (0.65 + uNeon * 0.9);
        float body = max(core * mix(0.42, 1.0, cut), halo);
        // The way ahead is only hinted at.
        float ahead = smoothstep(0.09, 0.05, side) * 0.5 * step(0.5, fract(vInfo.w / 1.2));
        diffuseColor.rgb = mix(band, shown, ridden);
        diffuseColor.a = mix(ahead, body, ridden) * (1.0 - vAir) * smoothstep(0.8, 3.0, length(vAway));`,
    },
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return {
    mesh,
    look(style: Style) {
      uniforms.uLeft.value.set(style.left);
      uniforms.uRight.value.set(style.right);
      uniforms.uNeon.value = style.neon;
    },
    now: (t: number) => (uniforms.uNow.value = t),
  };
}
/** Every flake is worked out from the time alone, so jumping back in the replay
 * shows the same snow again. How much flies follows from the measured ride. */
export function buildSpray({ surface }: LandMesh) {
  const FLAKES = 520,
    EVERY = 1 / 380,
    BURST = 130,
    total = FLAKES + BURST,
    position = new Float32Array(total * 3),
    shape = new Float32Array(total * 2),
    geometry = new THREE.BufferGeometry(),
    places = new THREE.BufferAttribute(position, 3),
    shapes = new THREE.BufferAttribute(shape, 2);
  places.usage = shapes.usage = THREE.DynamicDrawUsage;
  geometry.setAttribute("position", places);
  geometry.setAttribute("aShape", shapes);
  const uniforms = {
    uColor: { value: new THREE.Color() },
    uHigh: { value: 800 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `attribute vec2 aShape; varying float vAlpha; uniform float uHigh;
void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vAlpha = aShape.y; gl_Position = projectionMatrix * p;
  float size = aShape.x * uHigh / max(0.6, -p.z); vAlpha *= smoothstep(0.5, 1.6, -p.z); gl_PointSize = min(size, uHigh * 0.09); }`,
    fragmentShader: `varying float vAlpha; uniform vec3 uColor;
void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
  gl_FragColor = vec4(uColor * (0.86 + 0.14 * (1.0 - gl_PointCoord.y)), vAlpha * smoothstep(1.0, 0.25, d)); }`,
  });
  const mesh = new THREE.Points(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  const put = (
    k: number,
    age: number,
    life: number,
    from: [number, number, number],
    v: [number, number, number],
    size: number,
    alpha: number,
  ) => {
    // Air slows light snow down soon.
    const drag = (1 - Math.exp(-2.4 * age)) / 2.4,
      x = from[0] + v[0] * drag,
      z = from[2] + v[2] * drag,
      y = from[1] + v[1] * drag - 2.6 * age * age,
      f = age / life;
    const wide = size * (0.5 + 1.6 * f);
    // Half a flake above the snow, or the ground would cut it
    position.set([x, Math.max(y, surface(x, z) + wide * 0.45), z], k * 3);
    shape.set([wide, alpha * (1 - f) ** 1.4], k * 2);
  };
  return {
    mesh,
    uniforms,
    look(style: Style) {
      uniforms.uColor.value.setStyle(style.spray, THREE.LinearSRGBColorSpace);
    },
    /** `share` leaves out flakes on slow devices, never the ride itself. */
    draw(ride: Piece, t: number, share: number) {
      const newest = Math.floor(t / EVERY);
      let m: Moment | null = null,
        kept = -1;
      for (let k = 0; k < FLAKES; k++) {
        const n = newest - k,
          at = n * EVERY,
          age = t - at,
          next = random(n + 90_001),
          life = 0.55 + 0.8 * next();
        // Neighbouring flakes share one place on the way.
        const group = Math.floor(n / 6);
        if (group !== kept) {
          kept = group;
          m = ride.at(at);
        }
        const force = Math.min(1, Math.abs(m!.side) / 5.5);
        if (
          k % 20 >= share * 20 ||
          age > life ||
          at < ride.from ||
          m!.lift > 0.02 ||
          next() > 0.12 + force
        ) {
          shape.set([0, 0], k * 2);
          continue;
        }
        const out = m!.side > 0 ? -1 : 1,
          // Snow flies to the outside of the turn.
          ox = m!.dz * out,
          oz = -m!.dx * out,
          back = -0.75 + 1.1 * next(),
          x = m!.x + m!.dx * back + ox * 0.12,
          z = m!.z + m!.dz * back + oz * 0.12,
          wide = (0.8 + 4.2 * force) * (0.35 + 0.8 * next()),
          keep = m!.speed * (0.25 + 0.3 * next()),
          mist = next() < 0.22;
        put(
          k,
          age,
          life,
          [x, surface(x, z) + 0.05, z],
          [
            ox * wide + m!.dx * keep,
            (0.5 + 3.1 * force) * (0.3 + 0.9 * next()),
            oz * wide + m!.dz * keep,
          ],
          mist ? 0.5 + 0.5 * force : 0.07 + 0.09 * next(),
          mist ? 0.1 + 0.18 * force : 0.95,
        );
      }
      const landing = ride.jumps.find(([, b]) => t >= b && t < b + 1.5);
      for (let k = 0; k < BURST; k++) {
        const i = FLAKES + k,
          next = random(k + 7),
          life = 0.6 + 0.85 * next(),
          age = landing ? t - landing[1] : Infinity;
        if (!landing || age > life || k % 20 >= share * 20) {
          shape.set([0, 0], i * 2);
          continue;
        }
        // The longer the time in the air, the harder the landing.
        const hard = step(0.1, 1.4, landing[1] - landing[0]) * 0.75 + 0.25,
          p = ride.at(landing[1]),
          a = next() * 2 * Math.PI,
          wide = (1 + 3.4 * next()) * hard * 1.7,
          mist = k % 5 === 0;
        put(
          i,
          age,
          life,
          [p.x, surface(p.x, p.z) + 0.05, p.z],
          [
            Math.cos(a) * wide + p.dx * p.speed * 0.55,
            (1 + 3 * next()) * hard * 1.5,
            Math.sin(a) * wide + p.dz * p.speed * 0.55,
          ],
          mist ? 0.8 : 0.08 + 0.1 * next(),
          mist ? 0.3 : 0.95,
        );
      }
      places.needsUpdate = shapes.needsUpdate = true;
    },
  };
}
