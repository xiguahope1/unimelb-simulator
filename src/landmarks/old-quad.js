// Old Quadrangle's sandstone trim and Gothic bay rhythm follow the mapped walls.
// The building mesh behind this detail supplies the roof, massing and collision.
export default function oldQuad({ THREE, building, paint, mergeGeometries, material }, colours = {}) {
  const { rings, base, h } = building;
  const { stone = '#c9ad83', moulding = '#dfc69c', plinth = '#a28b6e' } = colours;
  const recess = '#473d35', glass = '#687179';
  const parts = [];

  // Quadrangle Lawn's OSM centre, projected from the Parkville map origin.
  // Some of the buildings surrounding it are mapped as separate wings.
  const lawnX = -5.28, lawnZ = -55.29;
  // Using the same wall-local coordinate system for all the trim also works
  // on the reverse-oriented courtyard rings.
  for (const [ringIndex, ring] of rings.entries()) {
    for (let i = 0; i < ring.length; i++) {
      const [x, z] = ring[i], [nextX, nextZ] = ring[(i + 1) % ring.length];
      const dx = nextX - x, dz = nextZ - z, width = Math.hypot(dx, dz);
      if (width < 0.6) continue;
      const along = ((lawnX - x) * dx + (lawnZ - z) * dz) / width;
      const outward = ((lawnX - x) * dz - (lawnZ - z) * dx) / width;
      const courtyard = ringIndex > 0 || (along > -2 && along < width + 2 && outward > 1 && outward < 22);
      const count = Math.max(1, Math.round(width / (courtyard ? 3.6 : 4.8)));
      const bay = width / count;
      const rotation = -Math.atan2(dz, dx);
      const place = (geometry, col, u, y, depth) => {
        geometry.translate(u, y, -depth).rotateY(rotation).translate(x, base, z);
        const flat = geometry.index ? geometry.toNonIndexed() : geometry;
        parts.push(paint(flat.deleteAttribute('uv'), col));
      };
      const box = (w, height, d, col, u, y, depth) =>
        place(new THREE.BoxGeometry(w, height, d), col, u, y, depth);
      const archPath = (s, w, spring, rise, sill = 0) => {
        s.moveTo(-w / 2, sill);
        s.lineTo(-w / 2, spring);
        s.quadraticCurveTo(-w * 0.5, spring + rise * 0.48, 0, spring + rise);
        s.quadraticCurveTo(w * 0.5, spring + rise * 0.48, w / 2, spring);
        s.lineTo(w / 2, sill);
        s.closePath();
        return s;
      };
      const lancet = (w, spring, rise, col, u, y, depth) => {
        const s = archPath(new THREE.Shape(), w, spring, rise);
        const geo = new THREE.ShapeGeometry(s, 5);
        // The exterior is on the negative wall-local z side.
        const idx = geo.index.array;
        for (let k = 0; k < idx.length; k += 3) [idx[k], idx[k + 2]] = [idx[k + 2], idx[k]];
        geo.computeVertexNormals();
        place(geo, col, u, y, depth);
      };

      box(width - 0.04, h, 0.12, stone, width / 2, h / 2, 0.03);
      box(width - 0.04, 0.55, 0.23, plinth, width / 2, 0.29, 0.08);
      box(width - 0.04, 0.18, 0.24, moulding, width / 2, h * 0.47, 0.10);
      box(width - 0.04, 0.28, 0.22, moulding, width / 2, h - 0.28, 0.11);
      if (width < 2.4) continue;

      for (let j = 0; j < count; j++) {
        const u = (j + 0.5) * bay;
        const upperY = h * 0.57, windowWidth = Math.min(1.52, bay * 0.49);
        const spring = Math.min(2.25, h * 0.19), rise = Math.min(0.8, h * 0.075);
        lancet(windowWidth + 0.22, spring + 0.04, rise + 0.12, moulding, u, upperY - 0.06, 0.14);
        lancet(windowWidth, spring, rise, glass, u, upperY, 0.15);
        box(0.09, spring + rise * 0.76, 0.07, moulding, u, upperY + (spring + rise * 0.76) / 2, 0.16);
        box(windowWidth, 0.08, 0.07, moulding, u, upperY + spring * 0.55, 0.16);
        box(windowWidth + 0.28, 0.12, 0.28, moulding, u, upperY - 0.06, 0.13);

        const lowerWidth = courtyard ? Math.min(bay - 0.35, 2.9) : windowWidth;
        const lowerY = courtyard ? 0.08 : h * 0.12;
        const lowerSpring = courtyard ? Math.min(2.8, h * 0.28) : spring * 0.82;
        const lowerRise = courtyard ? Math.min(1.13, h * 0.1) : rise;
        if (courtyard) {
          const frame = archPath(new THREE.Shape(), lowerWidth + 0.34, lowerSpring + 0.04, lowerRise + 0.16, -0.06);
          frame.holes.push(archPath(new THREE.Path(), lowerWidth, lowerSpring - 0.04, lowerRise, 0.04));
          place(new THREE.ExtrudeGeometry(frame, { depth: 0.63, bevelEnabled: false, curveSegments: 5 }),
            moulding, u, lowerY, 0.78);
          box(lowerWidth, 0.08, 0.82, '#9b8a70', u, lowerY - 0.035, 0.43);
        } else {
          lancet(lowerWidth + 0.27, lowerSpring, lowerRise + 0.12, moulding, u, lowerY, 0.151);
        }
        lancet(lowerWidth, lowerSpring - 0.04, lowerRise, courtyard ? recess : glass, u, lowerY, 0.16);
        if (!courtyard) {
          box(0.09, lowerSpring + lowerRise * 0.7, 0.08, moulding, u,
              lowerY + (lowerSpring + lowerRise * 0.7) / 2, 0.17);
        }
        if (j < count - 1) {
          const pier = (j + 1) * bay;
          const pierHeight = h * 0.45;
          box(0.37, pierHeight, 0.43, stone, pier, pierHeight / 2, 0.18);
          box(0.48, 0.14, 0.52, moulding, pier, pierHeight, 0.20);
        }
      }

      const merlons = Math.max(1, Math.floor(width / 1.8));
      for (let j = 0; j < merlons; j++) {
        const u = (j + 0.5) * width / merlons;
        box(0.72, 0.54, 0.55, stone, u, h + 0.91, -0.06);
        box(0.81, 0.12, 0.64, moulding, u, h + 1.23, -0.06);
      }
    }
  }
  return new THREE.Mesh(mergeGeometries(parts), material);
}
