/** An original rider built from simple bodies. The pose follows the ride. */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Moment } from "../ride";
import type { Style } from "../looks";
import { inAir } from "./air";
type P = [number, number, number];
const UP = new THREE.Vector3(0, 1, 0),
  a = new THREE.Vector3(),
  b = new THREE.Vector3();
/** Along the board is x, up is y, the rider faces z. */
export function buildRider() {
  const root = new THREE.Group(),
    body = new THREE.Group(),
    rim = { uRim: { value: new THREE.Color() } },
    paint = (color: number) =>
      inAir(
        new THREE.MeshLambertMaterial({
          color,
          // Light that the snow throws back from all sides
          emissive: color,
          emissiveIntensity: 0.22,
        }),
        {
          uniforms: rim,
          fragment: "uniform vec3 uRim;",
          last: `float edge = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.6); gl_FragColor.rgb = min(gl_FragColor.rgb + uRim * edge, vec3(1.0));`,
        },
      ),
    jacket = paint(0xff5c93),
    jacketDark = paint(0xb82f78),
    trousers = paint(0x4e3c9c),
    glove = paint(0xffc24a),
    boot = paint(0x2a2348),
    white = paint(0xfff1f6),
    lens = paint(0x2ad4d0),
    scarf = paint(0xffc24a);
  const cast = <T extends THREE.Mesh>(mesh: T, to: THREE.Object3D = body) => {
    mesh.castShadow = true;
    to.add(mesh);
    return mesh;
  };
  /** A rounded limb between two joints. */
  const limb = (r1: number, r2: number, m: THREE.Material) => {
    const mesh = cast(
        new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, 1, 12), m),
      ),
      ends = [r1, r2].map((r) =>
        cast(new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), m)),
      );
    const set = (from: P, to: P) => {
      a.set(...from);
      b.set(...to);
      ends[0]!.position.copy(a);
      ends[1]!.position.copy(b);
      mesh.position.lerpVectors(a, b, 0.5);
      b.sub(a);
      mesh.scale.y = b.length();
      mesh.quaternion.setFromUnitVectors(UP, b.normalize());
    };
    return Object.assign(set, { parts: [mesh, ...ends] as THREE.Object3D[] });
  };
  // The board: rounded ends that bend up
  const outline = new THREE.Shape(),
    L = 0.8,
    W = 0.15;
  outline.moveTo(-L + W, -W);
  outline.quadraticCurveTo(0, -W + 0.035, L - W, -W);
  outline.absarc(L - W, 0, W, -Math.PI / 2, Math.PI / 2, false);
  outline.quadraticCurveTo(0, W - 0.035, -L + W, W);
  outline.absarc(-L + W, 0, W, Math.PI / 2, 1.5 * Math.PI, false);
  const deck = (shrink: number, high: number, y: number, m: THREE.Material) => {
    const g = new THREE.ExtrudeGeometry(outline, {
      depth: high,
      bevelEnabled: false,
      curveSegments: 10,
      steps: 1,
    });
    g.rotateX(-Math.PI / 2);
    g.scale(shrink, 1, shrink * (shrink < 1 ? 0.62 : 1));
    // Extruded caps have few points along the board: bend the ends only.
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++)
      p.setY(
        i,
        p.getY(i) + y + 0.9 * Math.max(0, Math.abs(p.getX(i)) - 0.6) ** 2,
      );
    g.computeVertexNormals();
    return cast(new THREE.Mesh(g, m), root);
  };
  const board = new THREE.Group();
  root.add(board, body);
  board.add(
    deck(1, 0.022, 0, paint(0x6a3df0)),
    deck(0.9, 0.006, 0.022, paint(0x27d3e6)),
  );
  for (const x of [0.27, -0.27]) {
    const g = new RoundedBoxGeometry(0.13, 0.14, 0.3, 3, 0.05),
      foot = cast(new THREE.Mesh(g, boot), board);
    foot.position.set(x, 0.1, 0.01);
    foot.rotation.y = x > 0 ? 0.22 : -0.1;
  }
  const shins = [0, 1].map(() => limb(0.075, 0.09, trousers)),
    thighs = [0, 1].map(() => limb(0.095, 0.125, trousers)),
    hips = limb(0.15, 0.17, trousers),
    chest = limb(0.185, 0.2, jacket),
    collar = limb(0.12, 0.1, jacketDark),
    arms = [0, 1].map(() => limb(0.09, 0.075, jacket)),
    fore = [0, 1].map(() => limb(0.075, 0.062, jacketDark)),
    hands = [0, 1].map(() =>
      cast(new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 9), glove)),
    ),
    tail = [0, 1, 2].map((i) =>
      limb(0.05 - i * 0.008, 0.042 - i * 0.008, scarf),
    );
  const head = new THREE.Group();
  body.add(head);
  const skull = cast(
    new THREE.Mesh(new THREE.SphereGeometry(0.165, 18, 14), white),
    head,
  );
  skull.scale.set(1.04, 1, 1);
  const band = cast(
    new THREE.Mesh(new THREE.TorusGeometry(0.158, 0.018, 6, 24), jacketDark),
    head,
  );
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.045;
  const glass = cast(
    new THREE.Mesh(
      new THREE.SphereGeometry(0.172, 18, 8, -1.0, 2.0, 1.25, 0.62),
      lens,
    ),
    head,
  );
  let eyes = false;
  const basis = new THREE.Matrix4(),
    x = new THREE.Vector3(),
    y = new THREE.Vector3(),
    z = new THREE.Vector3();
  return {
    root,
    /** From the rider's own eyes only the board and the arms are seen. */
    eyes(own: boolean) {
      eyes = own;
      const seen = new Set<THREE.Object3D>([...fore[0]!.parts, hands[0]!]);
      body.children.forEach((o) => (o.visible = !own || seen.has(o)));
    },
    look(style: Style) {
      rim.uRim.value.set(style.stars > 0.9 ? 0x6fa8ff : style.sun);
      rim.uRim.value.multiplyScalar(0.55);
    },
    pose(
      m: Moment,
      normal: THREE.Vector3,
      lean: number,
      crouch: number,
      t: number,
    ) {
      // Board on the snow, nose forward, tilted onto its edge
      x.set(m.dx, 0, m.dz);
      x.addScaledVector(normal, -x.dot(normal)).normalize();
      z.crossVectors(x, normal).normalize();
      y.crossVectors(z, x);
      basis.makeBasis(x, y, z);
      root.quaternion.setFromRotationMatrix(basis);
      root.rotateX(-lean);
      // On an edge one side goes down; the board stays above the snow.
      root.position.addScaledVector(
        normal,
        Math.abs(Math.sin(lean)) * 0.13 + 0.015,
      );
      const h = 0.86 - 0.3 * crouch,
        toe = -lean * 0.22,
        hip: P = [-0.03, h, -0.12 + toe],
        neck: P = [0.05, h + 0.52 - 0.08 * crouch, 0.03 + toe * 0.2],
        feet: P[] = [
          [0.27, 0.16, 0],
          [-0.27, 0.16, 0],
        ];
      feet.forEach((f, i) => {
        const s = i ? -1 : 1,
          knee: P = [s * 0.27, 0.16 + (h - 0.16) * 0.52, 0.12 + 0.16 * crouch],
          top: P = [hip[0] + s * 0.1, h, hip[2]];
        shins[i]!(f, knee);
        thighs[i]!(knee, top);
      });
      hips([hip[0] - 0.05, h, hip[2]], [hip[0] + 0.05, h + 0.06, hip[2]]);
      chest(
        [hip[0], h + 0.12, hip[2] + 0.02],
        [neck[0], neck[1] - 0.12, neck[2]],
      );
      collar(
        [neck[0], neck[1] - 0.05, neck[2]],
        [neck[0], neck[1] + 0.06, neck[2] + 0.01],
      );
      // Shoulders open towards the way, arms wide for balance
      const wide = 0.42 + 0.16 * crouch;
      [1, -1].forEach((s, i) => {
        const shoulder: P = [
            neck[0] + s * 0.19,
            neck[1] - 0.09,
            neck[2] + (s > 0 ? -0.03 : 0.03),
          ],
          elbow: P = [
            shoulder[0] + s * 0.24,
            shoulder[1] - 0.16 + 0.1 * crouch,
            shoulder[2] + 0.07,
          ],
          hand: P = [
            shoulder[0] + s * wide,
            shoulder[1] - 0.2 + 0.2 * crouch - s * lean * 0.18,
            shoulder[2] + 0.22,
          ];
        if (eyes && !i) {
          // The sleeve comes in from the lower edge of the view.
          elbow.splice(0, 3, 0.3, 0.9, 0.4);
          hand.splice(0, 3, 0.7, 1.05 - lean * 0.12, 0.33);
        }
        arms[i]!(shoulder, elbow);
        fore[i]!(elbow, hand);
        hands[i]!.position.set(...hand);
        hands[i]!.scale.set(1.25, 0.95, 0.9);
      });
      head.position.set(neck[0] + 0.02, neck[1] + 0.2, neck[2] + 0.03);
      head.rotation.set(lean * 0.6, 1.15, 0);
      let from: P = [neck[0] - 0.08, neck[1] + 0.02, neck[2] - 0.06];
      tail.forEach((part, i) => {
        const wave = Math.sin(t * 9 - i * 1.1),
          to: P = [
            from[0] - 0.17,
            from[1] + 0.03 * wave - 0.01,
            from[2] - 0.03 + 0.045 * Math.cos(t * 7 - i),
          ];
        part(from, to);
        from = to;
      });
    },
  };
}
