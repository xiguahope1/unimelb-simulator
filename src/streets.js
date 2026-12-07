import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { closest, Grid, inside, toPts } from './geom.js';
import { paint, solidMaterial } from './look.js';

const iron = '#3f5051', timber = '#9f6a43', stone = '#a5a49b', steel = '#aab3b0';
const fixtures = {
  bench: [
    [0, .46, 0, 1.7, .09, .48, timber], [0, .72, .24, 1.7, .38, .07, timber],
    [-.62, .24, 0, .11, .48, .44, iron], [.62, .24, 0, .11, .48, .44, iron],
  ],
  waste_basket: [
    [0, .43, 0, .46, .86, .44, iron], [0, .89, 0, .51, .1, .48, steel],
    [0, .91, -.249, .32, .05, .025, '#1d2927'],
  ],
  drinking_water: [
    [0, .43, 0, .15, .86, .18, iron], [0, .85, 0, .42, .12, .29, steel],
    [0, .92, .08, .04, .07, .04, steel],
  ],
  bollard: [[0, .44, 0, .15, .88, .15, iron], [0, .70, 0, .16, .09, .16, steel]],
  street_lamp: [
    [0, 2.35, 0, .11, 4.7, .11, iron], [0, .19, 0, .21, .38, .21, iron],
    [0, 4.61, -.34, .08, .08, .73, iron], [0, 4.60, -.72, .32, .13, .38, iron],
    [0, 4.52, -.72, .25, .05, .3, '#fff0c4'],
  ],
  traffic_signals: [
    [0, 1.8, 0, .11, 3.6, .11, iron], [0, 3.22, -.07, .29, .73, .19, '#293230'],
    [0, 3.43, -.174, .16, .16, .035, '#bc4842'], [0, 3.21, -.174, .16, .16, .035, '#786432'],
    [0, 2.99, -.174, .16, .16, .035, '#365440'],
  ],
  picnic_table: [
    [0, .72, 0, 1.45, .08, .65, timber], [0, .43, -.56, 1.52, .08, .24, timber],
    [0, .43, .56, 1.52, .08, .24, timber],
    [-.48, .33, 0, .12, .66, .94, iron], [.48, .33, 0, .12, .66, .94, iron],
  ],
};
const stops = color => [
  [0, 1.35, 0, .1, 2.7, .1, iron], [0, 2.45, 0, .41, .42, .11, color],
  [0, 2.44, -.06, .25, .15, .025, '#e9eee8'],
];
fixtures.bus_stop = stops('#d38142');
fixtures.tram_stop = stops('#4e8a67');

const footprints = {
  bench: [1.7, .55, .94], waste_basket: [.51, .48, .94], drinking_water: [.42, .29, .94],
  bollard: [.15, .15, .88], street_lamp: [.21, .21, 4.7], traffic_signals: [.13, .13, 3.6],
  picnic_table: [1.52, 1.36, .78], bus_stop: [.12, .12, 2.7], tram_stop: [.12, .12, 2.7],
  bicycle_parking: [2.55, .77, .82],
};

function pathIndex(paths) {
  const grid = new Grid(20);
  for (const path of paths) {
    const points = toPts(path.p);
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i];
      grid.add({ path, ax, az, bx, bz }, Math.min(ax, bx) - 15, Math.min(az, bz) - 15,
        Math.max(ax, bx) + 15, Math.max(az, bz) + 15);
    }
  }
  return grid;
}

function nearest(grid, x, z, roadsOnly = false) {
  let best, distance = Infinity;
  for (const seg of grid.at(x, z)) {
    if (roadsOnly && seg.path.k !== 'road') continue;
    const [a, b, d] = closest(x, z, seg.ax, seg.az, seg.bx, seg.bz);
    if (d < distance) {
      distance = d;
      best = { x: a, z: b, d, width: seg.path.w, angle: Math.atan2(seg.az - seg.bz, seg.bx - seg.ax) };
    }
  }
  return best;
}

// OSM maps only a couple of dozen lamps here, so a night walk would be dark. Add lamp posts along footpaths and roads,
// on alternating sides, at least SPACING apart, arms reaching over the path. Real mapped lamps keep their places.
function pathLamps(data, index, onMap, buildings) {
  const out = [], taken = new Grid(20);
  const free = (x, z, r) => !taken.at(x, z).some(([a, b]) => Math.hypot(a - x, b - z) < r);
  for (const f of data.fixtures || []) if (f.k === 'street_lamp') taken.add(f.p, f.p[0] - 26, f.p[1] - 26, f.p[0] + 26, f.p[1] + 26);
  for (const path of data.paths) {
    if (path.k === 'steps') continue;
    const road = path.k === 'road', spacing = road ? 38 : 30, pts = toPts(path.p);
    let carry = spacing * 0.5, side = 1;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      let t = carry;
      for (; t < len; t += spacing) {
        side = -side;
        const sx = -uz * side, sz = ux * side, off = path.w / 2 + (road ? 1.1 : 0.75);
        const x = ax + ux * t + sx * off, z = az + uz * t + sz * off;
        if (!onMap(x, z) || !free(x, z, road ? 26 : 20)) continue;
        if (buildings.grid.at(x, z).some(b => inside(b.rings, x, z))) continue;
        const near = nearest(index, x, z);
        if (near && near.d < near.width / 2 + 0.3) continue; // landed on another path or road
        taken.add([x, z], x - 26, z - 26, x + 26, z + 26);
        out.push({ k: 'street_lamp', p: [x, z], direction: -THREE.MathUtils.radToDeg(Math.atan2(sx, sz)), added: true });
      }
      carry = t - len;
    }
  }
  return out;
}

export function buildStreets(data, field, buildings) {
  const group = new THREE.Group(), batches = new Map(), counts = {};
  const { heightAt, x0, z0, W, D } = field;
  const onMap = (x, z) => x >= x0 && x <= x0 + W && z >= z0 && z <= z0 + D;
  const mark = k => { counts[k] = (counts[k] || 0) + 1; };
  const aim = new THREE.Vector3(), center = new THREE.Vector3();
  const level = new THREE.Vector3(), tilt = new THREE.Quaternion();
  const index = pathIndex(data.paths);
  const add = (geometry, x, z, color) => {
    const key = `${Math.floor(x / 48)},${Math.floor(z / 48)}`;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(paint(geometry, color));
  };
  const placeBox = (x, y, z, yaw, w, h, d, color) => {
    add(new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, y, z), x, z, color);
  };
  const strip = (ax, az, bx, bz, width, height, lift, color) => {
    const x = (ax + bx) / 2, z = (az + bz) / 2;
    if (!onMap(x, z)) return;
    const y1 = heightAt(ax, az) + lift, y2 = heightAt(bx, bz) + lift;
    aim.set(bx - ax, y2 - y1, bz - az);
    const length = aim.length();
    if (length < .04) return;
    aim.divideScalar(length);
    center.set(x, (y1 + y2) / 2, z);
    const yaw = Math.atan2(az - bz, bx - ax);
    const box = new THREE.BoxGeometry(length + .035, height, width).rotateY(yaw);
    level.set(bx - ax, 0, bz - az).normalize();
    tilt.setFromUnitVectors(level, aim);
    add(box.applyQuaternion(tilt).translate(center.x, center.y, center.z), x, z, color);
  };

  for (const line of data.streetLines || []) {
    const points = toPts(line.p);
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < .12) continue;
      const nx = -(bz - az) / length, nz = (bx - ax) / length;
      const pieces = Math.ceil(length / 3);
      for (let j = 0; j < pieces; j++) {
        const x = ax + (bx - ax) * j / pieces, z = az + (bz - az) * j / pieces;
        const ex = ax + (bx - ax) * (j + 1) / pieces, ez = az + (bz - az) * (j + 1) / pieces;
        if (line.k === 'tram') {
          for (const offset of [-.72, .72]) strip(x + nx * offset, z + nz * offset, ex + nx * offset, ez + nz * offset, .085, .036, .047, '#b4b7ad');
        } else if (line.k === 'fence') {
          for (const lift of [.45, .93]) strip(x, z, ex, ez, .055, .055, lift, iron);
          if (onMap(x, z)) placeBox(x, heightAt(x, z) + .48, z, 0, .08, .96, .08, iron);
        } else if (line.k === 'platform') {
          strip(x, z, ex, ez, 1.3, .12, .04, stone);
        } else {
          const wall = line.k !== 'kerb';
          strip(x, z, ex, ez, wall ? .33 : .16, wall ? .62 : .14, wall ? .27 : .055, stone);
        }
      }
    }
    mark(line.k);
  }

  for (const path of data.paths) {
    if (path.k !== 'steps') continue;
    const points = toPts(path.p);
    const length = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
    const spacing = path.steps ? length / path.steps : .37;
    const gap = Math.max(.23, spacing);
    let offset = gap / 2;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i], len = Math.hypot(bx - ax, bz - az);
      if (len < .02) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      const width = Math.min(path.w, 9) * .48;
      for (; offset < len; offset += gap) {
        const x = ax + ux * offset, z = az + uz * offset;
        strip(x - uz * width, z + ux * width, x + uz * width, z - ux * width,
          Math.min(gap, .46) * .82, .065, .043, stone);
      }
      offset -= len;
    }
    mark('steps');
  }

  const propGrid = new Grid(6), lamps = [];
  for (const item of [...(data.fixtures || []), ...pathLamps(data, index, onMap, buildings)]) {
    const [x, z] = item.p;
    if (buildings.grid.at(x, z).some(b => inside(b.rings, x, z))) continue;
    if (item.k === 'crossing') {
      const road = nearest(index, x, z, true);
      if (!road || road.d > 6.25) continue;
      const sin = Math.sin(road.angle), cos = Math.cos(road.angle);
      const half = Math.min(road.width, 12) * .44;
      for (let offset = -half; offset <= half; offset += .72) {
        const cx = road.x + sin * offset, cz = road.z + cos * offset;
        strip(cx - cos * 1.4, cz + sin * 1.4, cx + cos * 1.4, cz - sin * 1.4, .33, .022, .031, '#f1ebd5');
      }
      mark(item.k);
      continue;
    }

    const size = footprints[item.k];
    if (!size) continue;
    const nearby = nearest(index, x, z);
    const yaw = item.direction === undefined ? nearby?.angle ?? 0 : -THREE.MathUtils.degToRad(item.direction);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const position = (dx, dz) => [x + dx * cos + dz * sin, z - dx * sin + dz * cos];
    const localBox = ([dx, dy, dz, w, h, d, color]) => {
      const [px, pz] = position(dx, dz);
      placeBox(px, heightAt(x, z) + dy, pz, yaw, w, h, d, color);
    };
    if (item.k === 'bicycle_parking') {
      for (const dx of [-.96, -.32, .32, .96]) {
        localBox([dx, .38, -.28, .053, .76, .053, steel]);
        localBox([dx, .38, .28, .053, .76, .053, steel]);
        localBox([dx, .77, 0, .055, .055, .614, steel]);
      }
    } else {
      fixtures[item.k].forEach(localBox);
      if (item.k === 'street_lamp') { const [hx, hz] = position(0, -.72); lamps.push([hx, heightAt(x, z) + 4.5, hz]); }
    }

    const [w, d, h] = size;
    const ring = [[-w/2, -d/2], [w/2, -d/2], [w/2, d/2], [-w/2, d/2]].map(p => position(...p));
    const r = Math.hypot(w, d) / 2;
    const base = heightAt(x, z);
    propGrid.add({ rings: [ring], base, top: base + h }, x - r, z - r, x + r, z + r);
    mark(item.k);
  }

  const material = solidMaterial();
  let triangles = 0;
  for (const geometries of batches.values()) {
    const mesh = mergeGeometries(geometries);
    triangles += mesh.index.count / 3;
    group.add(new THREE.Mesh(mesh, material));
    geometries.forEach(geometry => geometry.dispose());
  }
  return { group, grid: propGrid, lamps, stats: { ...counts, chunks: batches.size, triangles } };
}
