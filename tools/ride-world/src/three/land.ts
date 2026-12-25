import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  noise,
  PISTE_M,
  random,
  step,
  type Ground,
  type Tree,
} from "../ground";
import { along, type Ride } from "../ride";
import type { Style } from "../looks";
import { inAir } from "./air";
const GLITTER = `
float spark(vec3 p) { p = fract(floor(p) * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`;
export function buildLand(ground: Ground, ride: Ride) {
  const geometry = new THREE.BufferGeometry(),
    { xyz, trackM, index } = ground;
  geometry.setAttribute("position", new THREE.BufferAttribute(xyz, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute("normal"),
    count = trackM.length,
    piste = new Float32Array(count),
    tint = new Float32Array(count),
    across = new Float32Array(count);
  // The middle of the piste follows the ride without its turns.
  const mx = along(ride, (t) => ride.at(t).x, 2.2),
    mz = along(ride, (t) => ride.at(t).z, 2.2),
    middle: [number, number][] = [];
  for (let t = ride.from; t <= ride.to; t += 0.4) middle.push([mx(t), mz(t)]);
  for (let k = 0; k < count; k++) {
    const x = xyz[k * 3]!,
      z = xyz[k * 3 + 2]!,
      d = trackM[k]!;
    piste[k] = 1 - step(PISTE_M - 4, PISTE_M + 5, d);
    // 0 is snow, 1 is rock.
    tint[k] =
      step(0.78, 0.6, normals.getY(k)) * step(40, 90, d) +
      0.12 * noise(x / 45, z / 45, 3);
    if (d < 30) {
      let best = Infinity;
      for (let i = 1; i < middle.length; i++) {
        const [ax, az] = middle[i - 1]!,
          [bx, bz] = middle[i]!,
          size = Math.hypot(bx - ax, bz - az) || 1,
          m = (x - (ax + bx) / 2) ** 2 + (z - (az + bz) / 2) ** 2;
        if (m < best) {
          best = m;
          across[k] = ((x - ax) * (bz - az) - (z - az) * (bx - ax)) / size;
        }
      }
    }
  }
  geometry.setAttribute("aPiste", new THREE.BufferAttribute(piste, 1));
  geometry.setAttribute("aTint", new THREE.BufferAttribute(tint, 1));
  geometry.setAttribute("aAcross", new THREE.BufferAttribute(across, 1));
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
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  return {
    mesh,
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
export function buildTrees(trees: Tree[], seed = 5) {
  const group = new THREE.Group(),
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
    });
  const matrix = new THREE.Matrix4(),
    turn = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    shade = new THREE.Color();
  for (const near of [true, false]) {
    const list = trees.filter((t) => t.near === near),
      mesh = new THREE.InstancedMesh(
        near ? fir(4, 7) : fir(2, 5),
        material,
        list.length,
      );
    list.forEach((t, i) => {
      turn.setFromAxisAngle(up, t.turn);
      matrix.compose(
        new THREE.Vector3(t.x, t.y, t.z),
        turn,
        new THREE.Vector3(t.size, t.size * (0.9 + 0.35 * next()), t.size),
      );
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, shade.setScalar(0.82 + 0.3 * next()));
    });
    mesh.castShadow = near;
    mesh.receiveShadow = near;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return {
    group,
    look(style: Style) {
      uniforms.uGreen.value.set(style.tree);
      uniforms.uWhite.value.set(style.snow);
    },
  };
}
/** Piste poles. At night they are lamps that colour the snow around them. */
export function buildPoles(ground: Ground, ride: Ride) {
  const group = new THREE.Group(),
    pole = new THREE.CylinderGeometry(0.045, 0.045, 2, 6),
    head = new THREE.CylinderGeometry(0.075, 0.075, 0.62, 8),
    dark = inAir(new THREE.MeshLambertMaterial({ color: 0x3a3357 })),
    sides = [0, 1].map(() => ({
      head: inAir(new THREE.MeshBasicMaterial()),
      glow: new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        vertexShader: `attribute vec2 aAt; varying vec2 vAt; void main() { vAt = aAt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec2 vAt; uniform vec3 uColor; void main() { float d = length(vAt); gl_FragColor = vec4(uColor * pow(max(0.0, 1.0 - d), 2.0) * 1.1, 1.0); }`,
      }),
      halo: new THREE.SpriteMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        map: roundTexture(),
        fog: false,
      }),
    })),
    lights = new THREE.Group();
  const mx = along(ride, (t) => ride.at(t).x, 2.2),
    mz = along(ride, (t) => ride.at(t).z, 2.2);
  for (let t = ride.from + 1, k = 0; t < ride.to - 1; t += 2.3, k++)
    for (const side of [0, 1]) {
      const dx = mx(t + 0.3) - mx(t - 0.3),
        dz = mz(t + 0.3) - mz(t - 0.3),
        size = Math.hypot(dx, dz) || 1,
        // Positive is to the left.
        w = side ? -13 : 13,
        x = mx(t) + (dz / size) * w,
        z = mz(t) - (dx / size) * w;
      if (ground.toTrack(x, z) < 6) continue;
      const y = ground.surface(x, z),
        a = new THREE.Mesh(pole, dark),
        b = new THREE.Mesh(head, sides[side]!.head);
      a.position.set(x, y + 0.9, z);
      b.position.set(x, y + 2.1, z);
      a.castShadow = true;
      group.add(a, b);
      const halo = new THREE.Sprite(sides[side]!.halo);
      halo.position.set(x, y + 2.1, z);
      halo.scale.setScalar(5.5);
      const n = 10,
        reach = 10,
        disc = new THREE.PlaneGeometry(2 * reach, 2 * reach, n, n).rotateX(
          -Math.PI / 2,
        ),
        p = disc.getAttribute("position"),
        at = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) {
        at.set([p.getX(i) / reach, p.getZ(i) / reach], i * 2);
        p.setXYZ(
          i,
          p.getX(i) + x,
          ground.surface(p.getX(i) + x, p.getZ(i) + z) + 0.12,
          p.getZ(i) + z,
        );
      }
      disc.setAttribute("aAt", new THREE.BufferAttribute(at, 2));
      lights.add(halo, new THREE.Mesh(disc, sides[side]!.glow));
    }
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
