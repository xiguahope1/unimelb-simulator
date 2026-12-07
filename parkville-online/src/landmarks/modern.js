// Stylised facade details. The map extrusion supplies the massing and collision.
function facades({ THREE, building, paint, mergeGeometries, material }, decorate) {
  const pieces = [];
  const ring = building.rings[0];
  const edges = ring.map(([x, z], i) => {
    const [nextX, nextZ] = ring[(i + 1) % ring.length];
    const length = Math.hypot(nextX - x, nextZ - z);
    return { x, z, length, tx: (nextX - x) / length, tz: (nextZ - z) / length };
  }).filter(edge => edge.length > 2);
  decorate(edges, (edge, u, y, outward, width, height, depth, color) => {
    const { x, z, tx, tz } = edge;
    const geometry = new THREE.BoxGeometry(width, height, depth);
    geometry.rotateY(-Math.atan2(tz, tx));
    geometry.translate(x + u * tx + outward * tz, building.base + y, z + u * tz - outward * tx);
    pieces.push(paint(geometry, color));
  }, building.h);
  return pieces.length ? new THREE.Mesh(mergeGeometries(pieces), material) : new THREE.Group();
}

export function artsWest(context) {
  return facades(context, (edges, box, height) => {
    for (const edge of edges) {
      const { length } = edge;
      const floorsStart = Math.min(4.5, height / 3);
      box(edge, length / 2, (height + floorsStart) / 2, 0.04, length, height - floorsStart, 0.07, '#3f5055');
      const segments = Math.ceil(length / 6);
      const span = length / segments;
      for (let row = 0, y = floorsStart + 0.22; y < height; row++, y += 0.75) {
        for (let i = 0; i < segments; i++) {
          const u = (i + 0.5) * span;
          // Changes in projection let the low sun pick out the waves in the fins.
          const depth = 0.40 + 0.33 * (1 + Math.sin(u * 0.33 + row * 0.31));
          box(edge, u, y, depth / 2 + 0.06, span, 0.075, depth, row % 3 === 0 ? '#90928b' : '#747e7d');
        }
      }
      const bays = Math.round(length / 4.5);
      if (!bays) continue;
      const bay = length / bays;
      box(edge, length / 2, floorsStart / 2, 0.05, length, floorsStart, 0.08, '#364a50');
      for (let i = 0; i < bays; i++) {
        box(edge, (i + 0.08) * bay, floorsStart / 2, 0.15, 0.34, floorsStart, 0.24, '#c39765');
        for (let k = 0; k < 8; k++) {
          const phase = (k + 0.5) / 8;
          const y = floorsStart * (0.69 + 0.28 * Math.sin(phase * Math.PI));
          box(edge, (i + 0.08 + phase) * bay, y, 0.15, bay / 8 + 0.05, floorsStart - y, 0.23, '#c39765');
        }
      }
    }
  });
}

export function melbourneSchoolOfDesign(context) {
  return facades(context, (edges, box, height) => {
    const west = edges.filter(edge => edge.tz < -0.75).sort((a, b) => b.length - a.length)[0];
    const split = Math.min(4.5, height * 0.35);
    for (const edge of edges) {
      const { length } = edge;
      const screenColor = edge.tx < -0.8 ? '#8b8980' : '#c0c3b8';
      box(edge, length / 2, height / 2, 0.055, length, height, 0.09, '#43545a');
      const bays = Math.max(1, Math.round(length / 1.25));
      for (let i = 0; i < bays; i++) {
        const u = (i + 0.5) * length / bays;
        const panelDepth = 0.28 + (i % 3) * 0.13;
        box(edge, u, (height + split) / 2, 0.12 + panelDepth / 2, 0.17, height - split, panelDepth, screenColor);
        box(edge, u, split / 2, 0.11, 0.07, split, 0.08, '#a3aaa3');
      }
      for (let y = split; y <= height; y += 3.6) {
        box(edge, length / 2, y, 0.23, length, 0.22, 0.28, screenColor);
      }
    }
    if (!west) return;
    // The western bank facade reads as a sandstone insert against the darker glazing.
    const width = Math.min(19, west.length * 0.75), center = west.length / 2;
    const hallHeight = Math.min(11, height * 0.65), bay = width / 5;
    box(west, center, hallHeight / 2, 0.69, width, hallHeight, 0.23, '#b8a581');
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 5; i++) {
        const u = center - width / 2 + (i + 0.5) * bay;
        const level = hallHeight * (row === 0 ? 0.06 : 0.52);
        const rise = hallHeight * 0.26;
        box(west, u, level + rise / 2, 0.82, bay * 0.48, rise, 0.05, '#424643');
        for (let k = 0; k < 7; k++) {
          const fraction = (k + 0.5) / 7;
          const crown = Math.sin(fraction * Math.PI) * hallHeight * 0.075;
          box(west, u + (fraction - 0.5) * bay * 0.48, level + rise + crown / 2, 0.82,
            bay * 0.48 / 7 + 0.02, crown, 0.05, '#424643');
        }
        box(west, u - bay * 0.43, level + rise * 0.56, 0.88, bay * 0.12, rise * 1.4, 0.24, '#dac5a0');
      }
    }
    for (const fraction of [0.07, 0.48, 0.93, 0.99]) {
      box(west, center, hallHeight * fraction, 0.91, width + 0.3, 0.18, 0.35, '#dac5a0');
    }
  });
}
