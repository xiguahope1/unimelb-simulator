// buildings.js: building volumes extruded from surveyed or OpenStreetMap footprints.
//
// - Each building stands on a level pad: the median ground height along its outline. Walls start below the lowest
//   ground point so nothing floats on a slope; facade details are measured from the pad so doors and floors line up.
// - Flat roofs get a parapet. roof:shape gabled / hipped / pyramidal get a simple pitched roof over the footprint's
//   minimum-area rectangle (only when the footprint is close to that rectangle; otherwise flat).
// - Everything is batched into ~250 m chunks: one merged geometry and one draw call per chunk, all sharing ONE
//   ShaderMaterial. The shader draws windows, floor lines, a base course and a cornice band from per-vertex attributes
//   (no textures, no extra geometry), and fades the detail out with distance before it can shimmer.
// - Landmark ids (src/landmarks/) are skipped here; they still collide via their footprint.
import * as THREE from 'three';
import { U, LIGHT, FOG, palette } from './look.js';
import { toPts, hash, area, Grid } from './geom.js';

const CHUNK = 250;
const SMALL = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'shed', 'garage', 'hut', 'cabin']);

// Per vertex: position, normal, color, aFac (u along the wall, v above the pad, wall top above the pad, kind),
// aStyle (floor height, window width, bay width, span of whole bays). kind 0 = roof, 1 = facade, 2 = plain wall.
class Batch {
  constructor() { this.P = []; this.N = []; this.C = []; this.F = []; this.S = []; }
  tri(verts, n, col, fac = [], style = NO_STYLE) { // verts: [[x, y, z], [u, v]?]
    for (const [p, uv] of verts) {
      this.P.push(...p); this.N.push(...n); this.C.push(...col);
      this.F.push(uv ? uv[0] : 0, uv ? uv[1] : 0, fac[0] ?? 0, fac[1] ?? 0); this.S.push(...style);
    }
  }
  quad(a, b, c, d, n, col, fac, style) { this.tri([a, b, c, a, c, d], n, col, fac, style); }
  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.F, 4));
    g.setAttribute('aStyle', new THREE.Float32BufferAttribute(this.S, 4));
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  }
}
const NO_STYLE = [3.6, 0, 1, 0];
const rgb = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };

// Outward wall normal of edge a->b (outer rings are counter-clockwise in x/z, holes the other way; fetch_campus.py
// orients them), so this points away from the solid for both.
const outward = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [dz / L, 0, -dx / L]; };

// Miter-offset a ring by d metres toward its solid side.
function inset(r, d) {
  return r.map((p, i) => {
    const n1 = outward(r[(i - 1 + r.length) % r.length], p), n2 = outward(p, r[(i + 1) % r.length]);
    let mx = n1[0] + n2[0], mz = n1[2] + n2[2]; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
    const k = d / Math.max(0.5, mx * n1[0] + mz * n1[2]);
    return [p[0] - mx * k, p[1] - mz * k];
  });
}

// Walls of one ring from y0 to y1. Window bays are centred on each wall, so corners never cut a window in half.
function walls(B, r, y0, y1, base, top, col, kind, style) {
  const bay = style[2];
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.05) continue;
    const count = Math.max(0, Math.floor((L - 1) / bay)), o = (L - count * bay) / 2, st = [style[0], style[1], bay, count * bay];
    const v0 = y0 - base, v1 = y1 - base;
    B.quad([[a[0], y0, a[1]], [-o, v0]], [[b[0], y0, b[1]], [L - o, v0]], [[b[0], y1, b[1]], [L - o, v1]], [[a[0], y1, a[1]], [-o, v1]],
      outward(a, b), col, [top, kind === 1 ? kind + hash(`${a[0]},${a[1]}`) * 0.49 : kind], st);
  }
}

function cap(B, rings, y, col, down = false) {
  const V = THREE.Vector2, contour = rings[0].map(p => new V(p[0], p[1])), holes = rings.slice(1).map(r => r.map(p => new V(p[0], p[1])));
  const all = [contour, ...holes].flat();
  for (const triangle of THREE.ShapeUtils.triangulateShape(contour, holes)) {
    const face = down ? triangle.reverse() : triangle;
    B.tri(face.map(i => [[all[i].x, y, all[i].y]]), [0, down ? -1 : 1, 0], col);
  }
}

// Minimum-area rectangle over the convex hull edges: [cx, cz, ux, uz (long axis), L, W].
function obb(r) {
  let best = null;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.5) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const p of r) { const s = p[0] * ux + p[1] * uz, t = -p[0] * uz + p[1] * ux; s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
    if (!best || (s1 - s0) * (t1 - t0) < best.A) best = { A: (s1 - s0) * (t1 - t0), ux, uz, s: (s0 + s1) / 2, t: (t0 + t1) / 2, L: s1 - s0, W: t1 - t0 };
  }
  if (!best) return null;
  const { ux, uz, s, t } = best, cx = s * ux - t * uz, cz = s * uz + t * ux;
  return best.L >= best.W ? [cx, cz, ux, uz, best.L, best.W, best.A] : [cx, cz, -uz, ux, best.W, best.L, best.A];
}

// Gabled, hipped or pyramidal roof over the rectangle, ridge along the long axis, 0.4 m overhang.
function pitchedRoof(B, box, shape, eave, rise, wallCol, roofCol, base) {
  const [cx, cz, ux, uz, L0, W0] = box, ov = 0.4, L = L0 / 2 + ov, W = W0 / 2 + ov;
  const at = (s, t, y) => [cx + ux * s - uz * t, eave + y, cz + uz * s + ux * t];
  const half = shape === 'gabled' ? L : shape === 'pyramidal' ? 0 : Math.max(0, L - W);
  const ridge = rise * (W / (W0 / 2)); // the overhang continues the slope down past the eave line
  const yE = rise - ridge;
  const face = (a, b, c, d) => { // planar quad (or triangle when c == d), normal from its corners
    const e1 = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), e2 = new THREE.Vector3(...c).sub(new THREE.Vector3(...a));
    let n = e1.cross(e2).normalize(); if (n.y < 0) n.negate();
    B.tri([[a], [b], [c]], n.toArray(), roofCol);
    if (c !== d) B.tri([[a], [c], [d]], n.toArray(), roofCol);
  };
  const r0 = at(-half, 0, rise), r1 = at(half, 0, rise);
  face(at(-L, -W, yE), at(L, -W, yE), r1, r0);
  face(at(L, W, yE), at(-L, W, yE), r0, r1);
  if (shape === 'gabled') { // gable end walls, on the wall plane
    for (const sgn of [-1, 1]) {
      const a = at(sgn * L0 / 2, -W0 / 2, 0), b = at(sgn * L0 / 2, W0 / 2, 0), c = at(sgn * L0 / 2, 0, rise);
      B.tri([[a, [0, a[1] - base]], [b, [0, b[1] - base]], [c, [0, c[1] - base]]], [ux * sgn, 0, uz * sgn], wallCol, [0, 2]);
    }
  } else {
    face(at(L, -W, yE), at(L, W, yE), r1, r1);
    face(at(-L, W, yE), at(-L, -W, yE), r0, r0);
  }
}

// What Parkville is actually built of. OSM rarely says (47 of ~3,300 buildings carry building:material), so known
// buildings are matched by name, then by OSM material, then by type, then a campus-flavoured default.
const STONE = '#c9aa7e', BLUESTONE = '#6e6c68', RED = '#a4604f', BROWN = '#8a5f4a', TAN = '#b08a68', CREAM = '#d6c6a4',
  CONCRETE = '#b5afa4', DARKCON = '#8f8a82', WHITE = '#dcd8cf', GLASS = '#7d939b', RENDER = '#cdbfa6', POLY = '#9a5b45';
const BY_NAME = [
  [/Old Quadrangle|Old Arts|Old Physics|Old Geology|Old Law|Deanery|Horsfall Chapel|Newman (College|Chapel)|Kenny|Donovan/i, STONE],
  [/Ormond College|Leeper|Bishops'|Behan|Clarke's|Dining Hall|Sharwood|Kitchens|Summer House|Jeopardy|Old Warden/i, BLUESTONE],
  [/1888 Building|Grainger|Old Microbiology|Old Metallurgy|Old Engineering|Gatekeeper|University House|Old Agriculture|Queen's College|Prince Alfred|Clyde Hotel/i, POLY],
  [/Wilson Hall|Walter Boas|Beaurepaire|Melba Hall/i, CREAM],
  [/Melbourne Connect|Lofts|Doherty|Kenneth Myer|Peter Doherty|Cancer Centre|Student Pavilion|Spot|FBE|Arts & Cultural|Sidney Myer|Royal Elizabeth|Seasons|UniLodge|Business School|Gateway|Graduate House/i, GLASS],
  [/Raymond Priestley|John Medley|Alan Gilbert|Thomas Cherry|McCoy|Royal Melbourne Hospital|Medical Building|Clinical/i, DARKCON],
  [/Redmond Barry|Babel|Elisabeth Murdoch|David Caro|Baldwin Spencer|Chemistry|Biosciences|Electrical|Infrastructure Engineering|Mechanical|Food & Nutrition|Building 1[0-9][0-9]|Eastern Resource|Old Howard Florey/i, BROWN],
  [/Potter Museum|Peter Hall|Walter and Eliza|Dental|Kathleen Syme|Glyn Davis/i, WHITE],
];
function wallColour(b, j) {
  for (const [re, c] of BY_NAME) if (re.test(b.name || '')) return c;
  const m = (b.material || '').toLowerCase();
  if (/glass/.test(m)) return GLASS;
  if (/cream/.test(m)) return CREAM;
  if (/brick/.test(m)) return j < 0.5 ? RED : BROWN;
  if (/concrete/.test(m)) return CONCRETE;
  if (/stone/.test(m)) return STONE;
  switch (b.kind) { // Carlton terraces and houses: red or brown brick, cream render, the odd bluestone
    case 'house': case 'terrace': case 'semidetached_house': case 'detached':
      return j < 0.34 ? RED : j < 0.55 ? RENDER : j < 0.72 ? BROWN : j < 0.9 ? CREAM : BLUESTONE;
    case 'apartments': case 'residential': case 'dormitory':
      return j < 0.35 ? CONCRETE : j < 0.6 ? TAN : j < 0.8 ? RENDER : RED;
    case 'retail': case 'commercial': case 'office': case 'hospital':
      return j < 0.4 ? RENDER : j < 0.7 ? CONCRETE : j < 0.85 ? GLASS : RED;
    case 'garage': case 'service': case 'shed': return DARKCON;
  }
  // unnamed or untyped: mostly the 1960s-70s brown and tan brick of the campus core, some concrete and red brick
  return j < 0.32 ? BROWN : j < 0.55 ? TAN : j < 0.72 ? RED : j < 0.88 ? CONCRETE : CREAM;
}
// OSM heights here are often missing or wrong (Redmond Barry: 11 levels, height 5 m). Trust levels when the height
// is implausibly low for them, and pin a few landmarks.
const HEIGHTS = [[/Old Quadrangle/i, 13], [/Wilson Hall/i, 21], [/Baillieu Library/i, 19], [/Old Arts Building/i, 14]];
function fixHeight(b) {
  if (b.survey) return b.h;
  for (const [re, h] of HEIGHTS) if (re.test(b.name || '')) return h;
  if (b.lv && b.h < b.lv * 2.6) return b.lv * 3.6 + 1.5;
  return b.h;
}

export function buildBuildings(data, heightAt, skip = new Set(), plain = () => false) {
  for (const b of data.buildings) b.h = fixHeight(b);
  const chunks = new Map(), grid = new Grid(16), records = [], exteriorFacades = [];
  const shells = data.buildingShells || [];
  const shellStructures = new Set(shells.map(b => b.structure));
  let extruded = 0;
  const hsl = {};
  for (const b of [...data.buildings, ...shells]) {
    const rings = b.rings.map(toPts), outer = rings[0];
    // level pad: median ground along the outline (sampled every ~4 m)
    const g = [];
    for (let i = 0; i < outer.length; i++) {
      const p = outer[i], q = outer[(i + 1) % outer.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 4));
      for (let k = 0; k < n; k++) g.push(heightAt(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n));
    }
    g.sort((x, y) => x - y);
    const [anchorX, anchorZ, offset] = b.survey || [];
    const base = b.survey ? heightAt(anchorX, anchorZ) + offset : g[g.length >> 1];
    const foot = offset > 0.25 ? base : Math.min(base, g[0]) - 0.6;
    const top = base + b.h;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of outer) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    if (!b.caps) {
      const rec = { id: b.id, name: b.name, rings, base, top, h: b.h, offset, survey: b.survey, box: [x0, z0, x1, z1] };
      records.push(rec);
      grid.add(rec, x0, z0, x1, z1);
      if (b.coveredBySurvey || skip.has(b.id) || shellStructures.has(b.structure)) continue;
    } else if (plain(b)) {
      exteriorFacades.push({ ...b, rings, base, top, offset });
    }
    extruded++;

    const key = `${Math.floor((x0 + x1) / 2 / CHUNK)},${Math.floor((z0 + z1) / 2 / CHUNK)}`;
    if (!chunks.has(key)) chunks.set(key, new Batch());
    const B = chunks.get(key), j = hash(b.structure || b.id);
    new THREE.Color(wallColour(b, j)).getHSL(hsl);
    const wall = new THREE.Color().setHSL(hsl.h, hsl.s, hsl.l + (j - 0.5) * 2 * palette.wallJitter).toArray();
    // facade grammar: floor height from levels, window size and rhythm varied per building
    const small = SMALL.has(b.kind), fh = b.lv ? Math.min(5, Math.max(2.8, (b.h - 1.5) / b.lv)) : small ? 2.9 : 3.6;
    const ww = small ? 1.0 : 1.2 + hash(b.id + 'w') * 0.8, style = [fh, ww, ww + (small ? 1.8 : 1.1 + hash(b.id + 'b') * 1.4), 0];

    const box = b.roof ? obb(outer) : null;
    const pitched = box && rings.length === 1 && area(outer) / box[6] > (b.survey ? 0.96 : 0.72);
    if (pitched) {
      const rise = Math.min(box[5] / 2 * Math.tan(THREE.MathUtils.degToRad(small ? 35 : 28)), b.h * 0.45), eave = top - rise;
      for (const r of rings) walls(B, r, foot, eave, base, eave - base, wall, plain(b) || b.h < 2.4 ? 2 : 1, style);
      pitchedRoof(B, box, b.roof, eave, rise, wall, rgb(palette.roofPitched, 0.92 + j * 0.16), base);
    } else if (!b.survey && area(outer) > 80) { // flat roof with a 0.7 m parapet
      const par = top + 0.7, trim = rgb(palette.trim), ins = rings.map(r => inset(r, 0.3));
      for (const r of rings) walls(B, r, foot, par, base, par - base, wall, plain(b) || b.h < 2.4 ? 2 : 1, style);
      for (const r of ins) walls(B, [...r].reverse(), top, par, base, 0, trim, 2, NO_STYLE); // inner face, facing the roof
      rings.forEach((r, k) => { const s = ins[k]; // parapet top
        for (let i = 0; i < r.length; i++) { const n = (i + 1) % r.length;
          B.quad([[r[i][0], par, r[i][1]]], [[r[n][0], par, r[n][1]]], [[s[n][0], par, s[n][1]]], [[s[i][0], par, s[i][1]]], [0, 1, 0], trim); } });
      cap(B, ins, top, rgb(palette.roof, 0.94 + j * 0.12));
    } else {
      for (const r of rings) walls(B, r, foot, top, base, top - base, wall, plain(b) || b.h < 2.4 ? 2 : 1, style);
      const roof = rgb(palette.roof);
      if (b.caps) {
        for (const face of b.caps) cap(B, face.map(toPts), top, roof);
        for (const face of b.soffits || []) cap(B, face.map(toPts), base, wall, true);
      } else cap(B, rings, top, roof);
    }
  }

  const material = buildingMaterial(), group = new THREE.Group();
  let triangles = 0;
  for (const B of chunks.values()) { const m = B.mesh(material); triangles += B.P.length / 9; group.add(m); }
  return { group, grid, records, exteriorFacades, material, stats: { buildings: extruded, chunks: chunks.size, drawCalls: chunks.size, triangles } };
}

// The ONE material for every extruded building. Restyle the facade here (window shapes, bands, glass) or add more
// window types keyed on an extra attribute; keep it a single shared material.
function buildingMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    uniforms: { ...U, uTrim: { value: new THREE.Color(palette.trim) }, uBase: { value: new THREE.Color(palette.base) }, uGlass: { value: new THREE.Color(palette.glass) } },
    vertexShader: /* glsl */`
      attribute vec4 aFac, aStyle;
      varying vec3 vWorld, vN, vCol; varying vec4 vFac, vStyle;
      void main() {
        vWorld = position; vN = normal; vCol = color; vFac = aFac; vStyle = aStyle;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      uniform vec3 uTrim, uBase, uGlass, uSkyMid;
      varying vec3 vWorld, vN, vCol; varying vec4 vFac, vStyle;
      void main() {
        vec3 n = normalize(vN), col = vCol, glow = vec3(0.0);
        float u = vFac.x, v = vFac.y, top = vFac.z, kind = vFac.w;
        if (kind > 0.5) {
          float fw = max(fwidth(u), fwidth(v)) + 1e-4;
          float detail = 1.0 - smoothstep(0.12, 0.5, fw);                 // fade fine lines out with distance
          col = mix(col, uBase, 1.0 - smoothstep(0.55 - fw, 0.55 + fw, v)); // base course
          if (kind < 1.5) {
            col = mix(col, uTrim, smoothstep(top - 0.5 - fw, top - 0.5 + fw, v)); // cornice band
            float fh = vStyle.x, ww = vStyle.y, bay = vStyle.z, span = vStyle.w;
            float fl = floor(v / fh), fy = v - fl * fh;
            col *= 1.0 - 0.08 * detail * step(0.5, fl) * (1.0 - smoothstep(0.05, 0.05 + fw, abs(fy - 0.06))); // floor lines
            float wh = fh * 0.52, cx = (fract(u / bay) - 0.5) * bay;
            vec2 q = abs(vec2(cx, fy - fh * 0.3 - wh * 0.5)) - vec2(ww, wh) * 0.5;
            float d = max(q.x, q.y);
            float on = smoothstep(-fw, fw, min(u, span - u))
              * smoothstep(-fw, fw, min(v - 0.6, top - 0.9 - v)) * step(0.01, span);
            float glass = (1.0 - smoothstep(-fw, fw, d)) * on, frame = (1.0 - smoothstep(-fw, fw, d - 0.1)) * on - glass;
            vec3 g = mix(uGlass, uSkyMid, 0.3 * pow(1.0 - abs(dot(n, normalize(cameraPosition - vWorld))), 2.0));
            vec3 near = mix(mix(col, uTrim, frame), g, glass);
            vec3 far = mix(col, uGlass, on * ww * wh / (bay * fh) * 0.8);  // the average a distant facade reads as
            col = mix(far, near, detail);
            if (uNight > 0.01) { // lit rooms: about half the windows, warm or cool, some dimmer
              // One seed per wall and bay. A window keeps the same light across its entire surface.
              vec3 cell = vec3(floor(u / bay), fl, floor(fract(kind) * 4096.0 + 0.5));
              float r = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
              float r2 = fract(r * 91.7);
              vec3 room = mix(vec3(1.0, 0.72, 0.40), vec3(0.85, 0.92, 1.0), step(0.78, r2)) * mix(0.55, 1.25, fract(r * 17.3));
              float lit = step(0.48, r) * smoothstep(0.0, 0.25 + r2 * 0.75, uNight);
              glow = mix(vec3(1.0, 0.8, 0.55) * 0.42 * on * ww * wh / (bay * fh) * smoothstep(0.0, 1.0, uNight), room * lit * glass, detail) * 1.35;
            }
          }
        }
        gl_FragColor = vec4(fog(shade(col, n, vWorld) + glow, vWorld), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
