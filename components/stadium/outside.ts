import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { random } from "../../lib/bowl.ts";
import { canvasTexture } from "./build.ts";

export const HAZE = "#4d6488";
/** Ground track of the opening shot: from x, z to x, z. */
export const LANE = [-318, 196, -90, 48] as const;

/** Blue hour: a cold sky, one warm band low behind the mountain. */
export function buildOutside() {
  const group = new THREE.Group(), next = random(42);
  const peak = Math.atan2(-0.4, 0.917); // the mountain's bearing: over the rim in the opening shot, beside the scoreboard from the upper deck

  const sky = new THREE.Mesh(new THREE.SphereGeometry(3200, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { peak: { value: peak } },
    vertexShader: "varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: `varying vec3 d; uniform float peak;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      void main(){
        vec3 n = normalize(d); float h = max(n.y, 0.0), a = atan(n.z, n.x) - peak; a = abs(atan(sin(a), cos(a)));
        vec3 top = vec3(0.012,0.028,0.085), mid = vec3(0.055,0.13,0.30), low = vec3(0.16,0.24,0.42);
        vec3 c = mix(low, mid, smoothstep(0.0,0.26,h)); c = mix(c, top, smoothstep(0.2,0.85,h));
        float warm = exp(-h * 13.0) * exp(-a * a * 0.75);
        c += vec3(1.0,0.42,0.16) * warm * 0.72 + vec3(0.55,0.25,0.35) * exp(-h * 6.0) * exp(-a * a * 0.5) * 0.22;
        vec2 g = floor(vec2(atan(n.z,n.x) * 260.0, n.y * 260.0));
        c += step(0.9977, hash(g)) * smoothstep(0.22,0.6,h) * 0.35;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  group.add(sky);

  const ridge = (radius: number, height: number, rough: number, color: string, snow: boolean, seed: number) => {
    const n = 360, position: number[] = [], colors: number[] = [], index: number[] = [], low = new THREE.Color(HAZE), c = new THREE.Color(color), white = new THREE.Color("#a9bcd8");
    const wave = random(seed), p = Array.from({ length: 7 }, (_, i) => [2 + i * 5 + Math.floor(wave() * 4), wave() * 7, 1 / (1 + i * 0.8)]);
    const rings = snow ? 9 : 1;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, off = Math.atan2(Math.sin(a - peak), Math.cos(a - peak));
      let y = height * (0.55 + p.reduce((s, [f, o, w]) => s + Math.sin(a * f + o) * w * 0.16, 0) * rough);
      if (snow) y += 430 * Math.max(0, 1 - Math.abs(off) / 0.36) ** 1.45 + 26 * Math.sin(off * 46) * Math.max(0, 1 - Math.abs(off) / 0.34);
      for (let k = 0; k <= rings; k++) {
        const f = k / rings;
        position.push(Math.cos(a) * radius, y * f - 12, Math.sin(a) * radius);
        const high = snow ? THREE.MathUtils.smoothstep(y * f, 230 + 45 * Math.sin(a * 90) + 30 * Math.sin(a * 37), 330 + 40 * Math.sin(a * 61)) : 0;
        const mixed = low.clone().lerp(c, Math.min(1, f * 1.6)).lerp(white, high * (off > -0.02 ? 0.85 : 0.5));
        colors.push(mixed.r, mixed.g, mixed.b);
        if (i < n && k < rings) { const s = i * (rings + 1) + k; index.push(s, s + 1, s + rings + 1, s + 1, s + rings + 2, s + rings + 1); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(index);
    group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false })));
  };
  ridge(2400, 150, 1, "#2b4064", true, 9);
  ridge(1500, 62, 1.2, "#1f3352", false, 4);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(2600, 64).rotateX(-Math.PI / 2).translate(0, -0.12, 0), new THREE.MeshLambertMaterial({ color: "#1c2c3a" }));
  const apron = new THREE.Mesh(new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2).scale(158, 1, 132).translate(0, -0.06, 0), new THREE.MeshLambertMaterial({ map: canvasTexture(1024, 1024, (c) => {
    const g = c.createRadialGradient(512, 512, 300, 512, 512, 512); g.addColorStop(0, "#5c5a5c"); g.addColorStop(0.7, "#4b4d54"); g.addColorStop(1, "#1c2c3a"); c.fillStyle = g; c.fillRect(0, 0, 1024, 1024);
  }) }));
  group.add(ground, apron);

  // Conifers, thinning toward the forecourt, and nothing on the roads.
  const tree = mergeGeometries([new THREE.ConeGeometry(3.3, 7, 7).translate(0, 5, 0), new THREE.ConeGeometry(2.8, 6.6, 7).rotateY(0.4).translate(0, 8.4, 0), new THREE.ConeGeometry(2.15, 6.2, 7).rotateY(0.9).translate(0, 11.6, 0), new THREE.ConeGeometry(1.4, 6, 7).translate(0, 14.8, 0)]);
  const spots: [number, number, number][] = [];
  // Leave the opening shot a clear lane to the ground, framed by trees on both sides.
  const [fx, fz, tx, tz] = LANE, lane = Math.hypot(tx - fx, tz - fz);
  const inLane = (x: number, z: number) => { const t = ((x - fx) * (tx - fx) + (z - fz) * (tz - fz)) / lane, off = Math.abs((x - fx) * (tz - fz) - (z - fz) * (tx - fx)) / lane; return t > -30 && t < lane && off < 13 + Math.max(0, t) * 0.34; };
  while (spots.length < 2600) {
    const a = next() * Math.PI * 2, r = 175 + next() ** 1.4 * 900, x = Math.cos(a) * r, z = Math.sin(a) * r * 0.95;
    const road = Math.min(Math.abs(x + z * 0.35 - 30), Math.abs(z - x * 0.22 - 190), Math.abs(z + 210 + x * 0.1));
    if (road < 13 || Math.hypot((x + 262) / 74, (z + 250) / 58) < 1 || (z > 135 && Math.abs(x) < 120 && z < 235) || inLane(x, z)) continue;
    spots.push([x, z, 0.6 + next() * 0.95]);
  }
  const trees = new THREE.InstancedMesh(tree, new THREE.MeshLambertMaterial({ color: "#ffffff", flatShading: true }), spots.length), o = new THREE.Object3D(), c = new THREE.Color();
  spots.forEach(([x, z, s], i) => { o.position.set(x, -0.5, z); o.scale.set(s, s * (0.85 + next() * 0.5), s); o.rotation.y = next() * 6; o.updateMatrix(); trees.setMatrixAt(i, o.matrix); trees.setColorAt(i, c.setHSL(0.43 + next() * 0.07, 0.34, 0.07 + next() * 0.07)); });
  group.add(trees);

  // Street lamps and car lights along the roads.
  const lamps: number[] = [], tint: number[] = [];
  const lamp = (x: number, z: number, y: number, color: string, k = 1) => { if (Math.hypot(x / 150, z / 126) < 1) return; lamps.push(x, y, z); c.set(color).multiplyScalar(k); tint.push(c.r, c.g, c.b); };
  for (let i = -46; i < 46; i++) {
    const s = i * 21;
    lamp(30 - s * 0.35 + 9, s, 7, "#ffb066"); lamp(s, 190 + s * 0.22 - 9, 7, "#ffb066"); lamp(s, -210 - s * 0.1 + 9, 7, "#ffb066");
    for (let k = 0; k < 2; k++) { const q = s + next() * 21; lamp(30 - q * 0.35 - 2, q, 1, "#fff1d6", 0.8); lamp(q, 190 + q * 0.22 + 2, 1, "#ff3b30", 0.7); lamp(q, -210 - q * 0.1 + 2, 1, "#fff1d6", 0.7); }
  }
  for (let i = 0; i < 170; i++) { const a = next() * 6.283, r = 420 + next() * 900; lamp(Math.cos(a) * r, Math.sin(a) * r, 4, next() < 0.7 ? "#ffc27a" : "#cfe2ff", 0.5 + next() * 0.4); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(lamps, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(tint, 3));
  const dot = canvasTexture(64, 64, (x) => { const r = x.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.18, "rgba(255,255,255,.75)"); r.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = r; x.fillRect(0, 0, 64, 64); });
  const glow = new THREE.PointsMaterial({ map: dot, size: 6, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  // Test depth a few metres nearer the camera, so the road does not slice the glow in half.
  glow.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <fog_vertex>", "#include <fog_vertex>\n vec4 nearer = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.5, 9.0 / length(mvPosition.xyz))), 1.0); gl_Position.z = nearer.z / nearer.w * gl_Position.w;"); };
  group.add(new THREE.Points(g, glow));

  // Another club's ground, still dark. The one cart that is not for this stadium belongs there.
  const other = new THREE.Group(), stand = new THREE.MeshLambertMaterial({ color: "#4c5d74" });
  other.add(new THREE.Mesh(new THREE.PlaneGeometry(108, 66).rotateX(-Math.PI / 2).translate(0, 0.05, 0), new THREE.MeshLambertMaterial({ map: canvasTexture(1080, 660, (x) => {
    x.fillStyle = "#2b5a42"; x.fillRect(0, 0, 1080, 660); x.strokeStyle = "rgba(235,242,236,.75)"; x.lineWidth = 3; x.strokeRect(40, 30, 1000, 600);
    for (const l of [90, 310, 540, 770, 990]) { x.beginPath(); x.moveTo(l, 30); x.lineTo(l, 630); x.stroke(); }
  }) })));
  const rake: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) for (let r = 0; r < 9; r++) rake.push(new THREE.BoxGeometry(s < 0 ? 96 : 60, 0.7 + r * 0.7, 1.1).translate(0, (0.7 + r * 0.7) / 2, s * (39 + r * 1.1)));
  rake.push(new THREE.BoxGeometry(100, 0.5, 13).translate(0, 12, -45));
  for (let i = 0; i < 6; i++) rake.push(new THREE.BoxGeometry(0.4, 12, 0.4).translate(-45 + i * 18, 6, -49));
  for (const x of [-50, 50]) for (const z of [-2.8, 2.8]) rake.push(new THREE.BoxGeometry(0.2, 12, 0.2).translate(x, 6, z));
  other.add(new THREE.Mesh(mergeGeometries(rake), stand));
  other.position.set(-262, 0, -250); other.rotation.y = 0.35;
  group.add(other);
  return { group, otherAt: other.position, trees };
}

export const TOWERS: [number, number][] = [[-127, 92], [127, 92], [127, -92], [-127, -92]];

/** Four towers, a bank of lamps on each, and a haze of light under them. */
export function buildTowers() {
  const group = new THREE.Group(), lampMaterials: THREE.MeshBasicMaterial[] = [], hazes: THREE.ShaderMaterial[] = [];
  const steel = new THREE.MeshLambertMaterial({ color: "#7d8ea5" });
  for (const [x, z] of TOWERS) {
    const tower = new THREE.Group(), legs: THREE.BufferGeometry[] = [];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) legs.push(new THREE.CylinderGeometry(0.16, 0.34, 58, 5).translate(a * 1.4, 29, b * 1.4));
    for (let y = 4; y < 58; y += 6) legs.push(new THREE.BoxGeometry(2.9, 0.16, 0.16).translate(0, y, 1.4), new THREE.BoxGeometry(0.16, 0.16, 2.9).translate(1.4, y, 0));
    tower.add(new THREE.Mesh(mergeGeometries(legs), steel));
    const head = new THREE.Group();
    head.add(new THREE.Mesh(new THREE.BoxGeometry(17, 9.5, 0.6), new THREE.MeshLambertMaterial({ color: "#2b3a4e" })));
    const material = new THREE.MeshBasicMaterial({ color: "#000000", fog: false });
    const lamps = new THREE.InstancedMesh(new THREE.CircleGeometry(0.8, 14), material, 28), m = new THREE.Matrix4();
    for (let i = 0; i < 28; i++) lamps.setMatrixAt(i, m.makeTranslation(-7 + (i % 7) * 2.33, -3.4 + Math.floor(i / 7) * 2.27, 0.34));
    head.add(lamps);
    head.position.y = 61; head.lookAt(new THREE.Vector3(-x * 0.9, -58, -z * 0.9)); // local aim: the far side of the pitch
    tower.add(head);
    tower.position.set(x, 0, z);
    group.add(tower);
    lampMaterials.push(material);

    const from = new THREE.Vector3(x, 61, z), to = new THREE.Vector3(x * 0.05, 0, z * 0.05), length = from.distanceTo(to);
    const haze = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { on: { value: 0 } },
      vertexShader: "varying float v; varying float e; void main(){ v = uv.y; vec4 p = modelViewMatrix * vec4(position,1.); e = abs(dot(normalize(normalMatrix * normal), normalize(-p.xyz))); gl_Position = projectionMatrix * p; }",
      fragmentShader: "varying float v; varying float e; uniform float on; void main(){ gl_FragColor = vec4(vec3(0.75,0.86,1.0), on * 0.045 * pow(clamp(v, 0.0, 1.0), 2.4) * smoothstep(0.0,0.75,e)); }",
    });
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(6, 44, length, 40, 1, true).translate(0, -length / 2, 0), haze);
    cone.position.copy(from);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().sub(from).normalize());
    cone.renderOrder = 5;
    group.add(cone);
    hazes.push(haze);
  }
  return { group, set(i: number, on: number) { lampMaterials[i].color.setRGB(3.4 * on, 3.3 * on, 3.0 * on); hazes[i].uniforms.on.value = on; } };
}
