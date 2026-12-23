import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { random } from "../../lib/bowl.ts";
import type { Seats } from "../../lib/bowl.ts";

/** Shared by every seat and person, so a hover, a wave or an empty ground is one number, not 30,000 edits. */
export const makeUniforms = () => ({
  uTime: { value: 0 },
  uPresence: { value: 0 }, // 0 is an empty ground, 1 is the real sell-through
  uWave: { value: -1 }, // seconds since a wave began, below 0 is off
  uWaveAt: { value: new THREE.Vector2() },
  uHover: { value: -1 },
  uHoverMix: { value: 0 },
  uClay: { value: 0 },
});
export type CrowdUniforms = ReturnType<typeof makeUniforms>;

function crowdMaterial(uniforms: CrowdUniforms, person: boolean) {
  const material = new THREE.MeshLambertMaterial();
  // Three.js shares compiled shaders between materials whose hook has the same source text. These two differ only by `person`.
  material.customProgramCacheKey = () => (person ? "person" : "seat");
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute float aSeed; attribute float aBlock;
        uniform float uTime, uPresence, uWave, uHover, uHoverMix; uniform vec2 uWaveAt;
        varying float vHover, vWave;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec3 seat = instanceMatrix[3].xyz;
        vHover = abs(aBlock - uHover) < 0.5 ? uHoverMix : 0.0;
        float ring = distance(seat.xz, uWaveAt) - uWave * 58.0;
        vWave = uWave < 0.0 ? 0.0 : exp(-ring * ring / 110.0) * smoothstep(4.0, 2.4, uWave);
        ${person ? `transformed *= smoothstep(0.0, 0.14, uPresence * 1.14 - aSeed);
        transformed.y += vWave * 0.5 + sin(uTime * (1.2 + aSeed * 2.2) + aSeed * 50.0) * 0.018;` : ""}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying float vHover, vWave; uniform float uClay;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${person ? "0.10,0.09,0.14" : "0.30,0.27,0.40"}), uClay);`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.42,0.72,1.0) * vHover * ${person ? "0.22" : "0.95"} + vec3(1.0,0.82,0.5) * vWave * ${person ? "0.22" : "0.05"};`);
  };
  return material;
}

/** A box without the sides nobody can see. Thirty thousand seats make each one count. Sides: 0 +x, 1 -x, 2 top, 3 bottom, 4 front, 5 rear. */
function box(w: number, h: number, d: number, hidden: number[]) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.setIndex(Array.from(g.index!.array).filter((_, i) => !hidden.includes(Math.floor(i / 6))));
  g.clearGroups();
  return g;
}
function seatGeometry() {
  const pad = box(0.5, 0.07, 0.44, [3, 5]).translate(0, 0.44, 0.04);
  const back = box(0.5, 0.42, 0.06, [3]).translate(0, 0.68, -0.2);
  return mergeGeometries([pad, back]);
}
const farBody = () => mergeGeometries([
  new THREE.CylinderGeometry(0.15, 0.24, 0.62, 5, 1, true).translate(0, 0.78, 0),
  box(0.36, 0.16, 0.42, [3, 5]).translate(0, 0.52, 0.2),
]);
const farHead = () => {
  const g = new THREE.IcosahedronGeometry(0.138, 0);
  g.setAttribute("normal", new THREE.Float32BufferAttribute(Float32Array.from(g.getAttribute("position").array, (v) => v / 0.138), 3)); // round shading on twenty faces
  return g.translate(0, 1.27, 0.03);
};

function nearBody() {
  const profile = [[0, 0.44], [0.22, 0.46], [0.235, 0.6], [0.225, 0.8], [0.215, 0.95], [0.17, 1.05], [0.075, 1.1], [0.06, 1.16]].map(([x, y]) => new THREE.Vector2(x, y));
  const torso = new THREE.LatheGeometry(profile, 14).scale(1, 1, 0.72);
  const arm = (side: number) => new THREE.CapsuleGeometry(0.058, 0.3, 3, 7).rotateX(-0.62).rotateZ(side * 0.14).translate(side * 0.25, 0.82, 0.08);
  const fore = (side: number) => new THREE.CapsuleGeometry(0.05, 0.22, 3, 6).rotateX(-1.35).rotateY(side * -0.35).translate(side * 0.21, 0.66, 0.27);
  const thigh = (side: number) => new THREE.CapsuleGeometry(0.085, 0.3, 2, 6).rotateX(Math.PI / 2).translate(side * 0.11, 0.53, 0.24);
  return mergeGeometries([torso, arm(1), arm(-1), fore(1), fore(-1), thigh(1), thigh(-1)].map((g) => (g.index ? g.toNonIndexed() : g)));
}
const nearHead = () => mergeGeometries([
  new THREE.SphereGeometry(0.115, 14, 10).scale(0.92, 1.12, 1),
  new THREE.SphereGeometry(0.03, 6, 5).translate(0.105, -0.01, 0), new THREE.SphereGeometry(0.03, 6, 5).translate(-0.105, -0.01, 0),
].map((g) => g.toNonIndexed())).translate(0, 1.27, 0.03);
/** Hair or a knitted hat: a cap over the back and top of the head. */
const nearHair = () => new THREE.SphereGeometry(0.121, 18, 10, 0, Math.PI * 2, 0, 1.7).scale(0.94, 1.12, 1.04).rotateX(-0.42).translate(0, 1.285, 0.018);

const jackets = ["#1c3a5e", "#1c3a5e", "#24557a", "#3fa7a0", "#e8edf0", "#2b3340", "#39424f", "#5b6470", "#7b2f3a", "#4b5a45", "#8b7b68", "#20262f"].map((c) => new THREE.Color(c));
const skins = ["#f0c9a8", "#dfae86", "#c78e63", "#a06b45", "#7a4d32", "#553523"].map((c) => new THREE.Color(c));
const hats = ["#1c3a5e", "#3fa7a0", "#20262f", "#3a2a20", "#5a4030", "#8a6a45", "#15181d", "#d9dee2", "#9a9da0"].map((c) => new THREE.Color(c));

const dummy = new THREE.Object3D();
function place(x: number, y: number, z: number, yaw: number, scale = 1, lean = 0) {
  dummy.position.set(x, y, z);
  dummy.rotation.set(lean, yaw, 0, "YXZ");
  dummy.scale.setScalar(scale);
  dummy.updateMatrix();
  return dummy.matrix;
}
function extras(mesh: THREE.InstancedMesh, seeds: Float32Array, blocks: Float32Array) {
  mesh.geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1));
  mesh.geometry.setAttribute("aBlock", new THREE.InstancedBufferAttribute(blocks, 1));
  mesh.frustumCulled = false;
  return mesh;
}

/** Rows under an overhang are darker, rows near the pitch catch the lights. Cheaper than shadows, and still. */
const shadeOf = (row: number, rows: number, covered: boolean) => (covered && row > rows * 0.62 ? 1 - (row / rows - 0.62) * 1.5 : 1) * (0.86 + 0.14 * (1 - row / rows));

export function buildCrowd(tiers: { seats: Seats; rows: number; covered: boolean; seatColor: string }[], uniforms: CrowdUniforms) {
  const group = new THREE.Group(), next = random(20261222);
  const seatMaterial = crowdMaterial(uniforms, false), personMaterial = crowdMaterial(uniforms, true);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0), color = new THREE.Color();
  const people: { x: number; y: number; z: number; yaw: number; seed: number; block: number; shade: number }[] = [];
  const seatMeshes: THREE.InstancedMesh[] = [];

  for (const { seats, rows, covered, seatColor } of tiers) {
    const mesh = new THREE.InstancedMesh(seatGeometry(), seatMaterial, seats.count);
    const seeds = new Float32Array(seats.count), tint = new THREE.Color(seatColor);
    for (let i = 0; i < seats.count; i++) {
      const x = seats.position[i * 3], y = seats.position[i * 3 + 1], z = seats.position[i * 3 + 2];
      const shade = shadeOf(seats.row[i], rows, covered);
      seeds[i] = next();
      mesh.setMatrixAt(i, place(x, y, z, seats.yaw[i]));
      mesh.setColorAt(i, color.copy(tint).multiplyScalar(shade * (0.9 + seeds[i] * 0.2)));
      if (seats.taken[i]) people.push({ x, y, z, yaw: seats.yaw[i], seed: seeds[i], block: seats.block[i], shade });
    }
    seatMeshes.push(extras(mesh, seeds, seats.block));
    group.add(mesh);
  }

  // Shuffled, so drawing fewer people on a small screen thins the whole crowd evenly.
  for (let i = people.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [people[i], people[j]] = [people[j], people[i]]; }
  const looks = people.map(() => ({ jacket: Math.floor(next() * jackets.length), skin: Math.floor(next() * skins.length), hat: Math.floor(next() * hats.length), scale: 0.93 + next() * 0.14, turn: (next() - 0.5) * 0.7, lean: (next() - 0.35) * 0.12 }));
  const seeds = Float32Array.from(people, (p) => p.seed), blocks = Float32Array.from(people, (p) => p.block);
  const body = extras(new THREE.InstancedMesh(farBody(), personMaterial, people.length), seeds, blocks);
  const head = extras(new THREE.InstancedMesh(farHead(), personMaterial, people.length), seeds, blocks);
  const matrixOf = (i: number) => place(people[i].x, people[i].y, people[i].z, people[i].yaw + looks[i].turn, looks[i].scale, looks[i].lean);
  people.forEach((p, i) => {
    const m = matrixOf(i);
    body.setMatrixAt(i, m); head.setMatrixAt(i, m);
    body.setColorAt(i, color.copy(jackets[looks[i].jacket]).multiplyScalar(p.shade * 1.1));
    head.setColorAt(i, color.copy(next() < 0.45 ? hats[looks[i].hat] : skins[looks[i].skin]).multiplyScalar(p.shade));
  });
  group.add(body, head);

  // Close to the camera the simple figures are swapped for detailed ones.
  const NEAR = 340;
  const nearSeeds = new Float32Array(NEAR), nearBlocks = new Float32Array(NEAR);
  const near = [nearBody(), nearHead(), nearHair()].map((g) => {
    const mesh = extras(new THREE.InstancedMesh(g, personMaterial, NEAR), nearSeeds, nearBlocks);
    mesh.count = 0;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NEAR * 3), 3);
    group.add(mesh);
    return mesh;
  });
  let swapped: number[] = [];

  return {
    group,
    setDensity(share: number) { body.count = head.count = Math.floor(people.length * share); },
    /** Take the ordinary seats out where the glowing cart seats go. */
    hideSeats(tier: number, index: number[]) {
      for (const i of index) seatMeshes[tier].setMatrixAt(i, zero);
      seatMeshes[tier].instanceMatrix.needsUpdate = true;
    },
    /** Swap in detailed figures near the camera, and clear the line of sight from it to the empty seats. */
    detailAround(eye: THREE.Vector3 | null, clear = 0, seat?: { x: number; y: number; z: number }, halfWidth = 0) {
      for (const i of swapped) { const m = matrixOf(i); body.setMatrixAt(i, m); head.setMatrixAt(i, m); }
      swapped = [];
      if (eye) {
        const found = people.map((p, i) => ({ i, d: Math.hypot(p.x - eye.x, p.y + 1 - eye.y, p.z - eye.z) })).filter((p) => p.d < 16 && p.i < body.count).sort((a, b) => a.d - b.d);
        let n = 0;
        for (const { i, d } of found) {
          swapped.push(i);
          body.setMatrixAt(i, zero); head.setMatrixAt(i, zero);
          if (d < clear || n >= NEAR || (seat && standsBetween(people[i], eye, seat, clear * 0.75 + halfWidth))) continue;
          const m = matrixOf(i), look = looks[i];
          near.forEach((mesh) => mesh.setMatrixAt(n, m));
          near[0].setColorAt(n, color.copy(jackets[look.jacket]).multiplyScalar(people[i].shade));
          near[1].setColorAt(n, color.copy(skins[look.skin]).multiplyScalar(people[i].shade));
          near[2].setColorAt(n, color.copy(hats[look.hat]).multiplyScalar(people[i].shade));
          nearSeeds[n] = people[i].seed; nearBlocks[n] = people[i].block;
          n++;
        }
        for (const mesh of near) {
          mesh.count = n; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true;
          mesh.geometry.getAttribute("aSeed").needsUpdate = true; mesh.geometry.getAttribute("aBlock").needsUpdate = true;
        }
      } else for (const mesh of near) mesh.count = 0;
      body.instanceMatrix.needsUpdate = head.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Is this person between the camera and the seats? Only counts people behind the seats, never beside or in front. */
function standsBetween(p: { x: number; z: number }, eye: { x: number; z: number }, seat: { x: number; z: number }, width: number) {
  const dx = seat.x - eye.x, dz = seat.z - eye.z, l = Math.hypot(dx, dz), t = ((p.x - eye.x) * dx + (p.z - eye.z) * dz) / l;
  return t > -0.6 && t < l - 0.3 && Math.abs((p.x - eye.x) * dz - (p.z - eye.z) * dx) / l < width;
}

/** The seats a fan left. Lit from inside, and filled with people once the fan buys. */
export function buildCartSeats(spots: { x: number; y: number; z: number; yaw: number }[], uniforms: CrowdUniforms) {
  const group = new THREE.Group();
  const glow = new THREE.MeshLambertMaterial({ color: "#5a3a12", emissive: "#ffb23e", emissiveIntensity: 1 });
  const seats = new THREE.InstancedMesh(seatGeometry(), glow, spots.length);
  spots.forEach((s, i) => seats.setMatrixAt(i, place(s.x, s.y, s.z, s.yaw)));
  const material = crowdMaterial(uniforms, true), seeds = new Float32Array(spots.length), blocks = new Float32Array(spots.length).fill(-9);
  const people = [nearBody(), nearHead(), nearHair()].map((g, part) => {
    const mesh = extras(new THREE.InstancedMesh(g, material, spots.length), seeds, blocks);
    spots.forEach((s, i) => {
      mesh.setMatrixAt(i, place(s.x, s.y, s.z, s.yaw, 1 - (i % 3) * 0.05));
      mesh.setColorAt(i, [jackets[(i * 3 + 3) % jackets.length], skins[(i * 2 + 1) % skins.length], hats[(i * 4 + 1) % hats.length]][part]);
    });
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  });
  group.add(seats);
  return { group, glow, fill(on: boolean) { for (const p of people) p.visible = on; } };
}
