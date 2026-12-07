// look.js: THE place to make the campus yours.
//
// Everything visual comes from the one `palette` object below and the two shader chunks after it (two-tone light,
// fog). The defaults are a deliberately neutral "clay model": warm white walls, pale grey roofs, soft green ground,
// light blue sky. They exist so the starter renders; they are not a style. Before you ship, replace them with the
// look your campus's own people describe (see README "Make it yours"): wall and roof colours researched from photos,
// a sky and light that match the mood, maybe a different shade model entirely.
//
// Colours are sRGB hex here; THREE.Color converts them to linear for the shaders, and every material ends with the
// same fog() call so nothing pops out at distance.
import * as THREE from 'three';

export const palette = {
  // buildings (extruded OSM footprints)
  wall: '#c9aa7e',
  brick: '#a4604f',
  wallJitter: 0.035,
  roof: '#827b70',
  roofPitched: '#6d5950',
  trim: '#e5d1ac',
  base: '#a2988b',
  glass: '#526e76',
  // ground paint
  ground: '#a6ad82', grass: '#78a343', park: '#77a347', wood: '#53764b', pitch: '#79a142',
  water: '#719da8', path: '#ddd0b7', road: '#8e8e87', steps: '#aca99e', paving: '#c6bca9',
  // trees: crowns pick one of these, then jitter hue and value per tree
  crowns: ['#698940', '#577e49', '#8c9b52'], conifer: '#506d50', trunk: '#786b58',
  // the player
  body: '#e7d5a8', accent: '#335764',
  // sky and light
  skyTop: '#83b8e3', skyMid: '#b8daf0', horizon: '#e0eaf1', horizonSun: '#f8e5ce', sun: '#fff2d0',
  sunElevation: 19, sunAzimuth: 285,     // degrees; azimuth from north, clockwise
  sunTint: [1.14, 1.01, 0.82],
  shadeMul: [0.62, 0.68, 0.80],           // shade = albedo * shadeMul (cool, borrowed from the sky)
  bounce: [0.08, 0.06, 0.04],             // warm light bounced off the ground onto walls
  fog: [0.00022, 0.00008, 1 / 35, 0.9],   // distance density, height density, height falloff (1/m), max fog
  fogDesat: 0.15,
};

const v3 = a => new THREE.Vector3(...a);
const lin = hex => new THREE.Color(hex);
const sunDir = () => {
  const e = THREE.MathUtils.degToRad(palette.sunElevation), a = THREE.MathUtils.degToRad(palette.sunAzimuth);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); // -z is north
};

// Shared uniforms: every material spreads these in, so changing one value here changes the whole world.
export const U = {
  uSunDir: { value: sunDir() }, uSunTint: { value: v3(palette.sunTint) }, uShadeMul: { value: v3(palette.shadeMul) },
  uBounce: { value: v3(palette.bounce) }, uHorizon: { value: lin(palette.horizon) }, uHorizonSun: { value: lin(palette.horizonSun) },
  uFog: { value: new THREE.Vector4(...palette.fog) }, uFogDesat: { value: palette.fogDesat },
  uSkyTop: { value: lin(palette.skyTop) }, uSkyMid: { value: lin(palette.skyMid) }, uSunColor: { value: lin(palette.sun) },
};

// Two-tone lighting. One sun; each fragment is lit or in shade with a tight terminator. Shade multiplies the
// surface's own colour (it keeps its hue: red stays red, grass stays green) and never gets brighter than ~60% of lit.
// There are no shadow maps in the starter; `shadow` is there so you can plug one in (0 = in cast shadow, 1 = lit).
export const LIGHT = /* glsl */`
uniform vec3 uSunDir, uSunTint, uShadeMul, uBounce;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 twoTone(vec3 albedo, vec3 n, float shadow) {
  float ndl = dot(n, uSunDir);
  float lit = smoothstep(-0.05, 0.12, ndl) * shadow;
  float wall = 1.0 - abs(n.y);
  vec3 sun = albedo * uSunTint;
  vec3 form = albedo * mix(uShadeMul, vec3(0.80, 0.80, 0.86), 0.6) + albedo * uBounce * wall; // turned away: sees sky
  vec3 castShade = albedo * uShadeMul + albedo * uBounce * wall * 0.5;                            // in a cast shadow
  vec3 shade = ndl < 0.0 ? form : castShade;
  shade *= min(1.0, 0.6 * luma(sun) / max(luma(shade), 1e-4));
  sun *= mix(1.0, mix(0.82, 1.0, clamp(ndl, 0.0, 1.0)), wall); // two sunlit faces of a box still differ
  return mix(shade, sun, lit);
}`;

// Fog to the horizon colour: exponential distance fog plus analytic height fog, capped so far silhouettes survive.
// The fog colour is the sky's horizon colour in the view direction, so terrain melts into the sky dome (sky.js).
export const FOG = /* glsl */`
uniform vec3 uHorizon, uHorizonSun; uniform vec4 uFog; uniform float uFogDesat;
vec3 horizonColor(vec3 dir) {
  vec2 d = normalize(dir.xz + 1e-5), s = normalize(uSunDir.xz + 1e-5);
  return mix(uHorizon, uHorizonSun, pow(max(dot(d, s), 0.0), 4.0));
}
vec3 fog(vec3 col, vec3 wp) {
  vec3 v = wp - cameraPosition; float d = length(v), k = uFog.z;
  float fd = 1.0 - exp(-uFog.x * d);
  float hi = abs(v.y) > 0.01 ? (exp(-k * cameraPosition.y) - exp(-k * wp.y)) / (k * v.y) * d : exp(-k * cameraPosition.y) * d;
  float f = min(1.0 - (1.0 - fd) * exp(-uFog.y * max(hi, 0.0)), uFog.w);
  col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), uFogDesat * f);
  return mix(col, horizonColor(v / max(d, 1e-3)), f);
}`;

// One shared material for anything coloured per vertex (trees, the player, hand-built landmarks). Instanced meshes
// with instance colours multiply them in where the vertex attribute aTint says so. Share it: a new ShaderMaterial
// per object costs a program switch.
export function solidMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    vertexColors: true,
    vertexShader: /* glsl */`
      varying vec3 vCol, vN, vWorld;
      #ifdef USE_INSTANCING_COLOR
      attribute float aTint; // how much the per-instance colour applies (trees: crown 1, trunk 0)
      #endif
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        vCol = color;
        #ifdef USE_INSTANCING_COLOR
        vCol *= mix(vec3(1.0), instanceColor, aTint);
        #endif
        vec4 wp = m * vec4(position, 1.0); vWorld = wp.xyz;
        vN = normalize(mat3(m) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      varying vec3 vCol, vN, vWorld;
      void main() {
        gl_FragColor = vec4(fog(twoTone(vCol, normalize(vN), 1.0), vWorld), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// Paint a geometry with one colour as a vertex attribute (so differently coloured parts can be merged into one mesh).
export function paint(geo, hex) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
