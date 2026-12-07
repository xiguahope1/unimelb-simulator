// main.js: load one baked campus (data/<name>.json, pick it with ?data=<name>; default: Parkville),
// build the world in stages while the HTML loading bar moves, then run the loop.
//
// The world, in drawing terms: sky dome, terrain (one mesh + far plane), building chunks (one draw call per 250 m),
// landmarks, tree cells (one InstancedMesh per prototype per cell), the player. Everything shares the uniforms and
// shader chunks in look.js.
import * as THREE from 'three';
import { makeHeightField, buildTerrain } from './terrain.js';
import { paintGround } from './ground.js';
import { buildBuildings } from './buildings.js';
import { buildTrees } from './trees.js';
import { buildStreets } from './streets.js';
import { buildSky } from './sky.js';
import { createPlayer } from './player.js';
import { installDebug } from './debug.js';
import { LANDMARKS, buildLandmarks } from './landmarks/index.js';
import { toPts, inside, area } from './geom.js';

const $ = id => document.getElementById(id);
const bar = (p, text) => { $('bar').style.transform = `scaleX(${p})`; if (text) $('status').textContent = text; };
const tick = () => new Promise(r => setTimeout(r, 0)); // let the bar paint between build stages
const fail = msg => { $('status').textContent = msg; $('loading').classList.add('error'); throw new Error(msg); };
const stops = [
  { name: 'Old Quadrangle', x: -5.3, z: -55.3, yaw: 0 },
  { name: 'South Lawn', x: -54, z: 63, yaw: 0.28 },
  { name: 'Baillieu Library', x: -111, z: 4.1, yaw: Math.PI / 2 },
  { name: 'Arts West', x: -103, z: -64, yaw: 1.21 },
  { name: 'Melbourne School of Design (MSD)', x: 94, z: -117, yaw: -1.76 },
];

async function load(name) { // streamed, so the bar moves while the file downloads
  const res = await fetch(`data/${encodeURIComponent(name)}.json`).catch(() => null);
  if (!res || !res.ok) fail(`Could not load data/${name}.json. Run tools/fetch_campus.py first (see README).`);
  const total = +res.headers.get('Content-Length') || 0, reader = res.body.getReader(), parts = [];
  for (let got = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    if (total) bar(0.4 * got / total);
  }
  return JSON.parse(await new Blob(parts).text());
}

async function main() {
  const canvas = $('view');
  if (!canvas.getContext('webgl2')) fail('This needs WebGL 2. Try a recent Chrome, Firefox or Safari.');
  const name = new URLSearchParams(location.search).get('data') || 'parkville';
  bar(0.02, 'Loading the campus map');
  const data = await load(name);
  const credit = data.credits.find(c => c.includes('OpenStreetMap'));
  $('credit').textContent = credit || data.credits[0];
  $('credit').title = data.credits.join(' · ');
  const slow = setTimeout(() => bar(0.6, 'Still building: big campuses take a while'), 12000);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1, 0.3, 9000);

  bar(0.45, 'Terrain and ground'); await tick();
  const field = makeHeightField(data.terrain), { heightAt } = field;
  const ground = paintGround(data, field, renderer);
  scene.add(buildTerrain(field, ground.texture, ground.tileMask));

  bar(0.6, 'Buildings'); await tick();
  const buildings = buildBuildings(data, heightAt, new Set(Object.keys(LANDMARKS)));
  const landmarks = buildLandmarks(buildings.records, heightAt);
  scene.add(buildings.group, landmarks.group);

  bar(0.72, 'Campus paths and street fixtures'); await tick();
  const streets = buildStreets(data, field, buildings);
  scene.add(streets.group);

  bar(0.8, 'Trees and sky'); await tick();
  const trees = buildTrees(data, heightAt, buildings, ground);
  const sky = buildSky();
  scene.add(trees.group, sky.mesh);

  const player = createPlayer({
    camera, dom: canvas, heightAt, buildings, streets,
    bounds: [field.x0 + 2, field.z0 + 2, field.x0 + field.W - 2, field.z0 + field.D - 2],
  });
  scene.add(player.rig, player.shadow);
  let lastStop;
  function arrive(stop) {
    for (let k = 0; k < 400; k++) {
      const angle = k * 2.39996, radius = Math.sqrt(k) * 0.9;
      const x = stop.x + Math.cos(angle) * radius, z = stop.z + Math.sin(angle) * radius;
      const clear = [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]].every(([dx, dz]) =>
        ![...buildings.grid.at(x + dx, z + dz), ...streets.grid.at(x + dx, z + dz)]
          .some(b => inside(b.rings, x + dx, z + dz)));
      if (!clear) continue;
      player.go(x, z);
      player.look(stop.yaw, -0.08);
      player.state.yaw = stop.yaw;
      lastStop = { ...stop, x, z };
      break;
    }
  }
  if (name === 'parkville') {
    stops.forEach((stop, i) => $('destination').add(new Option(stop.name, String(i))));
    $('destination').addEventListener('change', e => {
      if (e.target.value === '') return;
      arrive(stops[Number(e.target.value)]);
      e.target.value = '';
      canvas.focus();
    });
    arrive(stops[1]);
  } else {
    $('destination').hidden = true;
    arrive({ x: 0, z: 0, yaw: 0 });
  }

  // place names: the smallest named area under the player, at most 4 times a second
  const named = data.areas.filter(a => a.name).map(a => ({ name: a.name, rings: a.rings.map(toPts) })).map(a => ({ ...a, size: Math.abs(area(a.rings[0])) })).sort((a, b) => a.size - b.size);
  let placeAt = 0;
  const place = t => {
    if (t - placeAt < 250) return; placeAt = t;
    const p = player.pos, b = buildings.grid.at(p.x, p.z).find(b => b.name && inside(b.rings, p.x, p.z));
    const closeToStop = lastStop && Math.hypot(p.x - lastStop.x, p.z - lastStop.z) < 14;
    $('place').textContent = (closeToStop && lastStop.name) || b?.name || named.find(a => inside(a.rings, p.x, p.z))?.name || '';
  };

  const resize = () => {
    const w = innerWidth || 1280, h = innerHeight || 800; // a hidden pane can report 0x0
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize); resize();

  const frame = dt => {
    player.update(dt);
    const fc = window.toolkit?.freeCam; // debug: a free camera { pos: [x, y, z], at: [x, y, z] }
    if (fc) { camera.position.set(...fc.pos); camera.lookAt(...fc.at); }
    sky.update(camera.position); trees.update(camera.position);
    place(performance.now());
    renderer.render(scene, camera);
  };
  const info = { name, buildings: buildings.stats, landmarks: landmarks.stats, trees: trees.stats, streets: streets.stats };
  installDebug({ renderer, frame, player, heightAt, info });
  console.info('toolkit: built', info);

  let last = performance.now();
  renderer.setAnimationLoop(t => { frame(Math.min(0.1, (t - last) / 1000)); last = t; });
  clearTimeout(slow);
  bar(1, '');
  $('status').hidden = true;
  $('progress').hidden = true;
  $('enter').hidden = false;
  $('enter').addEventListener('click', () => {
    $('loading').classList.add('done');
    canvas.focus();
    if (matchMedia('(pointer: fine)').matches) canvas.requestPointerLock?.()?.catch(() => {});
  });
}

main().catch(e => { console.error(e); if (!$('loading').classList.contains('error')) fail(`Something went wrong: ${e.message}`); });
