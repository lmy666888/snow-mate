import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  nearLines,
  noise,
  PISTE_M,
  random,
  step,
  type LandMesh,
  type Tree,
} from "@snowmate/ride-track";
import type { Ride } from "./ride";
import type { Style } from "./looks";
import { inAir } from "./air";
const GLITTER = `
float spark(vec3 p) { p = fract(floor(p) * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`;
/** The middle of the piste: the ride without its turns, one line per piece. */
export const middleOf = (ride: Ride) =>
  ride.pieces.map((piece) => {
    const mx = piece.along((t) => piece.at(t).x, 2.2),
      mz = piece.along((t) => piece.at(t).z, 2.2),
      line: [number, number][] = [];
    for (let t = piece.from; t <= piece.to; t += 0.2) {
      const p: [number, number] = [mx(t), mz(t)],
        last = line.at(-1);
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 3) line.push(p);
    }
    return line;
  });
export type Middle = ReturnType<typeof middleOf>;
export function buildLandscape(mesh: LandMesh, middle: Middle) {
  const { xyz, trackM, index } = mesh,
    places = new THREE.BufferAttribute(xyz, 3),
    whole = new THREE.BufferGeometry();
  whole.setAttribute("position", places);
  whole.setIndex(new THREE.BufferAttribute(index, 1));
  whole.computeVertexNormals();
  const normals = whole.getAttribute("normal"),
    count = trackM.length,
    piste = new Float32Array(count),
    tint = new Float32Array(count),
    across = new Float32Array(count),
    toMiddle = nearLines(middle);
  for (let k = 0; k < count; k++) {
    const x = xyz[k * 3]!,
      z = xyz[k * 3 + 2]!,
      d = trackM[k]!;
    piste[k] = 1 - step(PISTE_M - 4, PISTE_M + 5, d);
    // 0 is snow, 1 is rock.
    tint[k] =
      step(0.78, 0.6, normals.getY(k)) * step(40, 90, d) +
      0.12 * noise(x / 45, z / 45, 3);
    if (d < 30) across[k] = toMiddle(x, z).across;
  }
  const shared = {
    position: places,
    normal: normals,
    aPiste: new THREE.BufferAttribute(piste, 1),
    aTint: new THREE.BufferAttribute(tint, 1),
    aAcross: new THREE.BufferAttribute(across, 1),
  };
  const uniforms = {
    uRock: { value: new THREE.Color() },
    uSpark: { value: 0.5 },
  };
  const material = inAir(new THREE.MeshLambertMaterial(), {
    uniforms,
    vertex: `attribute float aPiste, aTint, aAcross; varying float vPiste, vTint, vAcross; varying vec3 vPlace;`,
    vertexMain: `vPiste = aPiste; vTint = aTint; vAcross = aAcross; vPlace = transformed;`,
    fragment: `varying float vPiste, vTint, vAcross; varying vec3 vPlace; uniform vec3 uRock; uniform float uSpark; ${GLITTER}`,
    diffuse: `
      diffuseColor.rgb = mix(diffuseColor.rgb, uRock, smoothstep(0.35, 0.6, vTint));
      diffuseColor.rgb *= 1.0 - 0.10 * clamp(vTint * 4.0, 0.0, 1.0);
      // Grooves of the groomer, gone where they would flicker
      float grooves = vAcross * 9.0, width = fwidth(grooves);
      diffuseColor.rgb *= 1.0 - 0.11 * vPiste * (0.5 + 0.5 * sin(grooves)) * smoothstep(1.6, 0.4, width);`,
    // Flat faces in the wild, softer on the piste
    normal: `
      vec3 face = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
      normal = normalize(mix(face, normal, 0.25 + 0.7 * vPiste));`,
    last: `
      float near = 1.0 - smoothstep(4.0, 15.0, length(vAway));
      float glint = step(0.9975, spark(vPlace * 70.0)) * near * smoothstep(0.4, 0.8, gl_FragColor.r);
      gl_FragColor.rgb = min(gl_FragColor.rgb + glint * uSpark, vec3(1.0));`,
  });
  // Cut into tiles, so that what lies behind the camera is not drawn.
  const TILE = 500,
    tiles = new Map<string, number[]>(),
    group = new THREE.Group();
  for (let i = 0; i < index.length; i += 3) {
    const k = index[i]! * 3,
      key = `${Math.round(xyz[k]! / TILE)},${Math.round(xyz[k + 2]! / TILE)}`,
      list = tiles.get(key) ?? [];
    list.push(index[i]!, index[i + 1]!, index[i + 2]!);
    tiles.set(key, list);
  }
  const small = [...tiles.values()].filter((t) => t.length < 600).flat(),
    box = new THREE.Box3(),
    corner = new THREE.Vector3();
  for (const list of [
    ...[...tiles.values()].filter((t) => t.length >= 600),
    small,
  ]) {
    if (!list.length) continue;
    const geometry = new THREE.BufferGeometry();
    for (const [name, value] of Object.entries(shared))
      geometry.setAttribute(name, value);
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(list), 1));
    box.makeEmpty();
    for (const k of list)
      box.expandByPoint(corner.fromArray(xyz as unknown as number[], k * 3));
    geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const part = new THREE.Mesh(geometry, material);
    part.receiveShadow = true;
    group.add(part);
  }
  return {
    group,
    look(style: Style) {
      material.color.set(style.snow);
      uniforms.uRock.value.set(style.rock);
      uniforms.uSpark.value = style.stars > 0.9 ? 0.5 : 0.35;
    },
  };
}
/** Moves the lower edge of a cone up and down, in and out. */
function ragged(cone: THREE.BufferGeometry, size: number, seed: number) {
  const p = cone.getAttribute("position"),
    next = random(seed + 40),
    low = Math.min(...Array.from({ length: p.count }, (_, i) => p.getY(i))),
    shift = new Map<string, [number, number]>();
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > low + 0.01) continue;
    const key = `${p.getX(i).toFixed(2)},${p.getZ(i).toFixed(2)}`;
    if (!shift.has(key)) shift.set(key, [next(), next()]);
    const [a, b] = shift.get(key)!,
      wide = 1 + (a - 0.5) * size * 1.6;
    p.setXYZ(
      i,
      p.getX(i) * wide,
      low + (b - 0.3) * size * 1.6,
      p.getZ(i) * wide,
    );
  }
}
/** One low fir of our own making: `snow` marks the white upper sides. */
function fir(tiers: number, sides: number) {
  const parts: THREE.BufferGeometry[] = [],
    add = (g: THREE.BufferGeometry, y: number, white: number) => {
      const flat = g.index ? g.toNonIndexed() : g;
      flat.translate(0, y, 0);
      flat.deleteAttribute("uv");
      flat.setAttribute(
        "aWhite",
        new THREE.BufferAttribute(
          new Float32Array(flat.getAttribute("position").count).fill(white),
          1,
        ),
      );
      parts.push(flat);
    };
  if (tiers > 1)
    add(new THREE.CylinderGeometry(0.16, 0.24, 1.6, 5, 1, true), 0.7, -1);
  for (let i = 0; i < tiers; i++) {
    const f = tiers > 1 ? i / (tiers - 1) : 0,
      radius = tiers > 1 ? 2.2 - 1.45 * f : 2.1,
      high = tiers > 1 ? 3.1 - 0.7 * f : 8.2,
      y = 1.1 + 5.2 * f + high / 2,
      green = new THREE.ConeGeometry(radius, high, sides, 1, true);
    ragged(green, 0.16, i);
    green.rotateY(i * 0.7);
    add(green, y, 0);
    // Snow lies on the upper part only, with an uneven edge.
    const cap = new THREE.ConeGeometry(
      radius * 0.64,
      high * 0.56,
      sides,
      1,
      true,
    );
    ragged(cap, 0.34, i + 9);
    cap.rotateY(i * 0.7 + 0.2);
    add(cap, y + high * 0.25, 1);
  }
  const all = mergeGeometries(parts);
  all.computeVertexNormals();
  parts.forEach((p) => p.dispose());
  return all;
}
/** Trees close to the rider have more branches and a shadow. Which ones those
 * are changes as the rider moves on. */
export function buildTrees(trees: readonly Tree[], baseM: number, seed = 5) {
  const NEAR_M = 110,
    MOST_NEAR = 700,
    group = new THREE.Group(),
    uniforms = {
      uGreen: { value: new THREE.Color() },
      uWhite: { value: new THREE.Color() },
    },
    next = random(seed),
    material = inAir(new THREE.MeshLambertMaterial({ flatShading: true }), {
      uniforms,
      vertex: `attribute float aWhite; varying float vWhite;`,
      vertexMain: `vWhite = aWhite;`,
      fragment: `varying float vWhite; uniform vec3 uGreen, uWhite;`,
      diffuse: `diffuseColor.rgb *= vWhite > 0.5 ? uWhite : uGreen * (vWhite < -0.5 ? 0.7 : 1.0);`,
    }),
    matrices = new Float32Array(trees.length * 16),
    shades = new Float32Array(trees.length);
  const matrix = new THREE.Matrix4(),
    turn = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  trees.forEach((t, i) => {
    turn.setFromAxisAngle(up, t.turn);
    matrix.compose(
      new THREE.Vector3(t.x, t.y - baseM, t.z),
      turn,
      new THREE.Vector3(t.size, t.size * (0.9 + 0.35 * next()), t.size),
    );
    matrix.toArray(matrices as unknown as number[], i * 16);
    shades[i] = 0.82 + 0.3 * next();
  });
  const make = (geometry: THREE.BufferGeometry, most: number) => {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, most));
    mesh.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(Math.max(1, most) * 3),
      3,
    );
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };
  const near = make(fir(4, 7), Math.min(MOST_NEAR, trees.length)),
    far = make(fir(2, 5), trees.length);
  near.castShadow = near.receiveShadow = true;
  const put = (mesh: THREE.InstancedMesh, i: number) => {
    const n = mesh.count++;
    (mesh.instanceMatrix.array as Float32Array).set(
      matrices.subarray(i * 16, i * 16 + 16),
      n * 16,
    );
    (mesh.instanceColor!.array as Float32Array).fill(
      shades[i]!,
      n * 3,
      n * 3 + 3,
    );
  };
  let was = "";
  return {
    group,
    /** Chooses the trees to draw. `share` leaves out the same ones every time. */
    arrange(x: number, z: number, reachM: number, share: number) {
      const key = `${Math.round(x / 18)},${Math.round(z / 18)},${Math.round(reachM / 100)},${share}`;
      if (key === was) return;
      was = key;
      near.count = far.count = 0;
      trees.forEach((t, i) => {
        if (t.rank > share) return;
        const d = Math.hypot(t.x - x, t.z - z);
        if (d < NEAR_M && reachM < 5000 && near.count < MOST_NEAR) put(near, i);
        else if (d < reachM) put(far, i);
      });
      for (const mesh of [near, far])
        mesh.instanceMatrix.needsUpdate =
          mesh.instanceColor!.needsUpdate = true;
    },
    look(style: Style) {
      uniforms.uGreen.value.set(style.tree);
      uniforms.uWhite.value.set(style.snow);
    },
  };
}
/** Piste poles. At night they are lamps that colour the snow around them. */
export function buildPoles(
  { surface }: LandMesh,
  toTrack: (x: number, z: number) => { d: number },
  middle: Middle,
) {
  const group = new THREE.Group(),
    lights = new THREE.Group(),
    stick = new THREE.CylinderGeometry(0.045, 0.045, 2, 6),
    cap = new THREE.CylinderGeometry(0.075, 0.075, 0.62, 8),
    dark = inAir(new THREE.MeshLambertMaterial({ color: 0x3a3357 })),
    texture = roundTexture(),
    places: [number, number, number][][] = [[], []];
  for (const line of middle) {
    let way = 0,
      due = 8;
    line.forEach(([x1, z1], i) => {
      const [x0, z0] = line[Math.max(0, i - 1)]!,
        dx = x1 - x0,
        dz = z1 - z0,
        size = Math.hypot(dx, dz);
      way += size;
      if (!size || way < due) return;
      due = way + 22;
      // Positive is to the left.
      [13, -13].forEach((w, side) => {
        const x = x1 + (dz / size) * w,
          z = z1 - (dx / size) * w;
        if (toTrack(x, z).d >= 6) places[side]!.push([x, surface(x, z), z]);
      });
    });
  }
  const matrix = new THREE.Matrix4(),
    spread = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      list: [number, number, number][],
      high: number,
    ) => {
      const mesh = new THREE.InstancedMesh(
        geometry,
        material,
        Math.max(1, list.length),
      );
      mesh.count = list.length;
      list.forEach(([x, y, z], i) =>
        mesh.setMatrixAt(i, matrix.makeTranslation(x, y + high, z)),
      );
      mesh.frustumCulled = false;
      group.add(mesh);
      return mesh;
    };
  spread(stick, dark, places.flat(), 0.9).castShadow = true;
  const sides = places.map((list) => {
    const head = inAir(new THREE.MeshBasicMaterial()),
      halo = new THREE.PointsMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        map: texture,
        size: 5.5,
        fog: false,
      }),
      glow = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        vertexShader: `attribute vec2 aAt; varying vec2 vAt; void main() { vAt = aAt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec2 vAt; uniform vec3 uColor; void main() { float d = length(vAt); gl_FragColor = vec4(uColor * pow(max(0.0, 1.0 - d), 2.0) * 1.1, 1.0); }`,
      });
    spread(cap, head, list, 2.1);
    // Light on the snow, in the shape of the snow
    const n = 7,
      reach = 10,
      position: number[] = [],
      at: number[] = [],
      index: number[] = [];
    list.forEach(([x, , z], k) => {
      for (let i = 0; i <= n; i++)
        for (let j = 0; j <= n; j++) {
          const u = (2 * i) / n - 1,
            v = (2 * j) / n - 1,
            px = x + u * reach,
            pz = z + v * reach,
            c = k * (n + 1) ** 2 + i * (n + 1) + j;
          position.push(px, surface(px, pz) + 0.12, pz);
          at.push(u, v);
          if (i < n && j < n)
            index.push(c, c + 1, c + n + 1, c + 1, c + n + 2, c + n + 1);
        }
    });
    const pool = new THREE.BufferGeometry();
    pool.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(position, 3),
    );
    pool.setAttribute("aAt", new THREE.Float32BufferAttribute(at, 2));
    pool.setIndex(index);
    const stars = new THREE.BufferGeometry();
    stars.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        list.flatMap(([x, y, z]) => [x, y + 2.1, z]),
        3,
      ),
    );
    lights.add(new THREE.Mesh(pool, glow), new THREE.Points(stars, halo));
    return { head, halo, glow };
  });
  lights.children.forEach((o) => (o.frustumCulled = false));
  group.add(lights);
  return {
    group,
    look(style: Style) {
      lights.visible = style.neon > 0;
      [style.left, style.right].forEach((c, i) => {
        sides[i]!.head.color.set(c);
        sides[i]!.glow.uniforms.uColor!.value.set(c);
        sides[i]!.halo.color.set(c);
      });
    },
  };
}
export function roundTexture() {
  const size = 64,
    data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const d = Math.hypot(i - 31.5, j - 31.5) / 32,
        v = 255 * Math.max(0, 1 - d) ** 2.4;
      data.set([v, v, v, v], (j * size + i) * 4);
    }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
