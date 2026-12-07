import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toPts } from './geom.js';
import { paint, solidMaterial } from './look.js';

// Start points of connected Swanston Street and Elgin Street track sections, in travel order.
const SWANSTON = [
  [[165.9, 1027.4], [282.1, 52.3], [321, -159.6], [568.6, -137.6]],
  [[1135, -4003.5], [572.5, -132.4], [324.7, -152.4], [285, 100.2]],
];

export function buildTrams(data, field) {
  const group = new THREE.Group();
  const lines = new Map((data.streetLines || []).filter(line => line.k === 'tram')
    .map(line => [line.p.slice(0, 2).join(','), line.p]));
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
  const trams = [];
  for (const route of SWANSTON) {
    const sections = route.map(point => lines.get(point.join(',')));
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
    for (const spawn of [0.26, 0.72]) {
      const tram = new THREE.Mesh(body, material);
      group.add(tram);
      trams.push({ tram, segments, total, distance: total * spawn });
    }
  }

  function update(dt) {
    for (const entry of trams) {
      entry.distance = (entry.distance + dt * 8) % entry.total;
      const segment = entry.segments.find(s => entry.distance < s.start + s.length);
      const t = (entry.distance - segment.start) / segment.length;
      const x = THREE.MathUtils.lerp(segment.x, segment.ex, t);
      const z = THREE.MathUtils.lerp(segment.z, segment.ez, t);
      entry.tram.position.set(x, field.heightAt(x, z) + 0.065, z);
      entry.tram.rotation.y = Math.atan2(segment.x - segment.ex, segment.z - segment.ez);
    }
  }
  update(0);
  return { group, update };
}
