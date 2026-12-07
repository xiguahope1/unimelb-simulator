// sky.js: a painted gradient sky dome. Horizon -> mid -> zenith, a little deeper on the side away from the sun, a
// soft halo and a sun (or moon) disc, drifting clouds, and stars after dark. The horizon uses the same
// horizonColor() as the fog (look.js), so terrain and buildings melt into the sky with no seam. It follows the camera.
import * as THREE from 'three';
import { U, LIGHT, FOG } from './look.js';

export function buildSky() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(7000, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { ...U },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      uniform vec3 uSkyTop, uSkyMid, uSunColor;
      uniform float uStars, uClouds, uTime;
      varying vec3 vDir;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float h31(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0), sd = max(dot(d, uSunDir), 0.0);
        vec3 hor = horizonColor(d);
        vec3 sky = h < 0.18 ? mix(hor, uSkyMid, smoothstep(0.0, 0.18, h)) : mix(uSkyMid, uSkyTop, smoothstep(0.18, 0.85, h));
        sky *= mix(0.92, 1.0, 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(uGlowDir.xz + 1e-5))); // deeper away from the sun

        // stars: one candidate per cell of a 3D lattice, twinkling, gone near the hazy horizon
        if (uStars > 0.01 && d.y > 0.0) {
          vec3 p = d * 260.0, c = floor(p), f = fract(p) - 0.5;
          float r = h31(c);
          vec3 j = vec3(h31(c + 1.3), h31(c + 2.7), h31(c + 4.1)) - 0.5;
          float star = step(0.93, r) * smoothstep(0.22, 0.0, length(f - j * 0.5));
          star *= (0.55 + 0.45 * sin(uTime * (1.0 + r * 3.0) + r * 40.0)) * mix(0.5, 1.6, fract(r * 13.0));
          sky += vec3(0.85, 0.9, 1.0) * star * uStars * smoothstep(0.02, 0.3, d.y);
        }

        // halo and disc (the moon after dark)
        float night = uNight;
        sky += uSunColor * (mix(0.25, 0.06, night) * pow(sd, mix(16.0, 60.0, night)) + smoothstep(mix(0.9993, 0.99955, night), mix(0.9996, 0.99975, night), sd) * mix(1.6, 1.1, night));

        // clouds on a flat layer, lit from the sun side
        if (d.y > 0.0 && uClouds > 0.01) {
          vec2 uv = d.xz / (d.y + 0.12) * 1.4 + vec2(uTime * 0.006, uTime * 0.002);
          float n = fbm(uv), n2 = fbm(uv * 2.1 + 3.0);
          float cover = smoothstep(1.02 - uClouds * 0.75, 1.32 - uClouds * 0.55, n + n2 * 0.35);
          cover *= smoothstep(0.0, 0.22, d.y);
          float toward = pow(max(dot(normalize(d.xz + 1e-5), normalize(uGlowDir.xz + 1e-5)), 0.0), 3.0);
          vec3 base = mix(hor, vec3(dot(uSkyMid, vec3(0.33))), 0.25) * mix(1.12, 1.45, night);
          vec3 lit = mix(base, uSunColor * mix(1.05, 0.35, night), 0.35 + 0.35 * toward);
          vec3 cloud = mix(lit, base * 0.82, smoothstep(0.4, 1.0, n2));
          sky = mix(sky, cloud, cover * 0.92);
        }
        gl_FragColor = vec4(sky, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return { mesh, update: cam => mesh.position.copy(cam) };
}
