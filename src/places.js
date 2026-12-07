import { Grid, closest, toPts } from './geom.js';

export function createPlaceDirectory(data = { buildings: [], streets: [] }) {
  const buildings = data.buildings.map(building => {
    const [px, pz] = building.p, [edgeX, edgeZ] = building.edge;
    const dx = edgeX - px, dz = edgeZ - pz;
    const length = Math.hypot(dx, dz) || 1;
    return {
      name: building.name,
      menuName: building.number ? `${building.name} · ${building.number}` : building.name,
      x: edgeX + dx * 5 / length, z: edgeZ + dz * 5 / length,
      pin: building.p, lookAt: building.p, directory: true,
    };
  });

  const streetGrid = new Grid(64);
  const streets = data.streets.map(street => {
    let longest = null;
    for (const flat of street.lines) {
      const points = toPts(flat);
      for (let i = 1; i < points.length; i++) {
        const [x, z] = points[i - 1], [ex, ez] = points[i];
        const length = Math.hypot(ex - x, ez - z);
        if (length < 0.1) continue;
        const segment = { name: street.name, x, z, ex, ez, length };
        streetGrid.add(segment, Math.min(x, ex), Math.min(z, ez), Math.max(x, ex), Math.max(z, ez));
        if (!longest || length > longest.length) longest = segment;
      }
    }
    if (!longest) return null;
    return { name: street.name, x: (longest.x + longest.ex) / 2, z: (longest.z + longest.ez) / 2,
      yaw: Math.atan2(longest.x - longest.ex, longest.z - longest.ez) };
  }).filter(Boolean);

  function nearbyStreets(x, z, radius = 38) {
    const names = new Map(), segments = new Set(), cell = streetGrid.cell;
    for (let i = Math.floor((x - radius) / cell); i <= Math.floor((x + radius) / cell); i++) {
      for (let j = Math.floor((z - radius) / cell); j <= Math.floor((z + radius) / cell); j++) {
        for (const segment of streetGrid.at(i * cell, j * cell)) segments.add(segment);
      }
    }
    for (const segment of segments) {
      const [px, pz, squared] = closest(x, z, segment.x, segment.z, segment.ex, segment.ez);
      if (squared > radius ** 2 || squared >= (names.get(segment.name)?.squared ?? Infinity)) continue;
      names.set(segment.name, { name: segment.name, x: px, z: pz, squared });
    }
    return [...names.values()].sort((a, b) => a.squared - b.squared);
  }
  return { buildings, streets, nearbyStreets };
}
