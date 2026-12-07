import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { inside, rng, toPts } from './geom.js';
import { paint, solidMaterial } from './look.js';

const TRAFFIC_STREETS = new Set(['Grattan Street', 'Leicester Street', 'Bouverie Street',
  'Drummond Street', 'Faraday Street', 'Pelham Street']);
const CLOTHES = ['#39576d', '#8d5348', '#677d52', '#4f4368', '#c49c64', '#656360'];
const PEDESTRIAN_LIMIT = 140;
const PEDESTRIAN_RENDER_RADIUS = 105;
const BUSY_AREAS = [[276, 18], [-30, -55], [-54, 63], [95, -102], [65, -290]];
const CAR_COLOURS = ['#d9dedf', '#5a7890', '#8f4742', '#414a50', '#bbae94'];

function makeRoute(flat, minimum, valid) {
  const points = toPts(flat);
  const segments = [];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1], [ex, ez] = points[i];
    const span = Math.hypot(ex - x, ez - z);
    if (span < 0.05) continue;
    for (let j = 0; j <= Math.ceil(span / 3); j++) {
      const t = j / Math.ceil(span / 3);
      if (!valid(x + (ex - x) * t, z + (ez - z) * t)) return null;
    }
    segments.push({ x, z, dx: (ex - x) / span, dz: (ez - z) / span, start: length });
    length += span;
  }
  return length >= minimum ? { length, segments } : null;
}

export function buildStreetLife(data, directory, field, buildings) {
  const group = new THREE.Group();
  const random = rng(739);
  const actors = [];
  const material = solidMaterial();
  const box = (w, h, d, x, y, z, colour) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour);
  const merged = parts => new THREE.Mesh(mergeGeometries(parts), material);
  const walkable = (x, z) => {
    const y = field.heightAt(x, z);
    return !buildings.grid.at(x, z).some(b => b.base <= y + 1.8 && b.top > y && inside(b.rings, x, z));
  };
  const onMap = (x, z) => x > field.x0 + 4 && x < field.x0 + field.W - 4
    && z > field.z0 + 4 && z < field.z0 + field.D - 4;

  // Spread pedestrians over mapped footpaths instead of picking the longest paths in one block.
  const areas = new Map();
  const paths = [];
  for (const path of data.paths) {
    if (path.k !== 'path') continue;
    const [x, z] = path.p;
    if (Math.hypot(x - 35, z + 20) > 420) continue;
    const route = makeRoute(path.p, 12, (px, pz) => onMap(px, pz) && walkable(px, pz));
    if (route) {
      const busy = BUSY_AREAS.some(([px, pz]) => Math.hypot(x - px, z - pz) < 95);
      paths.push({ x, z, route, busy, order: random() - (busy ? .45 : 0) });
    }
  }
  for (const { x, z, route, busy } of paths.sort((a, b) => a.order - b.order)) {
    if (actors.length >= PEDESTRIAN_LIMIT) break;
    const cell = `${Math.floor(x / 75)},${Math.floor(z / 75)}`;
    if ((areas.get(cell) || 0) >= (busy ? 8 : 3)) continue;
    areas.set(cell, (areas.get(cell) || 0) + 1);
    const person = new THREE.Group();
    const tint = CLOTHES[Math.floor(random() * CLOTHES.length)];
    const skin = ['#c4916c', '#8c593e', '#ebbd97'][Math.floor(random() * 3)];
    person.add(merged([
      box(.31, .48, .19, 0, 1.05, 0, tint),
      paint(new THREE.SphereGeometry(.105, 8, 6).translate(0, 1.46, 0), skin),
      box(.175, .06, .175, 0, 1.53, .005, '#30241e'),
      box(.23, .30, .10, 0, 1.08, .125, '#474849'),
    ]));
    const limbs = [-1, 1].map(side => {
      const leg = merged([box(.098, .65, .105, 0, -.32, 0, '#3b4451'),
        box(.108, .085, .195, 0, -.646, -.041, '#ded8c7')]);
      leg.position.set(side * .082, .71, 0);
      const arm = new THREE.Mesh(box(.075, .42, .076, 0, -.17, 0, tint), material);
      arm.position.set(side * .192, 1.24, 0);
      person.add(leg, arm);
      return { leg, arm };
    });
    person.scale.setScalar(.9 + random() * .23);
    group.add(person);
    actors.push({ mesh: person, route, cursor: random() * route.length * 2, speed: 1 + random() * .4, limbs });
  }
  const pedestrians = actors.length;
  for (const street of directory?.streets || []) {
    if (!TRAFFIC_STREETS.has(street.name)) continue;
    const routes = street.lines.map(line => makeRoute(line, 95, onMap)).filter(Boolean);
    const route = routes.sort((a, b) => b.length - a.length)[0];
    if (!route) continue;
    const count = route.length > 255 ? 4 : 2;
    for (let i = 0; i < count; i++) {
      const colour = CAR_COLOURS[Math.floor(random() * CAR_COLOURS.length)];
      const mesh = merged([
        box(1.73, .49, 3.82, 0, .52, 0, colour),
        box(1.47, .42, 1.83, 0, .93, .06, '#4c616d'),
        box(1.49, .07, 1.8, 0, 1.17, .06, colour),
        ...[-1, 1].flatMap(side => [
          ...[-1.16, 1.16].map(z => box(.19, .48, .57, side * .79, .27, z, '#26282c')),
          box(.26, .12, .04, side * .58, .56, -1.92, '#fff1be'),
          box(.25, .12, .04, side * .58, .56, 1.92, '#e1695e'),
        ]),
      ]);
      group.add(mesh);
      actors.push({ mesh, route, cursor: route.length * (i + .35) / count * 2, speed: 7.2 });
    }
  }

  function update(dt, cameraPosition) {
    for (const actor of actors) {
      const { mesh, route, limbs, speed } = actor;
      actor.cursor = (actor.cursor + dt * speed) % (route.length * 2);
      const direction = actor.cursor < route.length ? 1 : -1;
      const d = direction === 1 ? actor.cursor : 2 * route.length - actor.cursor;
      let index = route.segments.length - 1;
      while (route.segments[index].start > d) index--;
      const segment = route.segments[index];
      const offset = d - segment.start;
      const lane = limbs ? 0 : 1.45 * direction; // Melbourne traffic keeps left.
      const x = segment.x + segment.dx * offset + segment.dz * lane;
      const z = segment.z + segment.dz * offset - segment.dx * lane;
      mesh.position.set(x, field.heightAt(x, z) + .02, z);
      mesh.rotation.y = Math.atan2(-segment.dx * direction, -segment.dz * direction);
      if (!limbs) continue;
      mesh.visible = !cameraPosition || Math.hypot(cameraPosition.x - x, cameraPosition.z - z) < PEDESTRIAN_RENDER_RADIUS;
      if (!mesh.visible) continue;
      const swing = Math.sin(actor.cursor * Math.PI * 2 / 1.32) * .48;
      limbs[0].leg.rotation.x = limbs[1].arm.rotation.x = swing;
      limbs[1].leg.rotation.x = limbs[0].arm.rotation.x = -swing;
    }
  }

  update(0);
  return { group, update, stats: { pedestrians, cars: actors.length - pedestrians } };
}
