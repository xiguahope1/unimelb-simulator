// landmarks/index.js: the registry of hand-built landmarks. One builder file per landmark, keyed here by the id of
// the map building it replaces (OSM "w<way id>" / "r<relation id>", or "s<n>" in the offline sample). The extruded
// building with that id is skipped (buildings.js), its footprint still blocks the player, and the builder's merged
// mesh stands in its place. See README.md in this folder for the workflow and the budget.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { palette, paint, solidMaterial } from '../look.js';
import exampleTower from './example.js';
import oldQuad from './old-quad.js';
import oldArts from './old-arts.js';
import baillieu from './baillieu.js';
import { artsWest, melbourneSchoolOfDesign } from './modern.js';

export const LANDMARKS = {
  s4: exampleTower, // "Tower" in data/sample.json. Add yours: w123456789: myLibrary,
};

const FACADES = {
  w22952361: oldArts,
  w459734246: oldQuad,
  r15584008: oldQuad,
  w22871257: baillieu,
  w22871271: artsWest,
  w301866004: melbourneSchoolOfDesign,
};

export function buildLandmarks(records, heightAt) {
  const material = solidMaterial(), group = new THREE.Group(), built = [];
  for (const rec of records) {
    const build = LANDMARKS[rec.id] || FACADES[rec.id];
    if (!build) continue;
    try {
      const obj = build({ THREE, building: rec, heightAt, palette, paint, mergeGeometries, material });
      obj.name = `landmark:${rec.id}`;
      group.add(obj);
      built.push(rec.id);
    } catch (e) { console.warn(`landmark ${rec.id} failed to build:`, e); } // a silent failure is easy to miss: check toolkit.info.landmarks
  }
  let triangles = 0, drawCalls = 0;
  group.traverse(o => { if (o.isMesh) { drawCalls++; const g = o.geometry; triangles += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  return { group, stats: { landmarks: built, drawCalls, triangles } };
}
