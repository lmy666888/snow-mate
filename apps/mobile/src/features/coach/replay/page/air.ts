/** Sky and mist share one colour function, so far mountains melt into the sky. */
import * as THREE from "three";
import { toward, type Style } from "./looks";
const color = (hex: string) => {
  // Mixed as shown on the screen, not as light.
  const c = new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
  return new THREE.Vector3(c.r, c.g, c.b);
};
export const air = {
  uZenith: { value: new THREE.Vector3() },
  uMiddle: { value: new THREE.Vector3() },
  uHorizon: { value: new THREE.Vector3() },
  uGlow: { value: new THREE.Vector3() },
  uCloud: { value: new THREE.Vector3() },
  uSun: { value: new THREE.Vector3() },
  uMist: { value: 0 },
  uStars: { value: 0 },
  uTime: { value: 0 },
};
let mist = 0;
/** From far above the mist would hide the whole mountain. */
export const thinAir = (distance: number) =>
  (air.uMist.value = mist * Math.min(1, 140 / distance));
export function setAir(style: Style) {
  air.uZenith.value.copy(color(style.zenith));
  air.uMiddle.value.copy(color(style.middle));
  air.uHorizon.value.copy(color(style.horizon));
  air.uGlow.value.copy(color(style.glow));
  air.uCloud.value.copy(color(style.cloud));
  air.uSun.value.set(...toward(style.sunAt));
  mist = air.uMist.value = style.mist;
  air.uStars.value = style.stars;
}
const SKY = /* glsl */ `
uniform vec3 uZenith, uMiddle, uHorizon, uGlow, uSun;
vec3 skyAt(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uMiddle, smoothstep(0.0, 0.2, h));
  c = mix(c, uZenith, smoothstep(0.12, 0.62, h));
  float s = max(dot(d, uSun), 0.0);
  return mix(c, uGlow, 0.62 * pow(s, 7.0) * (1.0 - 0.5 * smoothstep(0.0, 0.5, h)) + 0.3 * pow(s, 60.0));
}`;
/** Adds the mist and a changed surface colour to one of three's materials. */
export function inAir<M extends THREE.Material>(
  material: M,
  extra: {
    uniforms?: Record<string, { value: unknown }>;
    vertex?: string;
    vertexMain?: string;
    fragment?: string;
    normal?: string;
    diffuse?: string;
    last?: string;
  } = {},
): M {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, air, extra.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vAway;\n${extra.vertex ?? ""}`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>\nvAway = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n${extra.vertexMain ?? ""}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vAway;\nuniform float uMist;\n${SKY}\n${extra.fragment ?? ""}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>\n${extra.normal ?? ""}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>\n${extra.diffuse ?? ""}`,
      )
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
        ${extra.last ?? ""}
        float away = length(vAway) * uMist;
        vec3 look = normalize(vAway);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, skyAt(vec3(look.x, max(look.y, 0.015), look.z)), 1.0 - exp(-away * away));`,
      );
  };
  // Materials with other code must not share a program.
  const key = JSON.stringify([
    extra.vertexMain,
    extra.normal,
    extra.diffuse,
    extra.last,
  ]);
  material.customProgramCacheKey = () => key;
  return material;
}
export function buildSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: air,
    vertexShader: `varying vec3 vDirection;
void main() { vDirection = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); }`,
    fragmentShader: `varying vec3 vDirection;
uniform vec3 uCloud; uniform float uStars, uTime;
${SKY}
float hash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float hash2(vec2 p) { return hash(vec3(p, 7.0)); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + 1.0), f.x), f.y); }
float layers(vec2 p) { return soft(p) * .53 + soft(p * 2.1 + 3.7) * .29 + soft(p * 4.3 + 9.1) * .18; }
void main() {
  vec3 d = normalize(vDirection);
  vec3 c = skyAt(d);
  float s = max(dot(d, uSun), 0.0), h = max(d.y, 0.0);
  float turn = atan(d.x, d.z);
  if (uStars > 0.0) {
    vec3 g = d * 190.0, cell = floor(g);
    float r = hash(cell), dotSize = length(fract(g) - 0.5);
    c += uStars * step(0.988, r) * smoothstep(0.42, 0.0, dotSize) * smoothstep(0.08, 0.4, h) * (0.55 + 0.45 * sin(uTime * 2.0 + r * 900.0));
  }
  if (uStars > 0.9) {
    // Northern lights in two bands
    float bend = 0.10 * sin(turn * 2.0 + 0.6) + 0.05 * sin(turn * 5.0 + uTime * 0.12);
    float rays = 0.45 + 0.55 * soft(vec2(turn * 26.0 + uTime * 0.25, 2.0));
    float a = smoothstep(0.0, 0.03, h - 0.24 - bend) * exp(-(h - 0.24 - bend) * 7.0) * rays;
    float b = smoothstep(0.0, 0.03, h - 0.36 + bend) * exp(-(h - 0.36 + bend) * 6.0) * (1.1 - rays);
    c += vec3(0.10, 0.85, 0.72) * a * 0.62 + vec3(0.78, 0.22, 0.86) * b * 0.55;
  }
  // Long flat clouds, bright on the side of the sun
  vec2 q = vec2(turn * 3.2, h * 17.0);
  float cloud = smoothstep(0.53, 0.72, layers(q + vec2(uTime * 0.004, 0.0))) * smoothstep(0.03, 0.12, h) * smoothstep(0.62, 0.25, h);
  c = mix(c, mix(uCloud, uGlow, pow(s, 5.0) * 0.8), cloud * 0.62);
  float moon = uStars > 0.9 ? 1.0 : 0.0;
  float disc = smoothstep(cos(0.034), cos(0.031), dot(d, uSun));
  c = mix(c, mix(vec3(1.0, 0.97, 0.86), vec3(0.93, 0.96, 1.0), moon), disc);
  c += uGlow * 0.32 * pow(s, 350.0) * (1.0 - disc);
  gl_FragColor = vec4(c, 1.0);
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}
