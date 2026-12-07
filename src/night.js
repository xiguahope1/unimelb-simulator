// night.js: street lamps after dark. A 1 px/m pool map that every campus material reads (lampLight() in look.js),
// so paths, lawns, walls and benches all pick up the same warm light, plus a glowing bulb sprite on every lamp head
// that the bloom pass turns into a soft halo. Both fade in with uNight.
import * as THREE from 'three';
import { U } from './look.js';

export function buildNight(lamps, field) {
  const { x0, z0, W, D } = field;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(W); canvas.height = Math.ceil(D);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, , z] of lamps) {
    const px = x - x0, pz = z - z0, r = 11;
    const g = ctx.createRadialGradient(px, pz, 0, px, pz, r);
    g.addColorStop(0, 'rgba(255,255,255,0.8)'); g.addColorStop(0.35, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(px - r, pz - r, r * 2, r * 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  U.uLamps.value = tex;
  U.uLampRect.value.set(x0, z0, W, D);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flat(), 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uNight: U.uNight, uScale: { value: 800 } },
    vertexShader: /* glsl */`
      uniform float uScale; varying float vFade;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(1.6 * uScale / -mv.z, 2.0, 90.0);
        vFade = 1.0 - smoothstep(250.0, 700.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uNight; varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-d * d * 18.0) * 2.4 + exp(-d * d * 4.0) * 0.35;
        gl_FragColor = vec4(vec3(1.0, 0.8, 0.52) * a * uNight * vFade, 1.0);
      }`,
  });
  const bulbs = new THREE.Points(geo, material);
  bulbs.frustumCulled = false;
  return {
    group: bulbs,
    resize: (h, fov) => { material.uniforms.uScale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2)); },
  };
}
