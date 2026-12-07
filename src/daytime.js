// daytime.js: the campus runs on Melbourne's real clock. The sun sits where it really is over Parkville right now
// (solar position from the date), and the sky, light, fog, windows and lamps follow it through the day and night.
// Presets (dawn, noon, golden hour, dusk, night) sweep the clock to that moment of today and let it run on from there.
import * as THREE from 'three';
import { U } from './look.js';

const LAT = -37.7983, LON = 144.9610, RAD = Math.PI / 180, HOUR = 3600e3;

// Sun elevation and azimuth (degrees; azimuth from north, clockwise). Low-precision almanac, good to ~0.5°.
export function solar(date, lat = LAT, lon = LON) {
  const d = date.getTime() / 86400e3 - 10957.5; // days since J2000.0
  const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, e = (23.439 - 3.6e-7 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  const H = (gmst * 15 + lon) * RAD - ra, phi = lat * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
  return { elevation: alt / RAD, azimuth: (az / RAD + 360) % 360 };
}

const dirOf = (elevation, azimuth, out = new THREE.Vector3()) => {
  const e = elevation * RAD, a = azimuth * RAD;
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); // -z is north
};

// The look at a given sun elevation. Night keys describe moonlight.
const KEYS = [
  { e: -18, top: '#050a18', mid: '#0c1530', hor: '#18223d', horSun: '#1d2644', sun: '#d4e0f8', tint: [0.19, 0.23, 0.36], shade: [0.62, 0.68, 0.9], bounce: [0.01, 0.01, 0.02], fog: 0.00055 },
  { e: -8, top: '#0b1430', mid: '#1c2a52', hor: '#33405f', horSun: '#5a3f5c', sun: '#d4e0f8', tint: [0.22, 0.25, 0.38], shade: [0.62, 0.66, 0.88], bounce: [0.01, 0.01, 0.02], fog: 0.0005 },
  { e: -3, top: '#203465', mid: '#5a6490', hor: '#c08e8c', horSun: '#f5925a', sun: '#ff9a62', tint: [0.66, 0.5, 0.5], shade: [0.56, 0.58, 0.8], bounce: [0.05, 0.03, 0.03], fog: 0.00035 },
  { e: 3, top: '#4877b8', mid: '#a7b4d4', hor: '#f2c8a2', horSun: '#ffa865', sun: '#ffbd7c', tint: [1.18, 0.82, 0.56], shade: [0.56, 0.6, 0.82], bounce: [0.1, 0.05, 0.03], fog: 0.00028 },
  { e: 12, top: '#6a9fd8', mid: '#b4d0ec', hor: '#f0dbc6', horSun: '#ffd09a', sun: '#ffdfa8', tint: [1.18, 0.98, 0.76], shade: [0.6, 0.65, 0.8], bounce: [0.09, 0.06, 0.04], fog: 0.00022 },
  { e: 22, top: '#7db4e3', mid: '#b5d8f1', hor: '#e0eaf1', horSun: '#f8e5ce', sun: '#fff2d0', tint: [1.14, 1.02, 0.84], shade: [0.62, 0.68, 0.8], bounce: [0.08, 0.06, 0.04], fog: 0.0002 },
  { e: 45, top: '#4f92dc', mid: '#9ccaf0', hor: '#d9e8f3', horSun: '#eef0ea', sun: '#fff8e8', tint: [1.1, 1.06, 0.98], shade: [0.64, 0.7, 0.84], bounce: [0.07, 0.06, 0.05], fog: 0.00018 },
].map(k => ({ ...k, top: new THREE.Color(k.top), mid: new THREE.Color(k.mid), hor: new THREE.Color(k.hor), horSun: new THREE.Color(k.horSun), sun: new THREE.Color(k.sun) }));

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const MOON = { elevation: 38, azimuth: 25 }; // a fixed moon high in the northern sky (southern hemisphere)

export const PRESETS = [
  ['live', 'Live time'], ['dawn', 'Sunrise'], ['morning', 'Morning'], ['noon', 'Midday'],
  ['golden', 'Golden hour'], ['dusk', 'Dusk'], ['night', 'Night'],
];

export function createDaytime() {
  let offset = 0, target = 0, mode = 'live';
  const now = () => new Date(Date.now() + offset);
  const light = new THREE.Vector3(), glow = new THREE.Vector3();
  const tmp = new THREE.Color();
  let state = { elevation: 0, azimuth: 0 };

  // sunrise, solar noon and sunset nearest to t
  function events(t) {
    let rise, set, noon, best = -99, prev = solar(new Date(t - 13 * HOUR)).elevation;
    for (let s = t - 13 * HOUR + 300e3; s <= t + 13 * HOUR; s += 300e3) {
      const e = solar(new Date(s)).elevation;
      if (prev < 0 && e >= 0 && (!rise || Math.abs(s - t) < Math.abs(rise - t))) rise = s;
      if (prev >= 0 && e < 0 && (!set || Math.abs(s - t) < Math.abs(set - t))) set = s;
      if (e > best && Math.abs(s - t) < 12 * HOUR) { best = e; noon = s; }
      prev = e;
    }
    return { rise: rise ?? t, set: set ?? t, noon: noon ?? t };
  }

  function setMode(name) {
    mode = name;
    if (name === 'live') { target = 0; return; }
    const t = Date.now(), { rise, set, noon } = events(t);
    const at = { dawn: rise + 0.3 * HOUR, morning: rise + 2.5 * HOUR, noon, golden: set - 0.75 * HOUR, dusk: set + 0.3 * HOUR, night: set + 3 * HOUR }[name];
    target = at - t;
  }

  function update(dt) {
    offset += (target - offset) * Math.min(1, dt * 2.4); // presets sweep the sky over a couple of seconds
    if (Math.abs(target - offset) < 1000) offset = target;
    state = solar(now());
    const e = state.elevation;

    let i = 0; while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
    const a = KEYS[i], b = KEYS[i + 1], t = smooth(a.e, b.e, e);
    const mix = (k, u) => u.value.copy(a[k]).lerp(tmp.copy(b[k]), t);
    mix('top', U.uSkyTop); mix('mid', U.uSkyMid); mix('hor', U.uHorizon); mix('horSun', U.uHorizonSun); mix('sun', U.uSunColor);
    U.uSunTint.value.fromArray(a.tint).lerp(new THREE.Vector3(...b.tint), t);
    U.uShadeMul.value.fromArray(a.shade).lerp(new THREE.Vector3(...b.shade), t);
    U.uBounce.value.fromArray(a.bounce).lerp(new THREE.Vector3(...b.bounce), t);
    U.uFog.value.x = a.fog + (b.fog - a.fog) * t;

    // the scene is lit by the sun until it is well down, then by the moon
    if (e > -6) dirOf(Math.max(e, 2.5), state.azimuth, light);
    else dirOf(MOON.elevation, MOON.azimuth, light);
    U.uSunDir.value.copy(light);
    U.uGlowDir.value.copy(dirOf(Math.max(e, 0), state.azimuth, glow));
    U.uNight.value = smooth(1.5, -7, e);
    U.uStars.value = smooth(-4, -13, e);
    U.uTime.value += dt;
    return state;
  }

  const clockFmt = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', minute: '2-digit', hour12: true });
  return {
    update, setMode, now, get mode() { return mode; }, get sun() { return state; },
    clock: () => clockFmt.format(now()).replace(/\s?([ap])\.?m\.?/i, (_, x) => ` ${x.toUpperCase()}M`),
    // debug: jump straight to a Melbourne hour today, e.g. toolkit.daytime.at(21.5)
    at(hour) {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map(p => [p.type, p.value]));
      const cur = +parts.hour + +parts.minute / 60;
      mode = 'fixed'; target = offset = (hour - cur) * HOUR;
    },
  };
}
