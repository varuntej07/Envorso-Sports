import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { allPlaces, around, BOX, claim, rowOffset, rowY, seatsOf, tiers } from "../../lib/bowl.ts";
import type { Spot } from "../../lib/bowl.ts";
import { places } from "../../lib/places.ts";
import type { PlaceId, Tier } from "../../lib/places.ts";
import { buildPitch, buildPlayers, buildSkybox, buildStands, canvasTexture, ranges, sweep } from "./build.ts";
import { buildCartSeats, buildCrowd, makeUniforms } from "./crowd.ts";
import { buildPhotos } from "./photos.ts";
import { buildOutside, buildTowers, HAZE, LANE, TOWERS } from "./outside.ts";

export type Shot = { kind: "air" } | { kind: "seat"; place: PlaceId; sitting?: boolean } | { kind: "box"; place: PlaceId } | { kind: "away" };
export type Tone = "wait" | "held" | "call" | "done";
export interface HoverBlock { tier: Tier; block: number }
export interface Options {
  sold: Record<Tier, number>;
  /** Cuts instead of flights. */ still: boolean;
  /** The guide's clay mode, for exporting shots to paint over. */ clay: boolean;
  /** Play the floodlight opening. */ opening: boolean;
  /** Painted stills by shot name, if there are any. */ photos: Record<string, string>;
  onHover(hit: HoverBlock | null, x: number, y: number): void;
  onPick(place: PlaceId): void;
  /** Screen position of each cart marker, every frame. */
  onFrame(points: Record<PlaceId, { x: number; y: number; seen: boolean }>): void;
}
export type Stadium = ReturnType<typeof createStadium>;

const LIGHTS = 1; // layer of the cart markers, drawn again over a painted still
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const smooth = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp;
const tones: Record<Tone, string> = { wait: "#ffb23e", held: "#8fa3c4", call: "#c9b2ff", done: "#5fd08a" };

/** Deeper versions for the seats themselves, which bloom and would otherwise wash out to white. */
const lit: Record<Tone, string> = { wait: "#ff5f00", held: "#7f97c4", call: "#6d3cff", done: "#00b44a" };

export function createStadium(canvas: HTMLCanvasElement, options: Options) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: options.clay });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.info.autoReset = false;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(HAZE, 0.00088);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.12, 6000);
  const uniforms = makeUniforms();

  // Light: a cold sky and four warm-white towers that can be struck one at a time.
  const ambient = new THREE.HemisphereLight("#8fb0ea", "#26303f", 1.15);
  scene.add(ambient);
  const lights = TOWERS.map(([x, z]) => { const l = new THREE.DirectionalLight("#fff4e2", 0); l.position.set(x, 88, z); scene.add(l); return l; });

  const outside = buildOutside(), towers = buildTowers(), stands = buildStands(places.clubBox.around), pitch = buildPitch(), players = buildPlayers();
  scene.add(outside.group, towers.group, stands.group, pitch.group, players.group);

  // Seats, then the carts' own seats taken out of them.
  const small = Math.min(innerWidth, innerHeight) < 600;
  const seats = tiers.map((t) => seatsOf(t, options.sold[t.tier]));
  const spots = {} as Record<PlaceId, Spot>;
  for (const [id, place] of allPlaces) spots[id] = claim(place, seats[tiers.findIndex((t) => t.tier === place.tier)]);
  const seatColor: Record<Tier, string> = { lower: "#3d74b0", club: "#8a7ab8", upper: "#3b86a8" };
  const crowd = buildCrowd(tiers.map((t, i) => ({ seats: seats[i], rows: t.rows, covered: t.tier === "lower", seatColor: seatColor[t.tier] })), uniforms);
  let density = small ? 0.55 : 1;
  crowd.setDensity(density);
  scene.add(crowd.group);

  // Cart markers: lit seats and a shaft of light you can find from the air.
  const shaftMaterial = () => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { color: { value: new THREE.Color(tones.wait) }, on: { value: 0 }, time: uniforms.uTime },
    vertexShader: "varying float v; varying float e; void main(){ v = uv.y; vec4 p = modelViewMatrix * vec4(position,1.); e = abs(dot(normalize(normalMatrix * normal), normalize(-p.xyz))); gl_Position = projectionMatrix * p; }",
    fragmentShader: "varying float v; varying float e; uniform vec3 color; uniform float on, time; void main(){ float a = pow(clamp(1.0 - v, 0.0, 1.0), 1.7) * smoothstep(0.0, 0.8, e); gl_FragColor = vec4(color * 1.6, a * on * (0.78 + 0.08 * sin(time * 2.2))); }",
  });
  const soft = canvasTexture(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, "rgba(255,255,255,.9)"); g.addColorStop(0.4, "rgba(255,255,255,.35)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });
  const markers = {} as Record<PlaceId, { shaft: THREE.ShaderMaterial; mesh: THREE.Mesh; seats: ReturnType<typeof buildCartSeats>; halo: THREE.Sprite; top: THREE.Vector3; tone: Tone; on: number }>;
  for (const [id, place] of allPlaces) {
    const spot = spots[id], tier = tiers.findIndex((t) => t.tier === place.tier), s = seats[tier];
    crowd.hideSeats(tier, spot.index);
    const cart = buildCartSeats(spot.index.map((i) => ({ x: s.position[i * 3], y: s.position[i * 3 + 1], z: s.position[i * 3 + 2], yaw: s.yaw[i] })), uniforms);
    scene.add(cart.group);
    const shaft = shaftMaterial(), height = place.tier === "lower" ? 40 : 28, r = 0.75 + place.seats * 0.17;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.5, r, height, 28, 1, true).translate(0, height / 2, 0), shaft);
    mesh.position.set(spot.x, spot.y + 0.4, spot.z); mesh.renderOrder = 6; mesh.layers.enable(LIGHTS);
    scene.add(mesh);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.3 }));
    halo.position.set(spot.x, spot.y + 0.7, spot.z); halo.scale.set(2.4 + place.seats * 0.95, 2.6, 1);
    halo.layers.enable(LIGHTS); scene.add(halo);
    markers[id] = { shaft, mesh, seats: cart, halo, top: new THREE.Vector3(spot.x, spot.y + height * 0.62, spot.z), tone: "wait", on: 0 };
  }

  // The skybox behind the six club seats.
  const club = spots.clubBox, box = buildSkybox(), boxAt = around(places.clubBox.around, BOX.offset);
  box.position.set(boxAt.x, BOX.floor, boxAt.z); box.rotation.y = Math.atan2(-boxAt.nx, -boxAt.nz);
  scene.add(box);

  // Two scoreboards on the roof. They always name the match being looked at.
  const boardCanvas = document.createElement("canvas"); boardCanvas.width = 1024; boardCanvas.height = 416;
  const boardTexture = new THREE.CanvasTexture(boardCanvas); boardTexture.colorSpace = THREE.SRGBColorSpace; boardTexture.anisotropy = 8;
  function setBoard(big: string, small: string) {
    const c = boardCanvas.getContext("2d")!, face = '"Archivo Variable", Arial, sans-serif';
    c.fillStyle = "#0c2138"; c.fillRect(0, 0, 1024, 416);
    c.fillStyle = "#14385c"; c.fillRect(0, 300, 1024, 116);
    c.textAlign = "center"; c.textBaseline = "middle"; c.fontStretch = "expanded";
    let size = 190; do { c.font = `800 ${size}px ${face}`; size -= 6; } while (c.measureText(big).width > 940);
    c.fillStyle = "#f3f6ee"; c.fillText(big, 512, 156);
    c.font = `600 62px ${face}`; c.fillStyle = "#9fd8ff"; c.fillText(small, 512, 361);
    boardTexture.needsUpdate = true;
  }
  const screen = new THREE.MeshBasicMaterial({ map: boardTexture, color: "#c8d2dc" });
  for (const side of [-1, 1]) {
    const board = new THREE.Group();
    board.add(new THREE.Mesh(new THREE.BoxGeometry(35, 15.2, 1.2).translate(0, 0, -0.7), new THREE.MeshLambertMaterial({ color: "#22324a" })), new THREE.Mesh(new THREE.PlaneGeometry(33.6, 13.7), screen));
    board.position.set(side * 111, 47, 0); board.rotation.set(0, -side * Math.PI / 2, 0); board.rotateX(0.13);
    scene.add(board);
  }

  // Invisible slopes over each tier. A hit's place along the sweep gives the block, so the hover area is the block's own seats.
  const covers = tiers.flatMap((t) => ranges(t).map(([from, to]) => {
    const mesh = new THREE.Mesh(sweep([[t.offset, rowY(t, 0) + 0.9], [t.offset + t.rows * t.depth, rowY(t, t.rows - 1) + 0.9]], from, to, 320), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.updateMatrixWorld();
    return { mesh, shape: t, from, to };
  }));

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.7, 0.92);
  composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(new OutputPass());

  // ---- Camera ----
  interface Pose { position: THREE.Vector3; yaw: number; pitch: number; fov: number }
  const aim = (from: THREE.Vector3, to: THREE.Vector3) => { const d = to.clone().sub(from); return { yaw: Math.atan2(d.x, d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) }; };
  const pose = (from: [number, number, number], to: [number, number, number], fov: number): Pose => { const p = new THREE.Vector3(...from); return { position: p, ...aim(p, new THREE.Vector3(...to)), fov }; };
  const narrow = () => innerWidth / innerHeight < 0.9;
  function poseOf(shot: Shot): Pose {
    if (shot.kind === "air") return narrow() ? pose([-30, 230, 285], [0, 0, 26], 46) : pose([-46, 160, 222], [2, 0, 10], 37);
    if (shot.kind === "away") return pose([-150, 62, -112], [-268, 2, -262], 44);
    const s = spots[shot.place];
    if (shot.kind === "box") { const eye = new THREE.Vector3(0.7, 1.84, -2.35).applyMatrix4(box.matrixWorld); return pose(eye.toArray(), [s.x * 0.2, 1, s.z * 0.2], 62); }
    const upper = places[shot.place].tier === "upper";
    // Marketer: one row behind, so the empty seats are in the picture. Fan: in the seat itself.
    const back = shot.sitting ? -0.12 : upper ? 3.1 : 3.6, up = shot.sitting ? 1.3 : upper ? 3.6 : 3.3, tx = s.x * 0.12, tz = s.z * 0.12;
    // Step back along the line to the pitch, so the empty seats stay in the middle of the picture even in a corner.
    const l = Math.hypot(s.x - tx, s.z - tz), ox = shot.sitting ? s.nx : (s.x - tx) / l, oz = shot.sitting ? s.nz : (s.z - tz) / l;
    return pose([s.x + ox * back, s.y + up, s.z + oz * back], [tx, shot.sitting ? (upper ? 1 : -1) : upper ? -5 : -4, tz], shot.sitting ? 60 : 62);
  }
  box.updateMatrixWorld();

  const shots: [string, Shot][] = [["overview", { kind: "air" }], ["view-lower-bowl", { kind: "seat", place: "lowerCorner", sitting: true }], ["view-upper-deck", { kind: "seat", place: "upperEnd", sitting: true }], ["view-vip", { kind: "box", place: "clubBox" }]];
  const photos = options.clay ? null : buildPhotos(options.photos, (name) => { const found = shots.find(([n]) => n === name); return found && poseOf(found[1]); });
  let shot: Shot = { kind: "air" };
  const now = poseOf(shot), opening = pose([LANE[0], 9, LANE[1]], [40, 58, -20], 36);
  let flight: { from: Pose; to: Pose; via: [THREE.Vector3, THREE.Vector3]; t: number; seconds: number; look?: THREE.Vector3; done: () => void } | null = null;
  const shift = { x: 0, y: 0, tx: 0, ty: 0 }, glance = { yaw: 0, pitch: 0, tx: 0, ty: 0 }, drag = { yaw: 0, pitch: 0, vx: 0, vy: 0, on: false, moved: 0, x: 0, y: 0 };
  const mood = { crowd: 0, lights: 0, tl: 1 };
  const turn = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

  const arrived = () => {
    if (shot.kind === "seat") crowd.detailAround(now.position, shot.sitting ? 0.55 : 1.7, shot.sitting ? undefined : spots[shot.place], places[shot.place].seats * 0.33);
    else if (shot.kind === "box") crowd.detailAround(now.position);
  };
  /** "settled" runs when the camera gets there. A flight replaced on the way never calls it. */
  function go(next: Shot, instant = false, settled?: () => void) {
    const from: Pose = { position: now.position.clone(), yaw: now.yaw + drag.yaw, pitch: now.pitch + drag.pitch, fov: now.fov }, to = poseOf(next), was = shot;
    shot = next;
    Object.assign(drag, { yaw: 0, pitch: 0, vx: 0, vy: 0 });
    crowd.detailAround(null);
    const land = () => { arrived(); settled?.(); };
    if (options.still || instant) { flight = null; now.position.copy(to.position); Object.assign(now, { yaw: to.yaw, pitch: to.pitch, fov: to.fov }); land(); return; }
    const down = next.kind === "seat" || next.kind === "box", distance = from.position.distanceTo(to.position);
    const a = from.position.clone().lerp(to.position, 0.3), b = to.position.clone();
    let look: THREE.Vector3 | undefined;
    if (down) {
      const s = spots[next.place];
      look = new THREE.Vector3(s.x, s.y + 0.6, s.z);
      a.y = Math.max(a.y, was.kind === "air" ? a.y : 46);
      b.set(s.x - s.nx * 30, s.y + 17, s.z - s.nz * 30); // hang in front of the block, then settle into it
    } else { a.y = Math.max(a.y, 60); b.y = Math.max(b.y, 60); }
    flight = { from, to, via: [a, b], t: 0, seconds: next.kind === "air" ? 1.9 : Math.min(2.9, 2.1 + distance / 400), look, done: land };
  }

  /** The opening: floodlights strike one by one, the ground fills, the camera climbs over the rim. */
  let kickoff = options.still || options.clay || !options.opening ? -1 : 0;
  if (kickoff === 0) { Object.assign(now, { yaw: opening.yaw, pitch: opening.pitch, fov: opening.fov }); now.position.copy(opening.position); }
  else { mood.crowd = 1; mood.lights = 1; }
  const strike = [0.35, 0.75, 1.1, 1.4], KICKOFF = 4.4;

  // ---- Pointer ----
  const pointer = new THREE.Vector2(9, 9), ray = new THREE.Raycaster(), client = { x: 0, y: 0 };
  let hover: HoverBlock | null = null, dirty = false;
  const move = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    glance.tx = pointer.x; glance.ty = pointer.y; client.x = e.clientX; client.y = e.clientY; dirty = true;
    if (drag.on) { const k = now.fov / 900; drag.vx = (e.clientX - drag.x) * k * 0.017 * 3.4; drag.vy = (e.clientY - drag.y) * k * 0.017 * 3.4; drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y); drag.x = e.clientX; drag.y = e.clientY; drag.yaw += drag.vx; drag.pitch += drag.vy; }
  };
  const press = (e: PointerEvent) => { Object.assign(drag, { on: shot.kind !== "air", moved: 0, x: e.clientX, y: e.clientY }); if (drag.on) canvas.setPointerCapture(e.pointerId); };
  const release = () => { drag.on = false; };
  const leave = () => { pointer.set(9, 9); glance.tx = glance.ty = 0; dirty = true; };
  function nearestMarker(limit: number): PlaceId | null {
    let best: PlaceId | null = null, distance = limit;
    const r = canvas.getBoundingClientRect(), x = client.x - r.left, y = client.y - r.top;
    for (const [id] of allPlaces) {
      if (markers[id].on < 0.2) continue;
      const base = screenOf(spots[id] as unknown as THREE.Vector3), top = screenOf(markers[id].top), t = Math.max(0, Math.min(1, ((x - base.x) * (top.x - base.x) + (y - base.y) * (top.y - base.y)) / ((top.x - base.x) ** 2 + (top.y - base.y) ** 2 || 1)));
      const d = Math.hypot(x - base.x - t * (top.x - base.x), y - base.y - t * (top.y - base.y));
      if (d < distance) { distance = d; best = id; }
    }
    return best;
  }
  const click = () => { if (shot.kind !== "air" || kickoff >= 0 || flight) return; const id = nearestMarker(26); if (id) options.onPick(id); };
  canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerdown", press); canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release); canvas.addEventListener("pointerleave", leave); canvas.addEventListener("click", click);

  function pick() {
    dirty = false;
    let hit: HoverBlock | null = null;
    if (shot.kind === "air" && !flight && kickoff < 0 && Math.abs(pointer.x) <= 1) {
      ray.setFromCamera(pointer, camera);
      const first = ray.intersectObjects(covers.map((c) => c.mesh))[0];
      const cover = first && covers.find((c) => c.mesh === first.object);
      if (first?.uv && cover) {
        const u = cover.from + (cover.to - cover.from) * first.uv.x;
        hit = { tier: cover.shape.tier, block: cover.shape.firstBlock + Math.min(cover.shape.blocks - 1, Math.floor(u * cover.shape.blocks)) };
      }
      canvas.style.cursor = nearestMarker(26) ? "pointer" : "default";
    } else canvas.style.cursor = shot.kind === "air" ? "default" : drag.on ? "grabbing" : "grab";
    if (hit) uniforms.uHover.value = hit.block;
    hover = hit;
    options.onHover(hit, client.x, client.y);
  }

  // ---- Frame ----
  // Start from a pixel budget that a laptop's built-in graphics can hold, not from the screen's full density.
  let width = 1, height = 1, ratio = Math.min(devicePixelRatio, small ? 1.25 : 1.5, Math.sqrt(1.75e6 / (innerWidth * innerHeight)));
  function resize() {
    width = canvas.clientWidth || innerWidth; height = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(ratio); renderer.setSize(width, height, false);
    composer.setPixelRatio(ratio); composer.setSize(width, height);
    bloom.setSize((width * ratio) / 2, (height * ratio) / 2);
    camera.aspect = width / height;
    if (!flight && kickoff < 0) { const p = poseOf(shot); now.position.copy(p.position); Object.assign(now, { yaw: p.yaw, pitch: p.pitch, fov: p.fov }); }
  }
  const watcher = new ResizeObserver(resize); watcher.observe(canvas);

  const vector = new THREE.Vector3();
  function screenOf(p: { x: number; y: number; z: number }) {
    vector.set(p.x, p.y, p.z).project(camera);
    return { x: ((vector.x + 1) / 2) * width, y: ((1 - vector.y) / 2) * height, seen: vector.z < 1 };
  }
  const direction = new THREE.Vector3(), target = new THREE.Vector3(), point = new THREE.Vector3();
  function applyCamera(yaw: number, tilt: number) {
    direction.set(Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt));
    camera.position.copy(now.position); camera.lookAt(target.copy(now.position).add(direction));
    camera.fov = now.fov;
    camera.setViewOffset(width, height, shift.x * width, shift.y * height, width, height); // also updates the projection
    camera.updateMatrixWorld();
  }

  const frames: number[] = [];
  let slow = 0, last = performance.now(), running = true, id = 0, total = 0, frame = 0;
  function tick(time: number) {
    if (!running) return;
    id = requestAnimationFrame(tick);
    const raw = Math.max(0, time - last) / 1000, // the first frame can be stamped before the scene existed
      dt = Math.min(raw, 0.05);
    last = time; total += dt; frame++;
    uniforms.uTime.value = total;
    if (frame > 20 && raw < 0.5) { frames.push(raw * 1000); if (frames.length > 90) frames.shift(); }

    // Too slow for this machine: fewer pixels first, then a thinner crowd.
    if (frames.length === 90 && frame % 90 === 0 && !document.hidden) {
      const mean = frames.reduce((a, b) => a + b) / 90;
      if (mean > 19 && slow < 8) {
        slow++; frames.length = 0;
        if (ratio > 0.7) { ratio = Math.max(0.65, ratio - 0.12); resize(); } else { density = Math.max(0.4, density - 0.25); crowd.setDensity(density); }
      }
    }

    if (kickoff >= 0) {
      kickoff += dt;
      strike.forEach((s, i) => { const t = kickoff - s; const flicker = t < 0 ? 0 : t < 0.07 ? 0.9 : t < 0.15 ? 0.1 : t < 0.2 ? 0.7 : t < 0.27 ? 0.25 : smooth(t, 0.27, 0.9); towers.set(i, flicker); lights[i].intensity = flicker * 1.02; });
      mood.lights = smooth(kickoff, 0.4, 2.2); mood.crowd = smooth(kickoff, 0.9, 3.9);
      const t = ease(Math.min(1, Math.max(0, (kickoff - 0.5) / (KICKOFF - 0.5)))), end = poseOf({ kind: "air" });
      const c1 = new THREE.Vector3(-292, 78, 214), c2 = new THREE.Vector3(-150, 150, 252);
      now.position.copy(bezier(opening.position, c1, c2, end.position, t));
      now.yaw = turn(opening.yaw, end.yaw, smooth(t, 0, 1)); now.pitch = lerp(opening.pitch, end.pitch, smooth(t, 0.12, 0.95)); now.fov = lerp(opening.fov, end.fov, t);
      if (kickoff > KICKOFF) { kickoff = -1; dirty = true; }
    } else {
      mood.lights += (mood.tl - mood.lights) * Math.min(1, dt * 2.6);
      for (let i = 0; i < 4; i++) { towers.set(i, mood.lights); lights[i].intensity = mood.lights * 1.02; }
    }
    uniforms.uPresence.value = mood.crowd;
    ambient.intensity = 0.62 + 0.5 * mood.lights;
    pitch.material.emissiveIntensity = 0.04 + 0.13 * mood.lights;
    stands.ring.color.setScalar(0.25 + 2.1 * mood.lights); stands.board.color.set("#9db4cc").multiplyScalar(0.25 + 0.75 * mood.lights); screen.color.set("#c8d2dc").multiplyScalar(0.35 + 0.65 * mood.lights);

    if (flight) {
      flight.t = Math.min(1, flight.t + dt / flight.seconds);
      const t = ease(flight.t), { from, to, via } = flight;
      now.position.copy(bezier(from.position, via[0], via[1], to.position, t));
      if (flight.look) {
        const seat = aim(now.position, flight.look), enter = smooth(flight.t, 0, 0.38), settle = smooth(flight.t, 0.5, 0.97);
        now.yaw = turn(turn(from.yaw, seat.yaw, enter), to.yaw, settle); now.pitch = lerp(lerp(from.pitch, seat.pitch, enter), to.pitch, settle);
      } else { now.yaw = turn(from.yaw, to.yaw, smooth(t, 0, 1)); now.pitch = lerp(from.pitch, to.pitch, smooth(t, 0, 1)); }
      now.fov = lerp(from.fov, to.fov, t);
      if (flight.t === 1) { const done = flight.done; flight = null; done(); }
    }
    if (uniforms.uWave.value >= 0) { uniforms.uWave.value += dt; if (uniforms.uWave.value > 4.2) uniforms.uWave.value = -1; }
    uniforms.uHoverMix.value += ((hover ? 1 : 0) - uniforms.uHoverMix.value) * Math.min(1, dt * 14);

    shift.x += (shift.tx - shift.x) * Math.min(1, dt * 4.5); shift.y += (shift.ty - shift.y) * Math.min(1, dt * 4.5);
    const calm = options.still ? 0 : 1, air = shot.kind === "air";
    glance.yaw += (glance.tx * -0.045 - glance.yaw) * Math.min(1, dt * 3); glance.pitch += (glance.ty * 0.022 - glance.pitch) * Math.min(1, dt * 3);
    if (!drag.on) { drag.vx *= 0.92; drag.vy *= 0.92; drag.yaw += drag.vx; drag.pitch += drag.vy; }
    drag.yaw = THREE.MathUtils.clamp(drag.yaw, -1.25, 1.25); drag.pitch = THREE.MathUtils.clamp(drag.pitch, -0.5, 0.45);
    const drift = air && kickoff < 0 && !flight ? Math.sin(total * 0.13) * 0.012 * calm : 0;
    applyCamera(now.yaw + drag.yaw + glance.yaw * calm * (air ? 0.4 : 1) + drift, now.pitch + drag.pitch + glance.pitch * calm * (air ? 0.4 : 1));

    if (!options.still) players.step(dt);
    players.group.visible = mood.crowd > 0.4;
    stands.ribbon.offset.x = total * 0.012 * calm;
    const points = {} as Record<PlaceId, { x: number; y: number; seen: boolean }>;
    for (const [placeId] of allPlaces) {
      const m = markers[placeId];
      const want = kickoff >= 0 ? smooth(kickoff, 3, 4.2) : air ? 1 : 0;
      m.on = options.still ? want : m.on + (want - m.on) * Math.min(1, dt * 4);
      m.shaft.uniforms.on.value = m.on * (m.tone === "held" ? 0.5 : 1); m.mesh.visible = m.on > 0.01 && !options.clay; m.halo.visible = !options.clay;
      points[placeId] = screenOf(m.top);
    }
    options.onFrame(points);
    if (dirty && frame % 2 === 0) pick();
    renderer.info.reset();
    composer.render();
    // A hover needs the live seats, so the still steps aside for it.
    const name = flight || kickoff >= 0 || hover || narrow() ? null : shots.find(([, s]) => JSON.stringify(s) === JSON.stringify(shot))?.[0] ?? null;
    if (photos?.draw(renderer, camera, name, now, Math.hypot(drag.yaw, drag.pitch), dt)) {
      camera.layers.set(LIGHTS); renderer.autoClear = false; renderer.render(scene, camera); renderer.autoClear = true; camera.layers.set(0); // cart lights stay live
    }
  }
  function bezier(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, t: number) {
    const k = 1 - t;
    return point.set(0, 0, 0).addScaledVector(a, k * k * k).addScaledVector(b, 3 * k * k * t).addScaledVector(c, 3 * k * t * t).addScaledVector(d, t * t * t).clone();
  }

  setBoard("SEATTLE", "TAKE YOUR SEAT");
  if (options.clay) { uniforms.uClay.value = 1; bloom.strength = 0.25; }
  resize();
  id = requestAnimationFrame(tick);

  // ---- The guide's clay shots: P saves this view, O saves them all ----
  async function save(name: string) {
    const before = { width, height, x: shift.x, y: shift.y };
    shift.x = shift.y = 0; // a still is the plain camera, without the page's sideways nudge
    renderer.setPixelRatio(1); renderer.setSize(2560, 1440, false); composer.setPixelRatio(1); composer.setSize(2560, 1440);
    width = 2560; height = 1440; camera.aspect = 16 / 9; applyCamera(now.yaw, now.pitch); composer.render();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    width = before.width; height = before.height; shift.x = before.x; shift.y = before.y; resize();
    if (!blob) throw Error(`Could not save ${name}.`);
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${name}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function saveAll() { for (const [name, s] of shots) { go(s, true); await save(name); await new Promise((r) => setTimeout(r, 350)); } go({ kind: "air" }, true); }

  return {
    go, setBoard, save, saveAll,
    skip() { if (kickoff >= 0) kickoff = KICKOFF; },
    /** Move the picture aside for a panel. Fractions of the screen. */
    setShift(x: number, y: number) { shift.tx = x; shift.ty = y; if (options.still) { shift.x = x; shift.y = y; } },
    /** How bright the floodlights are, 0 to 1. */
    setLights(light: number) { mood.tl = light; },
    setMarker(place: PlaceId, tone: Tone, filled: boolean) {
      const m = markers[place]; m.tone = tone;
      m.shaft.uniforms.color.value.set(tones[tone]); m.seats.glow.emissive.set(lit[tone]); m.seats.glow.emissiveIntensity = filled ? 0.2 : tone === "held" ? 0.6 : 2.2; m.halo.material.color.set(tones[tone]); m.halo.material.opacity = filled || tone === "held" ? 0 : 0.15;
      m.seats.fill(filled);
    },
    wave(place: PlaceId) { if (options.still) return; uniforms.uWaveAt.value.set(spots[place].x, spots[place].z); uniforms.uWave.value = 0; },
    stats: () => ({ fps: frames.length ? 1000 / (frames.reduce((a, b) => a + b) / frames.length) : 0, ratio, density, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, gpu: (() => { const gl = renderer.getContext(), x = gl.getExtension("WEBGL_debug_renderer_info"); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : "unknown"; })() }),
    dispose() {
      running = false; cancelAnimationFrame(id); watcher.disconnect();
      canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerdown", press); canvas.removeEventListener("pointerup", release);
      canvas.removeEventListener("pointercancel", release); canvas.removeEventListener("pointerleave", leave); canvas.removeEventListener("click", click);
      scene.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Sprite) { o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose(); } });
      photos?.dispose(); composer.dispose(); renderer.dispose(); renderer.forceContextLoss();
    },
  };
}
