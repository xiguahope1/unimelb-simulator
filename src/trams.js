import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { closest, toPts } from './geom.js';
import { paint, solidMaterial } from './look.js';

const SPEED = 8; // metres per second
const HEADWAY = 18; // maximum seconds between cars in each direction
const LINCOLN_SQUARE = [213, 456];
const ELIZABETH_STREET = [-293, 470];

// Start points of connected Swanston Street and Elgin Street track sections, in travel order.
const SWANSTON = [
  [[165.9, 1027.4], [282.1, 52.3], [321, -159.6], [568.6, -137.6]],
  [[1135, -4003.5], [572.5, -132.4], [324.7, -152.4], [285, 100.2]],
];

// Elizabeth Street continues north onto Royal Parade through the Haymarket tracks.
const ELIZABETH = [
  [[-125, 904.5], [-319.8, 372.2], [-304.4, 156.9]],
  [[-47.3, -2343.9], [-301.3, 157.5], [-316.7, 370.7]],
];
const ROUTES = [
  ...SWANSTON.map((sections, direction) => ({ sections, reference: LINCOLN_SQUARE, direction })),
  ...ELIZABETH.map((sections, direction) => ({ sections, reference: ELIZABETH_STREET, direction })),
];

const DWELL = 5.5;
// Stop positions from the campus OpenStreetMap snapshot, one per direction.
const SWANSTON_STOPS = [
  ['Melbourne University', [[281.1, 59.3], [285, 100.2]]],
  ['Lincoln Square', [[231.1, 472], [235.8, 414.7]]],
  ['Queensberry Street', [[183.3, 818.2], [188.9, 752.5]]],
];
const ELIZABETH_STOPS = [
  ['Parkville Station / Royal Melbourne Hospital', [[-299.3, 137.6], [-306.8, 179.9]]],
  ['Haymarket', [[-311.2, 395.4], [-285.3, 456.7]]],
  ['Morrah Street', [[-267.8, -294.3], [-249, -304.4]]],
  ['Gatehouse Street', [[-236.1, -618.5], [-215.8, -650.7]]],
];
export const STATION_ENTRANCES = [
  { name: 'Parkville Station · Grattan Street', x: -168.9, z: 161.9, yaw: Math.PI },
  { name: 'Parkville Station · Royal Parade east', x: -265.3, z: 110.5, yaw: 0 },
  { name: 'Parkville Station · Royal Parade west', x: -337.6, z: 143.8, yaw: 0 },
];

function distanceOnRoute(point, segments) {
  let nearest = Infinity, result;
  for (const segment of segments) {
    const [x, z, squared] = closest(...point, segment.x, segment.z, segment.ex, segment.ez);
    if (squared >= nearest) continue;
    nearest = squared;
    result = { x, z, squared, segment, distance: segment.start + Math.hypot(x - segment.x, z - segment.z) };
  }
  return result;
}

export function buildTrams(data, field) {
  const group = new THREE.Group();
  const lines = new Map();
  for (const line of data.streetLines || []) {
    if (line.k !== 'tram') continue;
    const start = line.p.slice(0, 2).join(',');
    if (!lines.has(start)) lines.set(start, []);
    lines.get(start).push(line.p);
  }
  const material = solidMaterial();
  const box = (width, height, length, x, y, z, color) =>
    paint(new THREE.BoxGeometry(width, height, length).translate(x, y, z), color);
  const body = mergeGeometries([
    box(2.53, 0.72, 8.6, 0, 0.8, 0, '#e4e9de'),
    box(2.49, 1.18, 8.55, 0, 1.77, 0, '#334954'),
    box(2.45, 0.42, 8.5, 0, 2.56, 0, '#d6ded4'),
    box(2.56, 0.24, 8.56, 0, 1.22, 0, '#6e9c48'),
    ...[-1, 1].flatMap(side => [
      ...[-3.4, -1.7, 0, 1.7, 3.4].map(z => box(0.045, 1.23, 0.12, side * 1.25, 1.78, z, '#d6ded4')),
      box(2.57, 0.42, 0.06, 0, 0.77, side * 4.32, '#75a650'),
      ...[-0.84, 0.84].map(x => box(0.25, 0.15, 0.08, x, 0.8, side * 4.36, '#fff2bb')),
    ]),
    ...[-2.75, 2.75].map(z => box(2.08, 0.55, 1.29, 0, 0.31, z, '#343e40')),
  ]);
  const trams = [], stops = [];
  for (const { sections: route, reference, direction } of ROUTES) {
    // At a junction, select the branch that connects to the next route section.
    const sections = route.map((point, i) => {
      const options = lines.get(point.join(',')) || [];
      const next = route[i + 1]?.join(',');
      return next ? options.find(line => line.slice(-2).join(',') === next) : options[0];
    });
    if (sections.some(line => !line)) continue;
    const points = sections.flatMap((line, i) => toPts(i ? line.slice(2) : line));
    const south = field.z0 + field.D + 32, north = field.z0 - 32;
    const segments = [];
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      const [x, z] = points[i - 1], [ex, ez] = points[i];
      if (Math.max(z, ez) < north || Math.min(z, ez) > south) continue;
      const dz = ez - z;
      const limits = dz ? [(north - z) / dz, (south - z) / dz].sort((a, b) => a - b) : [0, 1];
      const start = Math.max(0, limits[0]), end = Math.min(1, limits[1]);
      const length = Math.hypot(ex - x, dz) * (end - start);
      if (length < 0.05) continue;
      segments.push({ x: THREE.MathUtils.lerp(x, ex, start), z: THREE.MathUtils.lerp(z, ez, start),
        ex: THREE.MathUtils.lerp(x, ex, end), ez: THREE.MathUtils.lerp(z, ez, end), start: total, length });
      total += length;
    }
    if (!total) continue;
    const passingDistance = distanceOnRoute(reference, segments).distance;
    const platforms = (reference === LINCOLN_SQUARE ? SWANSTON_STOPS : ELIZABETH_STOPS)
      .map(([name, points]) => {
        const { x, z, squared, segment, distance } = distanceOnRoute(points[direction], segments);
        if (squared > 18 ** 2) return null;
        const dx = (segment.ex - segment.x) / segment.length;
        const dz = (segment.ez - segment.z) / segment.length;
        return { name, x: x + dz * 3.4, z: z - dx * 3.4, distance,
          yaw: Math.atan2(dz, -dx), menuName: `${name} · ${dz < 0 ? 'northbound' : 'southbound'}` };
      }).filter(Boolean).sort((a, b) => a.distance - b.distance);
    if (platforms.length) {
      const terminal = platforms.at(-1);
      terminal.alightingOnly = true;
      terminal.menuName += ' · drop-off only';
    }
    stops.push(...platforms);
    const cars = Math.ceil(total / (SPEED * HEADWAY));
    const spacing = total / cars;
    const lead = Math.min(spacing * 0.75, direction === 0 ? 26 : 90);
    for (let i = 0; i < cars; i++) {
      const tram = new THREE.Mesh(body, material);
      group.add(tram);
      const distance = (passingDistance + total - lead + i * spacing) % total;
      trams.push({ tram, segments, total, distance, platforms, wait: 0, at: null });
    }
  }

  function update(dt) {
    for (const entry of trams) {
      if (entry.wait > 0) {
        entry.wait = Math.max(0, entry.wait - dt);
        if (entry.wait === 0) entry.at = null;
      } else if (dt > 0) {
        const next = entry.platforms.find(stop => stop.distance > entry.distance + 0.001);
        const advanced = entry.distance + dt * SPEED;
        if (next && next.distance <= advanced) {
          entry.distance = next.distance;
          entry.at = next;
          entry.wait = DWELL;
        } else entry.distance = advanced % entry.total;
      }
      const segment = entry.segments.find(s => entry.distance < s.start + s.length);
      const t = (entry.distance - segment.start) / segment.length;
      const x = THREE.MathUtils.lerp(segment.x, segment.ex, t);
      const z = THREE.MathUtils.lerp(segment.z, segment.ez, t);
      entry.tram.position.set(x, field.heightAt(x, z) + 0.065, z);
      entry.tram.rotation.y = Math.atan2(segment.x - segment.ex, segment.z - segment.ez);
    }
  }
  update(0);
  function platformNear(pos) {
    let distance = 14, nearest = null;
    for (const stop of stops) {
      if (stop.alightingOnly) continue;
      const metres = Math.hypot(pos.x - stop.x, pos.z - stop.z);
      if (metres < distance) { nearest = stop; distance = metres; }
    }
    return nearest;
  }
  const tramAt = stop => stop && trams.find(car => car.at === stop);
  const boardingNear = pos => tramAt(platformNear(pos));
  return { group, update, stops, boardingNear, platformNear, tramAt };
}
