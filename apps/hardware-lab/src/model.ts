import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
export function mountModel(host: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.append(renderer.domElement);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(6, 5, 7);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 4;
  controls.maxDistance = 15;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x90657f, 3));
  const light = new THREE.DirectionalLight(0xffffff, 4);
  light.position.set(3, 6, 4);
  scene.add(light);
  const group = new THREE.Group();
  scene.add(group);
  const specs: [string, number[], number[], number][] = [
    ["Enclosure", [2.4, 0.45, 3.5], [0, 0.65, 0], 0xc798b5],
    ["Adjustable strap", [3.5, 0.17, 1.3], [0, -0.55, 0], 0x735969],
    ["Li-Po battery", [1.6, 0.22, 2], [0, -0.15, 0.3], 0xdac6d4],
    ["ESP32-S3 concept", [1.55, 0.12, 1.4], [0, 0.15, -0.35], 0x638b7a],
    ["BMI270 concept", [0.4, 0.16, 0.4], [0.5, 0.3, 0.55], 0x423543],
    ["Antenna keep-out", [0.7, 0.1, 0.5], [-0.5, 0.3, -0.8], 0xc4a875],
    ["Charging interface", [0.65, 0.23, 0.3], [0, -0.15, 1.62], 0x81778a],
  ];
  const meshes = specs.map(([name, size, pos, color]) => {
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.45,
      metalness: name.includes("Charging") ? 0.7 : 0.15,
      transparent: true,
      opacity: name === "Enclosure" ? 0.82 : 1,
    });
    const mesh = new THREE.Mesh(
      new RoundedBoxGeometry(
        size[0],
        size[1],
        size[2],
        3,
        Math.min(...size) * 0.22,
      ),
      material,
    );
    mesh.position.set(...(pos as [number, number, number]));
    mesh.userData = { base: pos, name };
    group.add(mesh);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(mesh.geometry),
      new THREE.LineBasicMaterial({
        color: 0x795a70,
        transparent: true,
        opacity: 0.25,
      }),
    );
    mesh.add(edges);
    return mesh;
  });
  // Strap loops frame the proposed enclosure; dimensions remain conceptual.
  for (const x of [-1.65, 1.65]) {
    const loop = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.1, 12, 32),
      new THREE.MeshStandardMaterial({ color: 0x735969, roughness: 0.9 }),
    );
    loop.rotation.y = Math.PI / 2;
    loop.position.set(x, -0.15, 0);
    group.add(loop);
  }
  const grid = new THREE.GridHelper(8, 16, 0xd7b7ca, 0xeedce6);
  grid.position.y = -1.05;
  scene.add(grid);
  let exploded = false,
    active = 0,
    rotate = false;
  const resize = () => {
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(host);
  resize();
  renderer.setAnimationLoop(() => {
    controls.update();
    if (rotate && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      group.rotation.y += 0.004;
    renderer.render(scene, camera);
  });
  function explode(value: boolean) {
    exploded = value;
    meshes.forEach((mesh, i) => {
      const base = mesh.userData.base as number[];
      mesh.position.y =
        base[1] + (value ? [1.8, -0.8, -0.3, 0.5, 1, 1.1, 0][i] : 0);
    });
  }
  function select(index: number) {
    active = index;
    meshes.forEach((mesh, i) => {
      (mesh.material as THREE.MeshStandardMaterial).emissive.set(
        i === active ? 0x4d2345 : 0x000000,
      );
    });
    return specs[index][0];
  }
  return {
    explode,
    select,
    rotate: () => {
      rotate = !rotate;
      return rotate;
    },
    reset: () => {
      rotate = false;
      group.rotation.set(0, 0, 0);
      camera.position.set(6, 5, 7);
      controls.target.set(0, 0, 0);
      controls.update();
      explode(exploded);
    },
    ready: true,
  };
}
