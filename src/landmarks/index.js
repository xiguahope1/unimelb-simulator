// landmarks/index.js: the registry of hand-built landmarks. One builder file per landmark, keyed here by the id of
// the map building it replaces (OSM "w<way id>" / "r<relation id>", or "s<n>" in the offline sample). The extruded
// building with that id is skipped (buildings.js), its footprint still blocks the player, and the builder's merged
// mesh stands in its place. See README.md in this folder for the workflow and the budget.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { palette, paint, solidMaterial } from '../look.js';
import exampleTower from './example.js';
import oldQuad from './old-quad.js';
import { hasParkvilleFacade, parkvilleFacade } from './parkville-facades.js';
import oldArts, { surveyedClockTower } from './old-arts.js';
import baillieu from './baillieu.js';
import { artsWest, melbourneSchoolOfDesign } from './modern.js';

export const LANDMARKS = {
  s4: exampleTower, // "Tower" in data/sample.json. Add yours: w123456789: myLibrary,
};

// The colleges' Gothic Revival wings: bluestone with pale sandstone dressings, same bay grammar as the Old Quad.
const bluestoneGothic = args => oldQuad(args, { stone: '#6e6c68', moulding: '#cdb991', plinth: '#545250' });

export const FACADES = {
  r12925326: bluestoneGothic, // Ormond College, O Wing
  w45544631: bluestoneGothic, // Trinity College, Leeper
  w45545226: bluestoneGothic, // Trinity College, Bishops'
  w45544157: bluestoneGothic, // Trinity College, Clarke's
  w22952361: oldArts,
  w459734246: oldQuad,
  r15584008: oldQuad,
  w22871257: baillieu,
  w22871271: artsWest,
  w301866004: melbourneSchoolOfDesign,
};

export function facadeFor(building) {
  if (building.caps) return hasParkvilleFacade(building) ? parkvilleFacade : undefined;
  if (building.survey) {
    if (building.h < 4) return;
    if (/^Arts West/.test(building.name || '')) return artsWest;
    if (building.id === 'w22952361') return;
    if (building.id === 'city-32990-0') return surveyedClockTower;
    if (/^Old Quadrangle/.test(building.name || '')) return oldQuad;
    if (building.id === 'r5668278') return bluestoneGothic; // Joined Ormond College wings.
  }
  return FACADES[building.id];
}

// Glass and window-recess colours used by the builders: these light up as rooms after dark.
const GLASS = ['#687179', '#45605b', '#5b716b', '#697b70', '#3f5055', '#364a50', '#43545a', '#424643', '#4c4942'].map(c => new THREE.Color(c));
function markGlass(mesh) {
  let g = mesh.geometry;
  if (g.index) g = mesh.geometry = g.toNonIndexed();
  const col = g.attributes.color, pos = g.attributes.position, glow = new Float32Array(col.count), c = new THREE.Color();
  for (let i = 0; i + 2 < col.count; i += 3) {
    c.fromBufferAttribute(col, i);
    if (!GLASS.some(k => Math.abs(k.r - c.r) + Math.abs(k.g - c.g) + Math.abs(k.b - c.b) < 0.004)) continue;
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3, y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const r = Math.abs(Math.sin(Math.floor(x / 5) * 12.9898 + Math.floor(y / 3.6) * 78.233 + Math.floor(z / 5) * 37.719) * 43758.5453) % 1;
    glow[i] = glow[i + 1] = glow[i + 2] = r < 0.3 ? 0 : 0.5 + r * 0.7;
    // glass that sits flush with its wall would z-fight once it glows: nudge it 2 cm out along its face normal
    const nrm = g.attributes.normal;
    if (nrm) for (let v = i; v < i + 3; v++) pos.setXYZ(v, pos.getX(v) + nrm.getX(v) * 0.02, pos.getY(v) + nrm.getY(v) * 0.02, pos.getZ(v) + nrm.getZ(v) * 0.02);
  }
  g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
}

export function buildLandmarks(records, heightAt) {
  const material = solidMaterial(), group = new THREE.Group(), built = [];
  // Keep near-flush cladding, glass and trim in front of the surveyed wall.
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -2;
  material.defines = { GLOW: '' };
  for (const rec of records) {
    const build = LANDMARKS[rec.id] || facadeFor(rec);
    if (!build) continue;
    try {
      const obj = build({ THREE, building: rec, heightAt, palette, paint, mergeGeometries, material });
      obj.name = `landmark:${rec.id}`;
      obj.traverse(o => { if (o.isMesh && o.geometry.attributes.color) markGlass(o); });
      group.add(obj);
      built.push(rec.id);
    } catch (e) { console.warn(`landmark ${rec.id} failed to build:`, e); } // a silent failure is easy to miss: check toolkit.info.landmarks
  }
  let triangles = 0, drawCalls = 0;
  group.traverse(o => { if (o.isMesh) { drawCalls++; const g = o.geometry; triangles += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  return { group, stats: { landmarks: built, drawCalls, triangles } };
}
