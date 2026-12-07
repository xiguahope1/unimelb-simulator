# Landmarks

Most buildings are extruded from their map footprint by `src/buildings.js`. The few that people recognise first
(the library, the chapel, the clock tower) deserve a hand-built model. This folder is where those live.

## The pattern

1. **Find the building's id** in your `data/<name>.json`: OSM ways are `w<id>`, relations `r<id>`. Search for its
   `name`, or walk there and read `toolkit.player.pos`, then look for the footprint that contains that point.
2. **One builder file per landmark**: `src/landmarks/<name>.js`, exporting a default function. Copy `example.js`.
   The function receives `{ THREE, building, heightAt, palette, paint, mergeGeometries, material }`:
   - `building`: the map record: `rings` (footprint, local metres), `base` (the level pad's height), `h`, `top`,
     `box` ([x0, z0, x1, z1]).
   - `paint(geometry, hex)` colours a part per vertex; `mergeGeometries` joins the parts; `material` is the one shared
     material. Return a `THREE.Object3D` positioned in world space.
3. **Register it** in `index.js`: `w123456789: myLibrary,`. The extruded building with that id disappears and yours
   stands in its place. Its footprint still blocks the player.
4. **Check it**: `toolkit.info.landmarks` lists what was built (a builder that throws only logs a warning), then put
   the camera where a real photo was taken and `await toolkit.snap('library-front', 30)`.

## Budget and rules

- At most **20k triangles** and **3 draw calls** per landmark: merge everything, share materials. The example is
  one draw call and well under 1k triangles.
- Model what reads from 20-60 m away: bays, arches, cornices, towers, roof pitch and overhang. Paint anything
  smaller. Arches 8-12 segments, round things 8-16 sides. Depth (arcades, recesses, eaves) beats detail.
- Coplanar faces flicker (z-fighting): keep trims and bands a few centimetres proud of the wall, and cut walls that
  meet at a corner so their faces don't overlap.
- Stand on `building.base`; sink plinths a little below it so slopes never show a gap.
- Build from real ground-level photos (Wikimedia Commons, the university's own pages, Mapillary, news). Never
  import third-party models or photo textures; look at them, then model it yourself.

## Many landmarks at once

The campus-landmarks skill (https://stanfordsimulator.com/landmarks) runs this workflow with one coding agent per
building in parallel: each researches photos, builds its own file here, snapshots against the photos and iterates,
while the main session reviews. One file per landmark is what lets them work without stepping on each other.
