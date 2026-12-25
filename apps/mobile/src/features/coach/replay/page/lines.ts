/** The runs of the day as lines of the same width on the screen, for the view
 * from above. Close to the snow the band of marks.ts takes over. */
import * as THREE from "three";
import type { Style } from "./looks";
export interface LineStrip {
  /** x, y, z, seconds, side (-1 right to 1 left), metres along the way */
  points: [number, number, number, number, number, number][];
  /** Null uses the colours of the two sides and marks what was ridden. */
  color: string | null;
}
export function buildLines(strips: readonly LineStrip[]) {
  const position: number[] = [],
    next: number[] = [],
    info: number[] = [],
    paint: number[] = [],
    index: number[] = [],
    tint = new THREE.Color();
  for (const { points, color } of strips) {
    if (color) tint.setStyle(color, THREE.LinearSRGBColorSpace);
    points.forEach(([x, y, z, t, side, way], i) => {
      const a = points[Math.max(0, i - 1)]!,
        b = points[Math.min(points.length - 1, i + 1)]!,
        size = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1,
        k = position.length / 3;
      for (const edge of [-1, 1]) {
        position.push(x, y, z);
        // Across the way
        next.push(
          ((b[2] - a[2]) / size) * edge,
          (-(b[0] - a[0]) / size) * edge,
        );
        info.push(t, side, way, edge);
        paint.push(tint.r, tint.g, tint.b, color ? 1 : 0);
      }
      if (i) index.push(k - 2, k - 1, k, k, k - 1, k + 1);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  geometry.setAttribute("aOut", new THREE.Float32BufferAttribute(next, 2));
  geometry.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 4));
  geometry.setAttribute("aPaint", new THREE.Float32BufferAttribute(paint, 4));
  geometry.setIndex(index);
  const color = () => ({ value: new THREE.Color() }),
    uniforms = {
      uWide: { value: 1 },
      uNow: { value: 0 },
      uShown: { value: 1 },
      uLeft: color(),
      uRight: color(),
    };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `attribute vec2 aOut; attribute vec4 aInfo, aPaint; varying vec4 vInfo, vPaint; uniform float uWide;
void main() { vInfo = aInfo; vPaint = aPaint; float wide = uWide * mix(1.0, 0.72, aPaint.a);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + vec3(aOut.x, 0.0, aOut.y) * wide, 1.0); }`,
    fragmentShader: `varying vec4 vInfo, vPaint; uniform float uNow, uShown, uWide; uniform vec3 uLeft, uRight;
void main() {
  float side = abs(vInfo.w), left = step(0.0, vInfo.y), ridden = step(vInfo.x, uNow);
  vec3 pale = vec3(1.0, 0.97, 0.95);
  // Right turns are cut into dashes, so that colour is not the only difference.
  float cut = max(left, step(0.32, fract(vInfo.z / (uWide * 3.4))));
  vec3 own = mix(uRight, uLeft, left);
  float body = step(side, 0.66);
  vec3 c = mix(pale, own, body * cut);
  c = mix(mix(pale, own, 0.62 * body), c, ridden);
  float a = mix(0.9, 1.0, ridden);
  // The other runs of the day: thinner, with a dark edge
  c = mix(c, mix(vec3(0.18, 0.11, 0.35), vPaint.rgb, step(side, 0.55)), vPaint.a);
  a = mix(a, 0.88, vPaint.a);
  gl_FragColor = vec4(c, a * uShown); }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return {
    mesh,
    /** `metre` is the size of a pixel at the place looked at, in metres. */
    show(now: number, metre: number, shown: number) {
      mesh.visible = shown > 0.01;
      uniforms.uNow.value = now;
      uniforms.uWide.value = 4.2 * metre;
      uniforms.uShown.value = shown;
    },
    look(style: Style) {
      uniforms.uLeft.value.setStyle(style.left, THREE.LinearSRGBColorSpace);
      uniforms.uRight.value.setStyle(style.right, THREE.LinearSRGBColorSpace);
    },
  };
}
