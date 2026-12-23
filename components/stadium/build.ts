import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { around, BOX, inSides, random, RIM, rowY, tierOf } from "../../lib/bowl.ts";
import type { TierShape } from "../../lib/bowl.ts";

type Profile = [offset: number, y: number, shade?: number][];

/** Sweep a side-on outline round the bowl. Each edge gets its own normals, so concrete steps stay crisp. */
export function sweep(profile: Profile, from = 0, to = 1, segments = 288, repeat = 1) {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = [];
  const count = Math.max(2, Math.round(segments * (to - from)));
  for (let e = 0; e + 1 < profile.length; e++) {
    const [o0, y0, s0 = 1] = profile[e], [o1, y1, s1 = 1] = profile[e + 1];
    const run = o1 - o0, rise = y1 - y0, l = Math.hypot(run, rise);
    const start = position.length / 3;
    for (let i = 0; i <= count; i++) {
      const u = from + ((to - from) * i) / count, p = around(u, o0), q = around(u, o1);
      position.push(p.x, y0, p.z, q.x, y1, q.z);
      const out = -rise / l, up = run / l;
      for (let k = 0; k < 2; k++) normal.push(p.nx * out, up, p.nz * out);
      uv.push((i / count) * repeat, 0, (i / count) * repeat, 1);
      color.push(s0, s0, s0, s1, s1, s1);
      if (i < count) { const a = start + i * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}

/** The stretches of the bowl a tier covers. The club level only runs along the two long sides. */
export function ranges(shape: TierShape): [number, number][] {
  const found: [number, number][] = [];
  for (let b = 0; b < shape.blocks; b++) {
    if (!inSides(shape, (b + 0.5) / shape.blocks)) continue;
    const from = b / shape.blocks, to = (b + 1) / shape.blocks, last = found.at(-1);
    if (last && Math.abs(last[1] - from) < 1e-9) last[1] = to; else found.push([from, to]);
  }
  return found;
}
const steps = (shape: TierShape, covered: boolean): Profile => {
  const p: Profile = [];
  for (let r = 0; r < shape.rows; r++) {
    const shade = covered && r > shape.rows * 0.62 ? 1 - (r / shape.rows - 0.62) * 1.7 : 1;
    p.push([shape.offset + r * shape.depth, rowY(shape, r), shade], [shape.offset + (r + 1) * shape.depth, rowY(shape, r), shade]);
  }
  return p;
};

export function canvasTexture(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
const font = (weight: number, size: number) => `${weight} ${size}px "Archivo Variable", Arial, sans-serif`;

export function buildStands(boxAt: number) {
  const group = new THREE.Group();
  const concrete = new THREE.MeshLambertMaterial({ color: "#6b7c92", vertexColors: true, side: THREE.DoubleSide });
  const dark = new THREE.MeshLambertMaterial({ color: "#26364a", vertexColors: true, side: THREE.DoubleSide });
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => { const mesh = new THREE.Mesh(g, m); group.add(mesh); return mesh; };
  const lower = tierOf("lower"), club = tierOf("club"), upper = tierOf("upper");

  add(sweep([[-0.35, 0], [-0.35, 2.1], [0, 2.1], [0, 1.3]]), dark);
  add(sweep(steps(lower, true)), concrete);
  add(sweep([[18.1, 9.7, 0.5], [18.1, 11.2, 0.45], [19.4, 11.2, 0.6]]), dark);
  for (const [a, b] of ranges(club)) {
    add(sweep([[19.4, 11.2], [19.3, 12.5], [19.4, 11.6]], a, b), dark);
    add(sweep(steps(club, false), a, b), concrete);
  }
  const gap = 0.0235; // the opening for the one skybox that is built in full
  add(sweep([[24.4, 11.2, 0.35], [24.4, 18.3, 0.2]], boxAt + gap, boxAt + 1 - gap), dark);
  add(sweep([[24.4, 11.2, 0.35], [24.4, BOX.floor, 0.3]], boxAt - gap, boxAt + gap), dark);
  add(sweep([[24.4, 18.2, 0.3], [RIM, 18.2, 0.25]]), dark); // underside of the upper deck
  add(sweep(steps(upper, false)), concrete);
  add(sweep([[38.4, 29], [38.4, 31.4, 0.7], [RIM, 31.4, 0.7]]), dark);

  // Lit suites behind the club seats, with a gap where the skybox is built in full.
  const glass = new THREE.MeshBasicMaterial({ map: canvasTexture(1024, 128, (c) => {
    c.fillStyle = "#1b2635"; c.fillRect(0, 0, 1024, 128);
    const next = random(11);
    for (let i = 0; i < 8; i++) {
      const g = c.createLinearGradient(0, 10, 0, 120), warm = 0.55 + next() * 0.45;
      g.addColorStop(0, `rgba(255,214,150,${warm})`); g.addColorStop(1, `rgba(190,120,60,${warm * 0.45})`);
      c.fillStyle = g; c.fillRect(i * 128 + 5, 10, 118, 108);
      c.fillStyle = "rgba(16,22,32,.85)";
      for (let k = 0; k < 4; k++) if (next() < 0.7) { const x = i * 128 + 16 + next() * 90; c.beginPath(); c.arc(x, 62, 7, 0, 7); c.fill(); c.fillRect(x - 10, 70, 20, 50); }
    }
  }), side: THREE.DoubleSide });
  glass.map!.wrapS = THREE.RepeatWrapping;
  for (const [a, b] of ranges(club)) {
    const parts: [number, number][] = boxAt > a && boxAt < b ? [[a, boxAt - gap], [boxAt + gap, b]] : [[a, b]];
    for (const [x, y] of parts) add(sweep([[BOX.offset, BOX.floor], [BOX.offset, BOX.floor + BOX.height]], x, y, 288, Math.round((y - x) * 60)), glass);
  }

  // The light board on the front of the upper deck.
  const ribbon = canvasTexture(2048, 64, (c) => {
    c.fillStyle = "#0b2038"; c.fillRect(0, 0, 2048, 64);
    c.font = font(800, 44); c.textBaseline = "middle"; c.fillStyle = "#cfe8ff";
    const words = ["SEAWOLVES RUGBY", "SEATTLE", "SEAWOLVES RUGBY", "TAKE YOUR SEAT"];
    words.forEach((w, i) => { c.fillStyle = i % 2 ? "#6fd6c8" : "#e6f2ff"; c.fillText(w, 40 + i * 512, 34); });
  });
  ribbon.wrapS = THREE.RepeatWrapping;
  const board = new THREE.MeshBasicMaterial({ map: ribbon, side: THREE.DoubleSide, color: "#9db4cc" });
  add(sweep([[22.2, 17.6], [22.2, 19]], 0, 1, 288, 14), board);

  // Outer wall, fins and a slim lit roof ring.
  const wall = new THREE.MeshLambertMaterial({ color: "#34465c", vertexColors: true, side: THREE.DoubleSide, emissive: "#ffb870", emissiveIntensity: 0.85, emissiveMap: canvasTexture(512, 256, (c) => {
    c.fillStyle = "#000"; c.fillRect(0, 0, 512, 256);
    const next = random(5);
    for (let y = 0; y < 5; y++) for (let x = 0; x < 16; x++) if (next() < 0.62) { c.fillStyle = `rgba(255,${170 + next() * 60},${90 + next() * 70},${0.15 + next() * 0.5})`; c.fillRect(x * 32 + 4, 40 + y * 42, 24, 20); }
  }) });
  wall.emissiveMap!.wrapS = THREE.RepeatWrapping;
  add(sweep([[RIM, 31.4], [RIM + 1.5, 0]], 0, 1, 288, 26), wall);
  const roof = new THREE.MeshLambertMaterial({ color: "#5c6d86", vertexColors: true, side: THREE.DoubleSide });
  add(sweep([[33.5, 37.2, 0.95], [RIM + 3.5, 38.6, 0.8], [RIM + 3.5, 37.8, 0.6], [33.5, 36.5, 0.5], [33.5, 37.2, 0.9]]), roof);
  const ring = new THREE.MeshBasicMaterial({ color: "#ffffff", side: THREE.DoubleSide });
  add(sweep([[33.35, 36.45], [33.35, 37.0]]), ring);
  const fins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 38, 1.8), new THREE.MeshLambertMaterial({ color: "#5d7088" }), 112);
  const o = new THREE.Object3D();
  for (let i = 0; i < 112; i++) { const p = around(i / 112, RIM + 2.1); o.position.set(p.x, 19, p.z); o.rotation.y = Math.atan2(p.nx, p.nz); o.updateMatrix(); fins.setMatrixAt(i, o.matrix); }
  group.add(fins);
  return { group, ribbon, ring, glass, board, wall };
}

export function buildPitch() {
  const group = new THREE.Group(), S = 15, W = 142, H = 90;
  const texture = canvasTexture(W * S, H * S, (c) => {
    const X = (m: number) => (m + W / 2) * S, Z = (m: number) => (m + H / 2) * S;
    c.fillStyle = "#2f7a4b"; c.fillRect(0, 0, W * S, H * S);
    for (let i = -14; i < 14; i++) { c.fillStyle = i % 2 ? "#358553" : "#2a7045"; c.fillRect(X(i * 5), Z(-40), 5 * S, 80 * S); }
    const next = random(3);
    for (let i = 0; i < 26000; i++) { c.fillStyle = next() < 0.5 ? "rgba(255,255,220,.035)" : "rgba(0,25,12,.06)"; c.fillRect(next() * W * S, next() * H * S, 2 + next() * 5, 2 + next() * 5); }
    c.strokeStyle = c.fillStyle = "rgba(246,250,244,.93)"; c.lineWidth = 0.14 * S;
    const line = (x0: number, z0: number, x1: number, z1: number, dash: number[] = []) => { c.setLineDash(dash.map((d) => d * S)); c.beginPath(); c.moveTo(X(x0), Z(z0)); c.lineTo(X(x1), Z(z1)); c.stroke(); };
    c.strokeRect(X(-60), Z(-34), 120 * S, 68 * S);
    for (const x of [-50, 50, -28, 28, 0]) line(x, -34, x, 34);
    for (const x of [-10, 10]) line(x, -34, x, 34, [2, 2]);
    for (const x of [-45, 45]) line(x, -34, x, 34, [1, 4]);
    for (const z of [-29, 29, -19, 19]) line(-50, z, 50, z, [1, 9]);
  });
  const material = new THREE.MeshLambertMaterial({ map: texture, emissive: "#ffffff", emissiveMap: texture, emissiveIntensity: 0.16 });
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2), material);
  group.add(grass);

  const white = new THREE.MeshLambertMaterial({ color: "#f4f7f8", emissive: "#9fb4c4", emissiveIntensity: 0.25 });
  const pad = new THREE.MeshLambertMaterial({ color: "#1c4a72" });
  for (const x of [-50, 50]) {
    for (const z of [-2.8, 2.8]) {
      group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 13, 10).translate(x, 6.5, z), white));
      group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 2, 12).translate(x, 1, z), pad));
    }
    group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5.6, 8).rotateX(Math.PI / 2).translate(x, 3, 0), white));
  }
  const flags = [-50, -28, 0, 28, 50].flatMap((x) => [-34.6, 34.6].map((z) => new THREE.CylinderGeometry(0.025, 0.025, 1.3, 5).translate(x, 0.65, z)));
  group.add(new THREE.Mesh(mergeGeometries(flags), white));

  const board = canvasTexture(2048, 64, (c) => {
    ["SEAWOLVES RUGBY", "SEATTLE", "HOME MATCH", "TAKE YOUR SEAT"].forEach((w, i) => {
      c.fillStyle = ["#0f2c4a", "#1d6f69", "#0f2c4a", "#dfe9ee"][i]; c.fillRect(i * 512, 0, 512, 64);
      c.fillStyle = i === 3 ? "#0f2c4a" : "#f3f6ee"; c.font = font(800, 40); c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(w, i * 512 + 256, 34);
    });
  });
  board.wrapS = THREE.RepeatWrapping;
  const screens = new THREE.MeshBasicMaterial({ map: board, color: "#a7b6c4" }), rear = new THREE.MeshLambertMaterial({ color: "#31435a", side: THREE.BackSide });
  const panel = (length: number, repeat: number) => { const g = new THREE.PlaneGeometry(length, 0.95).translate(0, 0.5, 0); const uv = g.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repeat); return g; };
  const boards = [panel(104, 5).translate(0, 0, -39), panel(104, 5).rotateY(Math.PI).translate(0, 0, 39), ...[-1, 1].map((side) => panel(48, 2).rotateY(-side * Math.PI / 2).translate(side * 65.5, 0, 0))];
  for (const g of boards) group.add(new THREE.Mesh(g, screens), new THREE.Mesh(g, rear));
  return { group, material };
}

/** Thirty players working through phases, so there is something to watch from the seat. */
export function buildPlayers() {
  const group = new THREE.Group(), N = 30, next = random(77);
  const limb = (r: number, h: number, x: number, y: number, z = 0, rx = 0) => new THREE.CapsuleGeometry(r, h, 3, 7).rotateX(rx).translate(x, y, z).toNonIndexed();
  const shirt = mergeGeometries([limb(0.2, 0.42, 0, 1.2), limb(0.07, 0.3, 0.27, 1.22, 0.06, -0.5), limb(0.07, 0.3, -0.27, 1.22, 0.06, -0.5)]);
  const shorts = mergeGeometries([limb(0.13, 0.16, 0.1, 0.8), limb(0.13, 0.16, -0.1, 0.8)]);
  const skin = mergeGeometries([limb(0.08, 0.5, 0.11, 0.38, 0.06, 0.2), limb(0.08, 0.5, -0.11, 0.38, -0.06, -0.2), new THREE.SphereGeometry(0.125, 10, 8).translate(0, 1.68, 0).toNonIndexed()]);
  const parts = [shirt, shorts, skin].map((g) => { const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial(), N); m.frustumCulled = false; group.add(m); return m; });
  const home = new THREE.Color("#16406b"), away = new THREE.Color("#e9ecec"), c = new THREE.Color();
  const tones = ["#e8bd98", "#c78e63", "#8a5a3b", "#5a3a28"];
  for (let i = 0; i < N; i++) {
    parts[0].setColorAt(i, i < 15 ? home : away);
    parts[1].setColorAt(i, i < 15 ? c.set("#10243c") : c.set("#b3303c"));
    parts[2].setColorAt(i, c.set(tones[Math.floor(next() * 4)]));
  }
  // Four soft shadows each, one per floodlight tower. That is what a night match looks like.
  const star = canvasTexture(128, 128, (x) => {
    for (const a of [0.6, 2.54, 3.74, 5.68]) { x.save(); x.translate(64, 64); x.rotate(a); const g = x.createLinearGradient(0, 0, 60, 0); g.addColorStop(0, "rgba(0,12,6,.6)"); g.addColorStop(1, "rgba(0,12,6,0)"); x.fillStyle = g; x.beginPath(); x.ellipse(28, 0, 32, 7, 0, 0, 7); x.fill(); x.restore(); }
  });
  const shadow = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.4, 4.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: star, transparent: true, depthWrite: false }), N);
  shadow.frustumCulled = false; group.add(shadow);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10).scale(1, 1, 1.5), new THREE.MeshLambertMaterial({ color: "#fff6e0", emissive: "#fff0c8", emissiveIntensity: 0.4 }));
  group.add(ball);

  const rucks = [[-16, 9], [-6, -12], [7, 6], [19, -8], [29, 10], [12, -4], [-3, 14], [-14, -6]];
  const PHASE = 5.4, state = Array.from({ length: N }, () => ({ x: 0, z: 0, yaw: 0, speed: 0 })), o = new THREE.Object3D();
  const jitter = Array.from({ length: N }, () => [next() - 0.5, next() - 0.5, 0.85 + next() * 0.3]);
  function target(i: number, time: number): [number, number] {
    const phase = Math.floor(time / PHASE), part = (time % PHASE) / PHASE;
    const [ax, az] = rucks[phase % rucks.length], [bx, bz] = rucks[(phase + 1) % rucks.length];
    const way = bx >= ax ? 1 : -1, team = i < 15 ? 0 : 1, side = team === 0 ? -way : way, role = i % 15;
    const [jx, jz] = jitter[i], moving = part > 0.34;
    const cx = moving ? bx : ax, cz = moving ? bz : az;
    if (role < 5) return [cx + side * (0.6 + (role % 2) * 0.8) + jx * 0.6, cz + (role - 2) * 0.62 + jz * 0.4]; // the ruck
    if (role === 5) return [cx + side * 2.2, cz + 0.6]; // the scrum half
    const spread = role - 6, open = cz > 0 ? -1 : 1; // the line, fanned across the wide side
    const push = moving ? 0 : side * -2;
    return [cx + side * (team === 0 ? 4 + spread * 1.5 : 3.2 + spread * 0.35) + push + jx, Math.max(-33, Math.min(33, cz + open * (4 + spread * 5.2) + jz * 1.5))];
  }
  for (let i = 0; i < N; i++) { const [x, z] = target(i, 0); state[i] = { x, z, yaw: 0, speed: 0 }; }
  let time = 0;
  function step(dt: number) {
    time += dt;
    for (let i = 0; i < N; i++) {
      const s = state[i], [tx, tz] = target(i, time), dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz);
      const want = Math.min(6.8 * jitter[i][2], d * 1.7);
      s.speed += (want - s.speed) * Math.min(1, dt * 4);
      if (d > 0.01) { s.x += (dx / d) * Math.min(d, s.speed * dt); s.z += (dz / d) * Math.min(d, s.speed * dt); }
      if (d > 0.6) { const turn = Math.atan2(dx, dz) - s.yaw; s.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 7); }
      const stride = Math.sin(time * 11 + i * 2) * Math.min(1, s.speed / 5);
      o.position.set(s.x, Math.abs(stride) * 0.09, s.z);
      o.rotation.set(0.06 + Math.min(0.42, s.speed * 0.055) + (i % 15 < 5 && d < 0.7 ? 0.55 : 0), s.yaw, stride * 0.07, "YXZ");
      o.scale.setScalar(1.06); o.updateMatrix();
      for (const p of parts) p.setMatrixAt(i, o.matrix);
      o.position.y = 0.03; o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.updateMatrix();
      shadow.setMatrixAt(i, o.matrix);
    }
    for (const p of [...parts, shadow]) p.instanceMatrix.needsUpdate = true;
    // Out of the ruck, along the line, one pass at a time.
    const part = (time % PHASE) / PHASE, chain = [5, 6, 7, 8, 9], f = Math.max(0, Math.min(chain.length - 1.001, (part - 0.36) / 0.13));
    const a = state[chain[Math.floor(f)]], b = state[chain[Math.floor(f) + 1]], m = f % 1, e = m * m * (3 - 2 * m);
    ball.position.set(a.x + (b.x - a.x) * e, 1.05 + Math.sin(e * Math.PI) * 0.6, a.z + (b.z - a.z) * e);
    ball.rotation.x = time * 9;
  }
  step(0.001);
  return { group, step };
}

/** Inside the glass: where the season-pass holder's six club seats are. Built facing +z, toward the pitch. */
export function buildSkybox() {
  const group = new THREE.Group(), w = BOX.half, h = BOX.height, d = BOX.depth;
  const wood = canvasTexture(512, 256, (c) => { const next = random(8); for (let i = 0; i < 16; i++) { c.fillStyle = `hsl(${24 + next() * 8} 38% ${20 + next() * 8}%)`; c.fillRect(i * 32, 0, 31, 256); } });
  const mat = (color: string, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, ...extra });
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => { const mesh = new THREE.Mesh(g, m); group.add(mesh); return mesh; };
  add(new THREE.PlaneGeometry(w * 2, d).rotateX(-Math.PI / 2).translate(0, 0, -d / 2), mat("#2b3240", { emissive: "#20140c", emissiveIntensity: 0.7 }));
  add(new THREE.PlaneGeometry(w * 2, d).rotateX(Math.PI / 2).translate(0, h, -d / 2), mat("#3b4557", { emissive: "#3a2818", emissiveIntensity: 0.6 }));
  add(new THREE.PlaneGeometry(w * 2, h).translate(0, h / 2, -d), mat("#ffffff", { map: wood, emissive: "#ffffff", emissiveMap: wood, emissiveIntensity: 0.7 }));
  for (const s of [-1, 1]) add(new THREE.PlaneGeometry(d, h).rotateY(s * -Math.PI / 2).translate(s * w, h / 2, -d / 2), mat("#ffffff", { map: wood, emissive: "#ffffff", emissiveMap: wood, emissiveIntensity: 0.5 }));
  const strip = new THREE.MeshBasicMaterial({ color: "#ffd9a0" });
  for (const x of [-w + 0.5, w - 0.5]) add(new THREE.BoxGeometry(0.07, 0.03, d - 0.8).translate(x, h - 0.03, -d / 2), strip);
  const frame = mat("#1a2230");
  for (const x of [-w, -w / 3, w / 3, w]) add(new THREE.BoxGeometry(0.09, h, 0.12).translate(x, h / 2, 0), frame);
  add(new THREE.BoxGeometry(w * 2, 0.1, 0.14).translate(0, h, 0), frame);
  add(new THREE.BoxGeometry(w * 2, 0.08, 0.14).translate(0, 0.02, 0), frame);
  add(new THREE.BoxGeometry(w * 2 - 0.3, 0.05, 0.34).translate(0, 1.0, -0.3), mat("#4a3626", { emissive: "#6b4524", emissiveIntensity: 0.35 }));
  const sheen = canvasTexture(512, 128, (c) => { c.clearRect(0, 0, 512, 128); for (const [x, a] of [[60, 0.1], [130, 0.05], [330, 0.08], [400, 0.04]]) { c.fillStyle = `rgba(220,235,255,${a})`; c.beginPath(); c.moveTo(x, 128); c.lineTo(x + 70, 0); c.lineTo(x + 112, 0); c.lineTo(x + 42, 128); c.fill(); } });
  add(new THREE.PlaneGeometry(w * 2, h).translate(0, h / 2, 0.01), new THREE.MeshBasicMaterial({ map: sheen, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: "#ffe6c4" }));
  return group;
}
