// post.js: the finishing pass. The scene renders into a multisampled half-float target (so lamp bulbs, lit windows
// and the sun can go brighter than white), bright parts are blurred at quarter resolution into a bloom, and the
// composite adds the bloom, rolls highlights off softly, lifts saturation a touch and darkens the corners.
import * as THREE from 'three';

const VERT = /* glsl */`varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function createPost(renderer) {
  const fine = matchMedia('(pointer: fine)').matches;
  const main = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: fine ? 4 : 0 });
  const half = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const a = half(), b = half();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new THREE.Mesh(geo), scene = new THREE.Scene();
  quad.frustumCulled = false; scene.add(quad);
  const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });

  const bright = pass(/* glsl */`
    uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold; varying vec2 vUv;
    void main() {
      vec3 c = vec3(0.0);
      for (int i = 0; i < 4; i++) { vec2 o = vec2(i == 1 || i == 3 ? 1.0 : -1.0, i >= 2 ? 1.0 : -1.0) * uTexel; c += texture2D(tSrc, vUv + o).rgb; }
      c *= 0.25;
      float l = max(c.r, max(c.g, c.b));
      gl_FragColor = vec4(c * smoothstep(uThreshold, uThreshold + 0.6, l), 1.0);
    }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0.9 } });

  const blur = pass(/* glsl */`
    uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tSrc, vUv).rgb * 0.227;
      c += (texture2D(tSrc, vUv + uDir * 1.385).rgb + texture2D(tSrc, vUv - uDir * 1.385).rgb) * 0.316;
      c += (texture2D(tSrc, vUv + uDir * 3.231).rgb + texture2D(tSrc, vUv - uDir * 3.231).rgb) * 0.070;
      gl_FragColor = vec4(c, 1.0);
    }`, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });

  const composite = pass(/* glsl */`
    uniform sampler2D tScene, tBloom; uniform float uBloom, uAspect; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom;
      vec3 over = max(c - 0.8, 0.0);                       // soft shoulder: highlights roll off instead of clipping
      c = min(c, 0.8) + 0.2 * (1.0 - exp(-over / 0.2));
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = max(mix(vec3(l), c, 1.07), 0.0);
      float v = length((vUv - 0.5) * vec2(uAspect, 1.0));
      c *= mix(1.0, 0.76, smoothstep(0.45, 1.15, v));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`, { tScene: { value: main.texture }, tBloom: { value: a.texture }, uBloom: { value: 0.6 }, uAspect: { value: 1 } });

  const draw = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(scene, camera); };

  return {
    setSize(w, h) {
      const dpr = renderer.getPixelRatio(), W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
      main.setSize(W, H);
      a.setSize(Math.ceil(W / 4), Math.ceil(H / 4)); b.setSize(Math.ceil(W / 4), Math.ceil(H / 4));
      bright.uniforms.uTexel.value.set(1 / W, 1 / H);
      composite.uniforms.uAspect.value = w / h;
    },
    // night: 0..1, blooms the lamps and windows harder after dark
    render(world, view, night = 0, bloomScale = 1) {
      renderer.setRenderTarget(main);
      renderer.render(world, view);
      bright.uniforms.tSrc.value = main.texture;
      bright.uniforms.uThreshold.value = 0.92 - 0.45 * night;
      draw(bright, a);
      for (const s of [1, 2]) {
        blur.uniforms.tSrc.value = a.texture; blur.uniforms.uDir.value.set(s / a.width, 0); draw(blur, b);
        blur.uniforms.tSrc.value = b.texture; blur.uniforms.uDir.value.set(0, s / a.height); draw(blur, a);
      }
      composite.uniforms.uBloom.value = (0.45 + 0.55 * night) * bloomScale;
      draw(composite, null);
    },
  };
}
