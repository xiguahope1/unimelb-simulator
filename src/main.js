// main.js: load one baked campus (data/<name>.json, pick it with ?data=<name>; default: Parkville),
// build the world in stages while the HTML loading bar moves, then run the loop.
//
// The world, in drawing terms: sky dome, terrain (one mesh + far plane), building chunks (one draw call per 250 m),
// landmarks, tree cells (one InstancedMesh per prototype per cell), street lamps, the player. Everything shares the
// uniforms and shader chunks in look.js; daytime.js moves the sun along Melbourne's real clock; post.js finishes
// the frame with bloom and a vignette.
import * as THREE from 'three';
import { makeHeightField, buildTerrain } from './terrain.js?v=24';
import { paintGround } from './ground.js';
import { buildBuildings } from './buildings.js?v=5';
import { buildTrees } from './trees.js?v=6';
import { buildStreets } from './streets.js';
import { buildStreetLife } from './street-life.js?v=21';
import { buildTrams, STATION_ENTRANCES } from './trams.js?v=15';
import { buildLawn } from './lawn.js';
import { createSunlight } from './sunlight.js?v=5';
import { buildSky } from './sky.js';
import { buildNight } from './night.js';
import { createDaytime, PRESETS } from './daytime.js';
import { createPost } from './post.js?v=8';
import { createMinimap } from './minimap.js?v=9';
import { buildGateTen, buildSouthLawnSteps, gradeGateTen, GATE_TEN, GATE_TEN_APPROACH, SOUTH_LAWN_STEPS } from './gate-ten.js?v=24';
import { createCampusWalk } from './campus-walk.js?v=12';
import { createPlaceDirectory } from './places.js';
import { createPlayer } from './player.js?v=21';
import { setupCharacterOptions } from './character-options.js?v=20';
import { installDebug } from './debug.js';
import { U } from './look.js';
import { LANDMARKS, facadeFor, buildLandmarks } from './landmarks/index.js?v=5';
import { toPts, inside, area } from './geom.js';

const $ = id => document.getElementById(id);
const bar = (p, text) => { $('bar').style.transform = `scaleX(${p})`; if (text) $('status').textContent = text; };
const tick = () => new Promise(r => setTimeout(r, 0)); // let the bar paint between build stages
const fail = msg => { $('status').textContent = msg; $('loading').classList.add('error'); throw new Error(msg); };
const QUAD_COURTYARD = { name: 'Old Quadrangle', x: -5.3, z: -55.3, yaw: 0 };
const QUAD_EXIT = { name: 'Old Quadrangle · South Lawn side', x: 8, z: -22, yaw: Math.PI };
const QUAD_LAWN = [[[-14.7, -67.27], [-14.2, -70.63], [7.67, -67.43], [3.64, -40.01],
  [2.87, -40.12], [2.97, -40.83], [-17.38, -43.81], [-17.52, -42.9], [-18.7, -43.07], [-15.13, -67.33]]];
const stops = [
  QUAD_COURTYARD,
  { name: 'South Lawn', x: -54, z: 63, yaw: 0.28 },
  GATE_TEN,
  SOUTH_LAWN_STEPS,
  { name: 'Baillieu Library', x: -111, z: 4.1, yaw: Math.PI / 2 },
  { name: 'Arts West', x: -103, z: -64, yaw: 1.21 },
  { name: 'Melbourne School of Design (MSD)', x: 94, z: -117, yaw: -1.76 },
  // The survey combines the neighbouring wings into single footprints at these destinations.
  { name: 'Ormond College', x: -43.5, z: -457.7, yaw: 0.25 },
  { name: 'Royal Melbourne Hospital', x: -378.9, z: 86.5, yaw: 1.63 },
  { name: 'Queen Victoria Market', x: -195, z: 870, lookAt: [-201, 899] },
  { name: 'Lincoln Square', x: 213, z: 456, yaw: -Math.PI / 2, openArea: true },
];

async function load(name) { // streamed, so the bar moves while the file downloads
  const res = await fetch(`data/${encodeURIComponent(name)}.json?v=24`).catch(() => null);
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

// Live conditions at Parkville from Open-Meteo (no key needed). Sets the cloud cover and the HUD line; quietly
// keeps the defaults if it fails.
const WMO = [[0, 'Clear'], [1, 'Mostly clear'], [2, 'Partly cloudy'], [3, 'Overcast'], [45, 'Fog'], [51, 'Drizzle'], [61, 'Rain'], [71, 'Snow'], [80, 'Showers'], [95, 'Thunderstorms']];
async function weather(center) {
  try {
    const [lat, lon] = center;
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,cloud_cover`);
    const { current } = await res.json();
    const label = WMO.filter(([c]) => c <= current.weather_code).pop()[1];
    U.uClouds.value = 0.12 + 0.75 * current.cloud_cover / 100;
    $('weather').textContent = `${label} · ${Math.round(current.temperature_2m)}°C`;
  } catch { $('weather').textContent = 'Melbourne'; }
}

async function main() {
  const canvas = $('view');
  if (!canvas.getContext('webgl2')) fail('This needs WebGL 2. Try a recent Chrome, Firefox or Safari.');
  const name = new URLSearchParams(location.search).get('data') || 'parkville';
  bar(0.02, 'Loading the campus map');
  const directory = name === 'parkville'
    ? fetch('data/parkville-places.json').then(res => res.ok ? res.json() : undefined).catch(() => undefined)
    : Promise.resolve();
  const route = name === 'parkville'
    ? fetch('data/campus-walk.json?v=24').then(res => res.ok ? res.json() : []).catch(() => [])
    : Promise.resolve([]);
  const data = await load(name);
  const credit = data.credits.find(c => c.includes('OpenStreetMap'));
  $('credit').textContent = (credit || data.credits[0]) + ' · Not affiliated with the University of Melbourne';
  $('credit').title = data.credits.join(' · ');
  if (data.buildingSurvey) {
    const surveyCredit = document.createElement('a');
    surveyCredit.href = data.buildingSurvey.source;
    surveyCredit.target = '_blank';
    surveyCredit.rel = 'noopener';
    surveyCredit.textContent = 'City of Melbourne building survey';
    surveyCredit.title = '2023 Building Footprints · CC BY 4.0 · adapted';
    $('credit').parentNode.prepend(surveyCredit);
    surveyCredit.id = 'survey-credit';
  }
  const slow = setTimeout(() => bar(0.6, 'Still building: big campuses take a while'), 12000);
  weather(data.center || [-37.7983, 144.961]);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1, 0.3, 9000);
  const daytime = createDaytime();
  if (name === 'parkville') daytime.setMode('golden');
  daytime.update(1);

  bar(0.45, 'Terrain and ground'); await tick();
  const isParkville = name === 'parkville';
  if (isParkville) data.paths.push(GATE_TEN_APPROACH);
  const field = makeHeightField(data.terrain, isParkville ? gradeGateTen : undefined);
  const steps = isParkville ? buildSouthLawnSteps(makeHeightField(data.terrain).heightAt, field.heightAt) : null;
  const heightAt = steps?.heightAt ?? field.heightAt;
  const ground = paintGround(data, field, renderer);
  scene.add(buildTerrain(field, ground.texture, ground.tileMask));
  if (steps) scene.add(buildGateTen(heightAt), steps.group);

  bar(0.6, 'Buildings'); await tick();
  const buildings = buildBuildings(data, heightAt, new Set(Object.keys(LANDMARKS)), building => Boolean(facadeFor(building)));
  const landmarks = buildLandmarks([...buildings.records, ...buildings.exteriorFacades], heightAt);
  scene.add(buildings.group, landmarks.group);

  bar(0.72, 'Campus paths, lamps and street fixtures'); await tick();
  const trams = buildTrams(data, field);
  if (name === 'parkville') {
    for (const stop of trams.stops) {
      if (data.fixtures.some(f => f.k === 'tram_stop' && Math.hypot(f.p[0] - stop.x, f.p[1] - stop.z) < 12)) continue;
      data.fixtures.push({ k: 'tram_stop', p: [stop.x, stop.z], name: stop.name });
    }
  }
  // The surveyed staircase replaces the generic OpenStreetMap strips at this location.
  const streetData = steps ? { ...data, paths: data.paths.filter(path =>
    path.k !== 'steps' || path.p[0] !== -24.9 || path.p[1] !== 82.6) } : data;
  const streets = buildStreets(streetData, field, buildings);
  const night = buildNight(streets.lamps, field);
  scene.add(streets.group, night.group, trams.group);

  bar(0.8, 'Trees and sky'); await tick();
  const trees = buildTrees(data, heightAt, buildings, ground);
  const sky = buildSky();
  const lawn = buildLawn(data, heightAt, ground, buildings);
  scene.add(trees.group, lawn, sky.mesh);

  bar(0.92, 'Lighting the campus'); await tick();
  const sunlight = createSunlight(renderer, scene, [buildings.group, landmarks.group, streets.group, trees.group]);
  const post = createPost(renderer);

  const player = createPlayer({
    camera, dom: canvas, heightAt, buildings, streets,
    bounds: [field.x0 + 2, field.z0 + 2, field.x0 + field.W - 2, field.z0 + field.D - 2],
  });
  scene.add(player.rig, player.shadow);
  setupCharacterOptions(player, canvas, {
    panel: $('character-options'), toggle: $('character-view'), fields: $('character-fields'),
    close: $('character-close'), reset: $('character-reset'),
  });
  let lastStop;
  function arrive(stop) {
    // Try nearby points first, then search farther when the mapped pin sits inside a large complex.
    const x0 = field.x0 + 2, z0 = field.z0 + 2;
    const x1 = field.x0 + field.W - 2, z1 = field.z0 + field.D - 2;
    const targetX = THREE.MathUtils.clamp(stop.x, x0, x1), targetZ = THREE.MathUtils.clamp(stop.z, z0, z1);
    for (let k = 0; k < 1050; k++) {
      const angle = k * 2.39996;
      const radius = k < 400 ? Math.sqrt(k) * 0.9 : 18 + (k - 400) * 0.075;
      const x = targetX + Math.cos(angle) * radius, z = targetZ + Math.sin(angle) * radius;
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      const clear = [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]].every(([dx, dz]) =>
        ![...buildings.grid.at(x + dx, z + dz), ...streets.grid.at(x + dx, z + dz)]
          .some(b => (!b.offset || b.base <= heightAt(x + dx, z + dz) + 1.8)
            && inside(b.rings, x + dx, z + dz)));
      if (!clear) continue;
      player.go(x, z);
      const yaw = stop.lookAt ? Math.atan2(x - stop.lookAt[0], z - stop.lookAt[1]) : stop.yaw;
      player.look(yaw, -0.08);
      player.state.yaw = yaw;
      lastStop = { ...stop, x, z };
      break;
    }
  }
  const parkville = name === 'parkville';
  // more destinations, found by name in the map: stand a few metres off the building's corner nearest the campus
  // centre, facing it (open areas: stand in the middle)
  if (parkville) for (const [label, re] of [
    ['Wilson Hall', /^Wilson Hall/], ['Student Pavilion', /^Student Pavilion/], ['University Oval', /^University Oval$/],
    ['Grainger Museum', /^Grainger Museum/], ['Ian Potter Museum', /Potter Museum/],
    ['Trinity College', /^Leeper$/], ['Melbourne Connect', /^Melbourne Connect$/], ['The Spot', /^The Spot/],
    ['Argyle Square', /^Argyle Square$/],
    ['University Square', /^University Square$/], ['North Lawn', /^North Lawn$/],
    ['Carlton Gardens', /^Carlton Gardens$/],
    ['Macarthur Square', /^Macarthur Square$/], ['Melbourne Business School', /^Melbourne Business School/],
  ]) {
    const b = buildings.records.find(r => (r.offset ?? 0) < 0.25 && re.test(r.name || ''));
    if (b) {
      const ring = b.rings[0], cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
      const v = ring.reduce((best, p) => Math.hypot(p[0] + 40, p[1]) < Math.hypot(best[0] + 40, best[1]) ? p : best);
      const dx = v[0] - cx, dz = v[1] - cz, L = Math.hypot(dx, dz) || 1, x = v[0] + dx / L * 6, z = v[1] + dz / L * 6;
      stops.push({ name: label, x, z, yaw: Math.atan2(x - cx, z - cz) });
      continue;
    }
    const matchingAreas = data.areas.filter(a => re.test(a.name || ''));
    for (const a of matchingAreas) {
      const ring = toPts(a.rings[0]);
      const x = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
      const z = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
      if (!(x >= field.x0 && x <= field.x0 + field.W && z >= field.z0 && z <= field.z0 + field.D)) continue;
      stops.push({ name: label, x, z, yaw: 0, openArea: true });
      break;
    }
  }
  const placeData = await directory;
  const places = createPlaceDirectory(placeData);
  const streetLife = buildStreetLife(data, placeData, field, buildings);
  scene.add(streetLife.group);
  const walk = createCampusWalk(await route, {
    panel: $('walk'), target: $('walk-target'), distance: $('walk-distance'), end: $('walk-end'),
  });
  $('walk-end').addEventListener('click', () => canvas.focus());
  let riding = null, queuedStop = null, exitRequested = false;
  const transit = parkville ? [...STATION_ENTRANCES, ...trams.stops] : [];
  const rideButton = $('tram-action'), rideStatus = $('tram-status'), quadButton = $('quad-action');
  function quadDestination() {
    if (!parkville || riding) return null;
    const { x, z } = player.pos;
    if (inside(QUAD_LAWN, x, z)) return QUAD_EXIT;
    if (Math.hypot(x - QUAD_EXIT.x, z - QUAD_EXIT.z) < 7) return QUAD_COURTYARD;
    return null;
  }
  function useQuadGate() {
    const destination = quadDestination();
    if (!destination) return false;
    arrive(destination);
    canvas.focus();
    return true;
  }
  quadButton.addEventListener('click', useQuadGate);
  function board(tram) {
    riding = tram;
    queuedStop = null;
    walk.stop();
    player.look(tram.tram.rotation.y, -.28);
  }
  function rideAction() {
    if (riding) {
      if (riding.at) {
        const stop = riding.at;
        riding = null; exitRequested = false;
        arrive(stop);
      } else exitRequested = true;
    } else if (queuedStop) {
      queuedStop = null;
    } else if (!player.state.cycling) {
      const platform = trams.platformNear(player.pos);
      const tram = trams.tramAt(platform);
      if (tram) board(tram);
      else queuedStop = platform;
    }
    canvas.focus();
  }
  rideButton.addEventListener('click', rideAction);
  addEventListener('keydown', e => {
    if (e.code === 'KeyE' && !e.repeat && !e.target.closest?.('button, select, input')
      && $('loading').classList.contains('done') && !useQuadGate()) rideAction();
  });

  if (parkville) {
    const destinations = [];
    const select = $('destination');
    const addGroup = (label, items) => {
      if (!items.length) return;
      const options = document.createElement('optgroup');
      options.label = label;
      for (const stop of items) {
        options.append(new Option(stop.menuName || stop.name, String(destinations.length)));
        destinations.push(stop);
      }
      select.append(options);
    };
    addGroup('Landmarks and squares', stops);
    addGroup('Train and tram stops', transit);
    addGroup('Campus buildings', places.buildings);
    addGroup('Streets and paths', places.streets);
    $('destination').addEventListener('change', e => {
      if (e.target.value === '') return;
      walk.stop();
      riding = null; queuedStop = null; exitRequested = false;
      arrive(destinations[Number(e.target.value)]);
      e.target.value = '';
      canvas.focus();
    });
    arrive(stops[1]);
  } else {
    $('destination').hidden = true;
    arrive({ x: 0, z: 0, yaw: 0 });
  }

  // time of day: a menu, and T steps through the presets
  PRESETS.forEach(([value, label]) => $('daytime').add(new Option(label, value)));
  const setTime = value => { daytime.setMode(value); $('daytime').value = value; };
  $('daytime').value = daytime.mode;
  $('daytime').addEventListener('change', e => { setTime(e.target.value); canvas.focus(); });
  addEventListener('keydown', e => {
    if (e.code !== 'KeyT' || e.target.tagName === 'SELECT') return;
    const i = PRESETS.findIndex(([v]) => v === daytime.mode);
    setTime(PRESETS[(i + 1) % PRESETS.length][0]);
  });

  const minimap = createMinimap($('minimap'), { data, field, groundCanvas: ground.texture.image, stops: parkville ? [...stops, ...transit] : [], places });

  // place names: the smallest named area under the player, at most 4 times a second
  const named = data.areas.filter(a => a.name).map(a => ({ name: a.name, rings: a.rings.map(toPts) })).map(a => ({ ...a, size: Math.abs(area(a.rings[0])) })).sort((a, b) => a.size - b.size);
  let placeAt = 0;
  const place = t => {
    if (t - placeAt < 250) return; placeAt = t;
    const p = player.pos, b = buildings.grid.at(p.x, p.z).find(b => b.name && inside(b.rings, p.x, p.z));
    const closeToStop = lastStop && Math.hypot(p.x - lastStop.x, p.z - lastStop.z) < 14;
    const nearby = (parkville ? [...stops, ...transit, ...places.buildings] : [])
      .map(stop => [stop, Math.hypot(p.x - stop.x, p.z - stop.z)])
      .filter(([stop, distance]) => distance < (stop.openArea ? 70 : 25))
      .sort((a, b) => a[1] - b[1])[0]?.[0];
    const areaHere = named.find(a => inside(a.rings, p.x, p.z))?.name;
    const here = (closeToStop && lastStop.name) || b?.name || areaHere || nearby?.name || '';
    if ($('place').textContent !== here) $('place').textContent = here;
    const street = places.nearbyStreets(p.x, p.z, 24)[0]?.name || 'Parkville campus';
    if ($('street').textContent !== street) $('street').textContent = street;
    const clock = daytime.clock();
    if ($('clock').textContent !== clock) $('clock').textContent = clock;
  };

  let intro = parkville, introTime = 0;
  const gameplayNear = camera.near;
  if (intro) camera.near = 12;
  const titleFocus = new THREE.Vector3(-40, 2, -10);
  const titleTarget = new THREE.Vector3(-40, 8, -10);
  const resize = () => {
    const w = innerWidth || 1280, h = innerHeight || 800; // a hidden pane can report 0x0
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
    post.setSize(w, h);
    night.resize(h * renderer.getPixelRatio(), camera.fov);
  };
  addEventListener('resize', resize); resize();

  const frame = dt => {
    const fc = window.toolkit?.freeCam; // debug: a free camera { pos: [x, y, z], at: [x, y, z] }
    const title = intro && !fc;
    if (title) {
      introTime += dt;
      trams.update(dt);
      streetLife.update(dt, camera.position);
      // A tighter near plane improves depth precision in the aerial view.
      const angle = 2.2 + introTime * 0.025;
      camera.position.set(-40 + 210 * Math.sin(angle), 95, -10 + 210 * Math.cos(angle));
      camera.lookAt(titleTarget);
      player.rig.visible = false;
      player.shadow.visible = false;
    } else {
      daytime.update(dt);
      trams.update(dt);
      streetLife.update(dt, camera.position);
      if (riding?.at && (exitRequested || riding.at === riding.platforms.at(-1))) {
        const stop = riding.at;
        riding = null; exitRequested = false;
        arrive(stop);
      }
      const platform = !riding && !player.state.cycling ? trams.platformNear(player.pos) : null;
      if (queuedStop) {
        if (player.state.cycling || Math.hypot(player.pos.x - queuedStop.x, player.pos.z - queuedStop.z) >= 14) {
          queuedStop = null;
        } else {
          const arriving = trams.tramAt(queuedStop);
          if (arriving) board(arriving);
        }
      }
      player.update(dt, riding?.tram);
      const quadTarget = quadDestination();
      quadButton.hidden = !quadTarget;
      if (quadTarget) quadButton.textContent = quadTarget === QUAD_EXIT ? 'Exit Old Quad · E' : 'Enter Old Quad · E';
      rideButton.hidden = !riding && !platform && !queuedStop;
      rideButton.disabled = exitRequested;
      rideButton.textContent = riding ? (riding.at ? 'Get off tram' : 'Request next stop')
        : queuedStop ? 'Cancel boarding' : trams.tramAt(platform) ? 'Board tram' : 'Board next tram';
      const next = riding?.platforms.find(stop => stop.distance > riding.distance + .001);
      const message = exitRequested ? 'Stopping at the next stop'
        : riding ? (riding.at?.name || (next && `Next stop: ${next.name}`) || '')
          : queuedStop ? `Waiting at ${queuedStop.name} · stay near the stop`
            : platform ? `${platform.menuName} · E to board` : '';
      if (rideStatus.textContent !== message) rideStatus.textContent = message;
      if (fc) {
        camera.position.set(...fc.pos);
        camera.lookAt(...fc.at);
      }
    }
    for (const tuft of lawn.children) {
      const { center, radius } = tuft.geometry.boundingSphere;
      tuft.visible = center.distanceToSquared(camera.position) < (46 + radius) ** 2;
    }
    if (!title) sunlight.update(player.pos, performance.now());
    sky.update(camera.position); trees.update(camera.position);
    place(performance.now());
    if (!intro) {
      walk.update(player.pos);
      minimap.draw(player.pos, player.state.camYaw, walk.route);
    }
    post.render(scene, camera, U.uNight.value, title ? 0.45 : 1);
  };
  sunlight.capture(intro ? titleFocus : player.pos);
  const info = { name, buildings: buildings.stats, landmarks: landmarks.stats, trees: trees.stats, streets: streets.stats, streetLife: streetLife.stats };
  installDebug({ renderer, frame, player, heightAt, info });
  Object.assign(window.toolkit, { daytime, scene, camera, THREE, trams });
  console.info('toolkit: built', info);

  let last = performance.now();
  renderer.setAnimationLoop(t => { frame(Math.min(0.1, (t - last) / 1000)); last = t; });
  clearTimeout(slow);
  bar(1, '');
  $('status').hidden = true;
  $('loading').classList.add('ready');
  $('enter').hidden = false;
  function begin() {
    intro = false;
    camera.near = gameplayNear;
    camera.updateProjectionMatrix();
    player.shadow.visible = true;
    $('loading').classList.add('done');
    setTimeout(() => $('hint').classList.add('faded'), 9000);
    canvas.focus();
    if (matchMedia('(pointer: fine)').matches) canvas.requestPointerLock?.()?.catch(() => {});
  }
  $('enter').addEventListener('click', begin);
  if (parkville && walk.startPoint) {
    $('start-walk').hidden = false;
    $('start-walk').addEventListener('click', () => {
      const [x, z] = walk.startPoint;
      arrive({ name: 'Swanston Street', x, z, yaw: -0.19 });
      walk.start();
      begin();
    });
  }
}

main().catch(e => { console.error(e); if (!$('loading').classList.contains('error')) fail(`Something went wrong: ${e.message}`); });
