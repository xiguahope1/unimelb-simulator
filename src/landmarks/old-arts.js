// The mapped Old Arts roof height excludes its castellated tower.
export default function oldArts({ THREE, building, paint, mergeGeometries, material }) {
  const stone = '#c4a980', trim = '#e0c69a', recess = '#4c4942';
  const group = new THREE.Group(), parts = [];
  const box = (w, h, d, x, y, z, color) =>
    parts.push(paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color));

  box(7.4, 24.2, 7.4, 0, 12.1, 0, stone);
  for (const y of [9.9, 15.3, 21.9, 24.0]) box(7.75, 0.26, 7.75, 0, y, 0, trim);
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
    box(1.05, 25.7, 1.05, dx * 3.52, 12.85, dz * 3.52, stone);
    box(1.29, 0.45, 1.29, dx * 3.52, 25.7, dz * 3.52, trim);
  }
  for (const n of [-2.45, -0.8, 0.8, 2.45]) for (const side of [-1, 1]) {
    box(0.92, 0.86, 0.48, n, 24.56, side * 3.47, trim);
    box(0.48, 0.86, 0.92, side * 3.47, 24.56, n, trim);
  }
  const disk = (r, z) =>
    new THREE.CylinderGeometry(r, r, 0.075, 24).rotateX(Math.PI / 2).translate(0, 19.25, z);
  const face = [
    paint(disk(1.39, 3.72), trim), paint(disk(1.22, 3.79), recess),
    paint(new THREE.BoxGeometry(0.07, 0.74, 0.05).rotateZ(0.22).translate(-0.07, 19.6, 3.86), trim),
    paint(new THREE.BoxGeometry(0.07, 0.54, 0.05).rotateZ(-0.97).translate(0.2, 19.4, 3.86), trim),
  ];
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    face.push(paint(new THREE.BoxGeometry(0.045, 0.15, 0.04).rotateZ(-a)
      .translate(Math.sin(a) * 1.06, 19.25 + Math.cos(a) * 1.06, 3.86), trim));
  }
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    parts.push(...face.map(geo => geo.clone().rotateY(angle)));
  }
  group.add(new THREE.Mesh(mergeGeometries(parts), material));
  const [west, , east, south] = building.box;
  group.position.set((west + east) / 2, building.base, south - 4.8);
  group.rotation.y = -0.14;
  return group;
}

// The survey supplies the Old Arts tower's walls. Place the clock faces and
// sandstone crown on those walls, so the trim follows the measured orientation.
export function surveyedClockTower({ THREE, building, paint, mergeGeometries, material }) {
  const { rings: [outline], base, top, h } = building;
  const parts = [];
  const stone = '#d6ba92', dark = '#4c4942';
  for (let i = 0; i < outline.length; i++) {
    const [x, z] = outline[i], [nx, nz] = outline[(i + 1) % outline.length];
    const dx = nx - x, dz = nz - z, width = Math.hypot(dx, dz);
    if (width < 3) continue;
    const angle = -Math.atan2(dz, dx);
    const place = (geometry, tint, along, y, depth) => {
      geometry.translate(along, y, -depth).rotateY(angle).translate(x, 0, z);
      parts.push(paint(geometry, tint));
    };
    const box = (w, height, d, colour, along, y, depth) =>
      place(new THREE.BoxGeometry(w, height, d), colour, along, y, depth);
    const disk = (radius, colour, depth) => place(
      new THREE.CylinderGeometry(radius, radius, 0.06, 24).rotateX(Math.PI / 2),
      colour, width / 2, base + h * 0.72, depth);
    disk(1.3, stone, 0.12);
    disk(1.12, dark, 0.19);
    const clockY = base + h * 0.72;
    for (let tick = 0; tick < 12; tick++) {
      const theta = tick * Math.PI / 6;
      const mark = new THREE.BoxGeometry(0.055, 0.16, 0.04).rotateZ(-theta);
      place(mark, stone, width / 2 + Math.sin(theta) * 0.96, clockY + Math.cos(theta) * 0.96, 0.24);
    }
    place(new THREE.BoxGeometry(0.075, 0.75, 0.045).rotateZ(0.22), stone, width / 2 - 0.07, clockY + 0.28, 0.26);
    place(new THREE.BoxGeometry(0.075, 0.53, 0.045).rotateZ(-0.96), stone, width / 2 + 0.16, clockY + 0.12, 0.26);
    box(width, 0.26, 0.35, stone, width / 2, top - 0.45, 0.05);
    for (let along = 0.9; along < width - 0.7; along += 1.45) {
      box(0.75, 0.68, 0.50, stone, along, top + 0.24, -0.13);
    }
  }
  return parts.length ? new THREE.Mesh(mergeGeometries(parts), material) : new THREE.Group();
}
