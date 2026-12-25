import * as THREE from "three";
import { buildGround, plantTrees } from "../ground";
import { buildRide } from "../ride";
import { STYLES, toward } from "../looks";
import { buildView } from "../view";
import type { Camera, ClipData, Engine } from "../types";
import { air, buildSky, setAir } from "./air";
import { buildLand, buildPoles, buildTrees } from "./land";
import { buildSpray, buildTrail } from "./marks";
import { buildRider } from "./rider";
export function threeEngine(host: HTMLElement, clip: ClipData): Engine {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.append(renderer.domElement);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(58, 1, 0.12, 16_000),
    ground = buildGround(clip),
    ride = buildRide(clip),
    sky = buildSky(),
    land = buildLand(ground, ride),
    trees = buildTrees(plantTrees(clip, ground)),
    poles = buildPoles(ground, ride),
    trail = buildTrail(ground, ride),
    spray = buildSpray(ride, ground, clip.air),
    rider = buildRider(),
    parts = [land, trees, poles, trail, spray, rider],
    sun = new THREE.DirectionalLight(),
    fill = new THREE.HemisphereLight();
  scene.add(sky, land.mesh, trees.group, poles.group, trail.mesh, spray.mesh);
  scene.add(rider.root, sun, sun.target, fill);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -62,
    right: 62,
    top: 62,
    bottom: -62,
    near: 1,
    far: 420,
  });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 3;
  let mode: Camera = "third",
    calm = false,
    sunAt = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3(),
    slopeAt = (x: number, z: number) => {
      const e = 0.8;
      return normal
        .set(
          ground.surface(x - e, z) - ground.surface(x + e, z),
          2 * e,
          ground.surface(x, z - e) - ground.surface(x, z + e),
        )
        .normalize();
    };
  const view = buildView(ride, ground);
  function place(t: number) {
    const { eye, aim, lens, tilt } = view(t, mode, calm);
    camera.fov = lens;
    camera.position.set(...eye);
    camera.up.set(0, 1, 0);
    camera.lookAt(...aim);
    camera.rotateZ(tilt);
    camera.updateProjectionMatrix();
    // The size of a metre on the screen, for the flying snow
    spray.uniforms.uHigh.value =
      renderer.domElement.height / (2 * Math.tan((lens * Math.PI) / 360));
  }
  function draw(t: number) {
    const m = ride.at(t),
      y = ground.surface(m.x, m.z),
      jump = clip.air.find(([a, b]) => t > a - 0.45 && t < b + 0.5);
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
    rider.root.position.set(m.x, y + m.lift, m.z);
    rider.pose(m, slopeAt(m.x, m.z), lean, crouch, calm ? 0 : t);
    trail.now(t);
    spray.mesh.visible = !calm;
    if (!calm) spray.draw(t);
    place(t);
    air.uTime.value = calm ? 0 : t;
    // In whole steps of a shadow pixel, or the edges would crawl
    const grid = (124 / 2048) * 8;
    sun.target.position.set(
      Math.round((m.x + m.cx * 26) / grid) * grid,
      y,
      Math.round((m.z + m.cz * 26) / grid) * grid,
    );
    sun.position.copy(sun.target.position).addScaledVector(sunAt, 200);
    renderer.render(scene, camera);
  }
  const resize = () => {
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    camera.aspect = host.clientWidth / Math.max(1, host.clientHeight);
  };
  resize();
  const pixel = new Uint8Array(4),
    gl = renderer.getContext();
  return {
    name: "Three.js",
    look(name) {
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
    camera(next) {
      mode = next;
      rider.eyes(next === "first");
    },
    calm: (v) => (calm = v),
    draw,
    resize,
    finish: () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel),
    size: () => ({
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.calls,
    }),
    dispose() {
      scene.traverse((o) => {
        const { geometry, material } = o as Partial<THREE.Mesh>;
        geometry?.dispose();
        for (const m of [material ?? []].flat()) {
          (m as THREE.SpriteMaterial).map?.dispose();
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
