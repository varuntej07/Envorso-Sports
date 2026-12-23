import * as THREE from "three";

export interface Eye { position: THREE.Vector3; yaw: number; pitch: number; fov: number }

/**
 * The guide's last step: painted stills laid over the live scene. Each picture hangs in space exactly where the
 * camera that exported it was looking, so it lines up at rest, softens at the edges, and fades once the view moves off.
 */
export function buildPhotos(urls: Record<string, string>, poseOf: (name: string) => Eye | undefined) {
  const scene = new THREE.Scene(), loader = new THREE.TextureLoader();
  const planes = Object.entries(urls).flatMap(([name, url]) => {
    const eye = poseOf(name);
    if (!eye) return [];
    const material = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { map: { value: null }, on: { value: 0 } },
      vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
      fragmentShader: `varying vec2 v; uniform sampler2D map; uniform float on;
        void main(){ vec2 e = smoothstep(vec2(0.0), vec2(0.07), min(v, 1.0 - v)); gl_FragColor = vec4(texture2D(map, v).rgb, on * e.x * e.y); }`,
    });
    const far = 40, h = 2 * far * Math.tan(THREE.MathUtils.degToRad(eye.fov / 2));
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry((h * 16) / 9, h), material);
    const ahead = new THREE.Vector3(Math.sin(eye.yaw) * Math.cos(eye.pitch), Math.sin(eye.pitch), Math.cos(eye.yaw) * Math.cos(eye.pitch));
    mesh.position.copy(eye.position).addScaledVector(ahead, far);
    mesh.lookAt(eye.position);
    mesh.visible = false;
    scene.add(mesh);
    const plane = { name, eye, material, mesh, ready: false };
    loader.load(url, (t) => { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; material.uniforms.map.value = t; plane.ready = true; },
      undefined, () => console.warn(`The photo ${url} could not be loaded, so the live stadium stays in view.`));
    return [plane];
  });
  return {
    /** Draw on top of the finished frame, without the scene's tone mapping. */
    draw(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, showing: string | null, now: Eye, dragged: number, dt: number) {
      let any = false;
      for (const p of planes) {
        const still = p.ready && p.name === showing && now.position.distanceTo(p.eye.position) < 0.05 && dragged < 0.1, on = p.material.uniforms.on;
        on.value += ((still ? 1 : 0) - on.value) * Math.min(1, dt * (still ? 2.4 : 10));
        p.mesh.visible = on.value > 0.01;
        any ||= p.mesh.visible;
      }
      if (!any) return false;
      const clear = renderer.autoClear;
      renderer.autoClear = false; renderer.setRenderTarget(null); renderer.render(scene, camera); renderer.autoClear = clear;
      return true;
    },
    dispose() { for (const p of planes) { p.mesh.geometry.dispose(); p.material.uniforms.map.value?.dispose(); p.material.dispose(); } },
  };
}
