// ground.js: paint land cover into one canvas texture that the terrain shader samples in world space.
//
// Order matters (later paints over earlier): base ground, lawns and parks, woods, pitches, paving, water, then roads,
// paths and steps as round-capped strokes of their real width. Variation at two scales (big soft patches, small dabs)
// keeps large lawns from reading as flat fills. A second, coarse mask (1 px per metre) records where trees must not
// grow (paths, roads, water, pitches, paving); trees.js asks it through blocked(x, z).
import * as THREE from 'three';
import { palette, U } from './look.js';
import { toPts, rng } from './geom.js';

const AREA_ORDER = ['grass', 'park', 'wood', 'pitch', 'paving', 'water'];
const NO_TREES = new Set(['pitch', 'paving', 'water']);

function paint(ctx, data, field, s, mode = 'color') {
  const mask = mode === 'trees', tiles = mode === 'tiles';
  const { x0, z0 } = field, X = x => (x - x0) * s, Z = z => (z - z0) * s;
  const ring = r => { ctx.moveTo(X(r[0][0]), Z(r[0][1])); for (const p of r) ctx.lineTo(X(p[0]), Z(p[1])); ctx.closePath(); };
  for (const k of AREA_ORDER) {
    if ((mask && !NO_TREES.has(k)) || (tiles && k !== 'paving')) continue;
    ctx.fillStyle = mode === 'color' ? palette[k] : '#fff';
    for (const a of data.areas) if (a.k === k) { ctx.beginPath(); a.rings.map(toPts).forEach(ring); ctx.fill('evenodd'); }
  }
  ctx.lineCap = ctx.lineJoin = 'round';
  function stroke(path, color, width) {
    const pts = toPts(path.p);
    ctx.strokeStyle = color;
    ctx.lineWidth = width * s;
    ctx.beginPath(); ctx.moveTo(X(pts[0][0]), Z(pts[0][1]));
    for (const q of pts) ctx.lineTo(X(q[0]), Z(q[1]));
    ctx.stroke();
  }
  for (const k of ['path', 'steps', 'road']) {
    const paths = data.paths.filter(p => p.k === k);
    if (mode === 'color') {
      for (const p of paths) {
        stroke(p, k === 'road' ? '#c8c0ad' : '#aaa58c', p.w + (k === 'road' ? 0.65 : 0.28));
      }
    }
    const color = mask ? '#fff' : tiles ? (k === 'path' ? '#fff' : '#000') : palette[k];
    for (const p of paths) stroke(p, color, tiles && k === 'path' ? p.w * 0.94 : p.w + (mask ? 2 : 0));
  }
  if (mode === 'color') {
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.setLineDash([3 * s, 5 * s]);
    for (const path of data.paths) if (path.marked) stroke(path, '#e1d8c3', 0.18);
    ctx.restore();
  }
}

function paintShadows(ctx, canvas, data, field, scale) {
  const shadow = document.createElement('canvas');
  shadow.width = canvas.width;
  shadow.height = canvas.height;
  const mask = shadow.getContext('2d');
  const sun = U.uSunDir.value;
  const vx = -sun.x / sun.y * scale, vz = -sun.z / sun.y * scale;
  const x = m => (m - field.x0) * scale, z = m => (m - field.z0) * scale;
  const polygon = points => {
    mask.beginPath();
    points.forEach(([px, pz], i) => i ? mask.lineTo(px, pz) : mask.moveTo(px, pz));
    mask.closePath();
    mask.fill();
  };
  mask.fillStyle = '#263656';
  for (const building of data.buildings) {
    const dx = vx * building.h, dz = vz * building.h;
    const outer = toPts(building.rings[0]).map(([px, pz]) => [x(px), z(pz)]);
    polygon(outer.map(([px, pz]) => [px + dx, pz + dz]));
    outer.forEach(([ax, az], i) => {
      const [bx, bz] = outer[(i + 1) % outer.length];
      polygon([[ax, az], [bx, bz], [bx + dx, bz + dz], [ax + dx, az + dz]]);
    });
    for (const inner of building.rings.slice(1)) {
      mask.save();
      mask.globalCompositeOperation = 'destination-out';
      polygon(toPts(inner).map(([px, pz]) => [x(px), z(pz)]));
      mask.restore();
    }
  }
  for (let i = 0; i < data.trees.length; i += 2) {
    const px = x(data.trees[i]), pz = z(data.trees[i + 1]);
    mask.beginPath();
    mask.ellipse(px + vx * 4, pz + vz * 4, 5.8 * scale, 2.5 * scale, Math.atan2(vz, vx), 0, 2 * Math.PI);
    mask.fill();
  }
  ctx.save();
  ctx.globalAlpha = 0.27;
  ctx.filter = `blur(${0.85 * scale}px)`;
  ctx.drawImage(shadow, 0, 0);
  ctx.restore();
}

export function paintGround(data, field, renderer) {
  const s = Math.min(2, 4096 / Math.max(field.W, field.D)); // pixels per metre
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(field.W * s); canvas.height = Math.ceil(field.D * s);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = palette.ground; ctx.fillRect(0, 0, canvas.width, canvas.height);
  paint(ctx, data, field, s);
  // variation: big soft patches, then small dabs, both faint so the palette still reads
  const r = rng(1);
  for (let i = 0; i < canvas.width * canvas.height / 9000; i++) {
    const x = r() * canvas.width, y = r() * canvas.height, rad = (8 + r() * 30) * s;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, r() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,240,0.06)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < canvas.width * canvas.height / 120; i++) {
    ctx.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.035)';
    ctx.fillRect(r() * canvas.width, r() * canvas.height, 1 + r() * 2 * s, 1 + r() * 2 * s);
  }
  paintShadows(ctx, canvas, data, field, s);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  // tree mask, 1 px per metre
  const m = document.createElement('canvas');
  m.width = Math.ceil(field.W); m.height = Math.ceil(field.D);
  const mc = m.getContext('2d', { willReadFrequently: true });
  paint(mc, data, field, 1, 'trees');
  const px = mc.getImageData(0, 0, m.width, m.height).data;
  const blocked = (x, z) => {
    const i = Math.floor(x - field.x0), j = Math.floor(z - field.z0);
    return i < 0 || j < 0 || i >= m.width || j >= m.height || px[(j * m.width + i) * 4] > 127;
  };
  // A separate tile mask keeps slab joints sharp at walking distance.
  const tileMask = document.createElement('canvas');
  tileMask.width = m.width;
  tileMask.height = m.height;
  const tiles = tileMask.getContext('2d', { alpha: false });
  tiles.fillStyle = '#000';
  tiles.fillRect(0, 0, tileMask.width, tileMask.height);
  paint(tiles, data, field, 1, 'tiles');
  return { texture: tex, tileMask: new THREE.CanvasTexture(tileMask), blocked };
}
