// Individual façade details for three surveyed Parkville landmarks.
const STYLES = {
  '812047': { brick: '#8f5143', trim: '#c1ac8d', glass: '#3f5055', floors: [2.0, 5.9, 9.4],
    spacing: 2.9, window: 1.26, height: 1.72 },
  '817156': { brick: '#bbab8f', trim: '#d0c1a4', glass: '#4c4942', floors: [1.7, 5.2],
    spacing: 3.35, window: 1.37, height: 2.02 },
  '817215': { brick: '#ac9274', trim: '#c5b8a0', glass: '#43545a',
    floors: [1.25, 4.6, 8.5, 12.1, 15.8, 19.5, 23.1, 26.7],
    spacing: 2.75, window: 1.77, height: 1.5 },
};

export function hasParkvilleFacade(building) {
  return Boolean(building.caps && STYLES[building.structure]);
}

export function parkvilleFacade({ THREE, building, paint, mergeGeometries, material }) {
  const { rings, base, h, offset, structure } = building;
  const style = STYLES[structure];
  const peterHall = structure === '812047';
  const oldPhysics = structure === '817156';
  const davidCaro = structure === '817215';
  const parts = [];

  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [x, z] = ring[i], [ex, ez] = ring[(i + 1) % ring.length];
      const dx = ex - x, dz = ez - z, length = Math.hypot(dx, dz);
      if (length < 1.15) continue;
      const angle = -Math.atan2(dz, dx);
      const place = (geometry, color, along, y, projection) => {
        const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
        nonIndexed.translate(along, y, -projection).rotateY(angle).translate(x, base, z);
        parts.push(paint(nonIndexed.deleteAttribute('uv'), color));
      };
      const box = (width, height, depth, color, along, y, projection) =>
        place(new THREE.BoxGeometry(width, height, depth), color, along, y, projection);
      const arch = (width, spring, peak, color, along, y, projection) => {
        const contour = new THREE.Shape();
        contour.moveTo(-width / 2, 0);
        contour.lineTo(-width / 2, spring);
        contour.quadraticCurveTo(-width / 2, spring + peak * 0.45, 0, spring + peak);
        contour.quadraticCurveTo(width / 2, spring + peak * 0.45, width / 2, spring);
        contour.lineTo(width / 2, 0);
        contour.closePath();
        const face = new THREE.ShapeGeometry(contour, 8).rotateY(Math.PI);
        place(face, color, along, y, projection);
      };

      box(length - 0.025, h - 0.012, 0.08, style.brick, length / 2, h / 2, 0.05);
      const bays = Math.round(length / style.spacing);
      if (!bays || length < 2.5) continue;
      const span = length / bays;
      // Main Swanston Street doorway on Peter Hall's long east-facing wall.
      const portal = peterHall && offset < 0.1 && h > 4 && dz / length > 0.8 && (x + ex) / 2 > 270 && length > 23;
      if (portal) {
        const centre = length / 2;
        arch(3.25, 2.55, 0.9, style.trim, centre, 0.03, 0.13);
        arch(2.49, 2.34, 0.69, '#303537', centre, 0.13, 0.154);
        box(0.075, 2.42, 0.06, '#92765f', centre, 1.3, 0.18);
        box(3.22, 0.14, 0.48, style.trim, centre, 0.065, 0.23);
      }
      for (const floor of style.floors) {
        const centreY = floor - offset;
        if (centreY - style.height / 2 < 0.12 || centreY + style.height / 2 > h - 0.05) continue;
        for (let bay = 0; bay < bays; bay++) {
          const centre = (bay + 0.5) * span;
          if (portal && Math.abs(centre - length / 2) < 2.2 && floor < 3) continue;
          const width = Math.min(style.window, span * 0.72);
          box(width + 0.22, style.height + 0.18, 0.15, style.trim, centre, centreY, 0.13);
          box(width, style.height, 0.025, style.glass, centre, centreY, 0.22);
          if (!davidCaro || width > 1.45) {
            box(0.075, style.height, 0.05, style.trim, centre, centreY, 0.24);
          }
          if (oldPhysics) {
            box(width, 0.085, 0.05, style.trim, centre, centreY + style.height * 0.18, 0.24);
          }
          box(width + 0.34, 0.115, 0.28, style.trim, centre, centreY - style.height / 2 - 0.07, 0.19);
        }
      }
      if (davidCaro) {
        for (let bay = 1; bay < bays; bay++) {
          box(0.33, h - 0.045, 0.29, style.trim, bay * span, h / 2, 0.14);
        }
      } else if (offset === 0 || oldPhysics) {
        box(length - 0.02, 0.18, 0.29, style.trim, length / 2, h - 0.16, 0.13);
      }
      if (peterHall && offset >= 5.25 && h > 5 && offset + h < 13 && x > 247 && ex > 247) {
        for (let j = 0; j < bays; j++) {
          box(0.53, 0.35, 0.21, style.trim, (j + 0.5) * span, h - 0.2, 0.12);
        }
      }
    }
  }
  return parts.length ? new THREE.Mesh(mergeGeometries(parts), material) : new THREE.Group();
}
