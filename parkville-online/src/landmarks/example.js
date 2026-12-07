// landmarks/example.js: the pattern for a hand-built landmark. A generic small tower, made up for the sample data:
// a plinth, an arcaded ground storey (one arch through each side), a plain shaft with string courses, an open belfry
// with paired arches, a cornice and a pyramid roof. It is not any real building; copy the structure, not the shape.
//
// The rules it follows (keep them in yours):
// - Derive position and size from the map footprint (ctx.building) and stand on its level pad (building.base).
// - Build every part as a plain geometry, colour it per vertex with paint(), merge them all into ONE geometry, and
//   draw it with the shared material: here 1 draw call and ~2k triangles (budget: <= 20k triangles, <= 3 draw calls).
// - Model what reads at 20-60 m (arches, bands, cornices, roof pitch); paint anything smaller in a shader instead.
// - Coplanar faces z-fight: bands and trims stand a few centimetres proud of the wall, and walls meeting at a corner
//   are cut so they do not overlap face to face.
export default function exampleTower({ THREE, building, palette, paint, mergeGeometries, material }) {
  const [x0, z0, x1, z1] = building.box, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const s = Math.min(x1 - x0, z1 - z0), y0 = building.base, H = building.h, t = 0.5; // side, ground, height, wall thickness
  const wall = palette.wall, trim = palette.trim, roof = palette.roofPitched, dark = palette.base;
  const parts = [];
  const box = (w, h, d, y, col) => parts.push(paint(new THREE.BoxGeometry(w, h, d).translate(0, y + h / 2, 0), col));

  // A wall panel in the x/y plane with round-arched openings; an arch with y = 0 is cut up from the bottom edge.
  const arch = (path, cx, r, spring, seg = 10) => { for (let i = 0; i <= seg; i++) { const a = Math.PI - (i / seg) * Math.PI; path.lineTo(cx + Math.cos(a) * r, spring + Math.sin(a) * r); } };
  function panel(w, h, openings) {
    const shape = new THREE.Shape(); shape.moveTo(-w / 2, 0);
    for (const o of openings.filter(o => o.y === 0)) { shape.lineTo(o.x - o.r, 0); arch(shape, o.x, o.r, o.spring); shape.lineTo(o.x + o.r, 0); }
    shape.lineTo(w / 2, 0); shape.lineTo(w / 2, h); shape.lineTo(-w / 2, h); shape.closePath();
    for (const o of openings.filter(o => o.y > 0)) { const p = new THREE.Path(); p.moveTo(o.x - o.r, o.y); arch(p, o.x, o.r, o.spring); p.lineTo(o.x + o.r, o.y); p.closePath(); shape.holes.push(p); }
    return new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 1 });
  }
  // Four walls round a square of side `side`; the two side walls are shortened by the thickness so corners do not overlap.
  function storey(side, h, y, openings, col) {
    for (let k = 0; k < 4; k++) {
      const w = k % 2 ? side - 2 * t : side;
      parts.push(paint(panel(w, h, openings(w)).translate(0, y, side / 2 - t).rotateY(k * Math.PI / 2), col));
    }
  }

  const arcade = Math.min(5.5, H * 0.22), belfry = Math.min(5, H * 0.2), shaftTop = H - belfry - 1.2;
  box(s + 0.6, 1.4, s + 0.6, -0.8, dark);                                                    // plinth, sunk into the slope
  storey(s, arcade, 0.6, w => [{ x: 0, y: 0, r: w * 0.22, spring: arcade * 0.62 }], wall);    // arcade: one arch per side
  box(s - 2 * t, 0.3, s - 2 * t, arcade + 0.3, dark);                                        // ceiling seen through the arches
  box(s + 0.24, 0.45, s + 0.24, arcade + 0.6, trim);                                         // string course, proud of the wall
  box(s * 0.9, shaftTop - arcade - 1.05, s * 0.9, arcade + 1.05, wall);                       // shaft
  box(s * 0.9 + 0.16, 0.3, s * 0.9 + 0.16, shaftTop * 0.7, trim);                            // a second band
  box(s + 0.2, 0.5, s + 0.2, shaftTop, trim);                                                // belfry floor
  storey(s, belfry, shaftTop + 0.5, w => [-1, 1].map(k => ({ x: k * w * 0.2, y: 0.9, r: w * 0.12, spring: belfry * 0.6 })), wall);
  box(s - 2 * t, 0.2, s - 2 * t, shaftTop + 0.5, dark);                                      // belfry floor inside
  box(s + 0.5, 0.45, s + 0.5, shaftTop + 0.5 + belfry, trim);                                // cornice
  const roofH = Math.max(2, s * 0.55);
  parts.push(paint(new THREE.ConeGeometry((s + 0.6) * Math.SQRT1_2, roofH, 4, 1).rotateY(Math.PI / 4).translate(0, shaftTop + belfry + 0.95 + roofH / 2, 0), roof));

  const geo = mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g).deleteAttribute('uv')));
  geo.computeVertexNormals(); // the parts are non-indexed, so this keeps their faces flat
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(cx, y0, cz);
  return mesh;
}
