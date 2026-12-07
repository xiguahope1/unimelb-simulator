// Baillieu Library's east curtain wall faces Professors Walk and has its entrance near mid-span.
// The west wing repeats the glass grid. The mapped building extrusion supplies the wall and roof mass.
export default function buildBaillieu({ THREE, building, paint, mergeGeometries, material }) {
  const concrete = '#c6b9a5';
  const frames = '#b3b5a9';
  const glass = ['#45605b', '#5b716b', '#697b70'];
  const panels = ['#b46348', '#aa5949', '#c77c57', '#c8b59c'];
  const parts = [];
  const ring = building.rings[0];

  for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i];
    const [endX, endZ] = ring[(i + 1) % ring.length];
    const length = Math.hypot(endX - x, endZ - z);
    if (length < 12) continue;
    const dx = (endX - x) / length, dz = (endZ - z) / length;
    if (Math.abs(dz) < 0.8) continue;
    const rotation = Math.atan2(-dz, dx);
    const addBox = (u, y, offset, w, h, depth, color) => {
      const box = new THREE.BoxGeometry(w, h, depth)
        .rotateY(rotation)
        .translate(x + dx * u + dz * offset, building.base + y, z + dz * u - dx * offset);
      parts.push(paint(box, color));
    };

    const span = length - 0.14;
    const bays = Math.max(3, Math.round(span / 3.8));
    const width = span / bays;
    const storey = (building.h - 0.6) / 4;
    // Place the entry relative to the east-facing facade, 44% of the way south from its north corner.
    const entry = dz > 0 && length > 55 ? Math.round(bays * 0.44) : -1;
    addBox(length / 2, building.h / 2, 0.05, span, building.h + 0.15, 0.14, concrete);

    for (let floor = 0; floor < 4; floor++) {
      const bottom = floor * storey + 0.4;
      for (let bay = 0; bay < bays; bay++) {
        const u = 0.07 + width * (bay + 0.5);
        const door = floor === 0 && (bay === entry || bay === entry - 1);
        const spandrel = door ? 0 : 0.66;
        const glazing = storey - 0.2 - spandrel;
        addBox(u, bottom + glazing / 2, 0.15, width - 0.21, glazing, 0.08, glass[(bay + floor * 2) % glass.length]);
        addBox(u, bottom + glazing / 2, 0.21, 0.05, glazing, 0.06, frames);
        if (spandrel) {
          const color = floor === 0 ? panels[3] : panels[(bay * 3 + floor) % panels.length];
          addBox(u, bottom + glazing + spandrel / 2, 0.15, width - 0.21, spandrel, 0.08, color);
        }
      }
      addBox(length / 2, bottom + storey - 0.1, 0.2, span, 0.11, 0.16, frames);
    }

    for (let i = 0; i <= bays; i++) {
      addBox(0.07 + i * width, building.h / 2, 0.25, 0.11, building.h, 0.4, concrete);
    }
    if (entry >= 0) {
      const u = 0.07 + entry * width;
      addBox(u, storey + 0.06, 1.15, width * 2.35, 0.33, 2.45, '#dfd1b9');
      addBox(u, storey - 0.13, 1.15, width * 2.16, 0.08, 2.21, '#797a6d');
    }
  }

  return parts.length ? new THREE.Mesh(mergeGeometries(parts), material) : new THREE.Group();
}
