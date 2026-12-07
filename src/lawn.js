import * as THREE from 'three';
import { inside, rng, toPts } from './geom.js';
import { solidMaterial } from './look.js';

// Sparse clusters leave the mown lawn readable at a distance.
export function buildLawn(data, heightAt, ground, buildings) {
  const group = new THREE.Group(), random = rng(712);
  const material = solidMaterial();
  material.side = THREE.DoubleSide;
  const lawn = data.areas.find(a => a.name === 'South Lawn');
  if (!lawn) return group;
  const rings = lawn.rings.map(toPts);
  const [xs, zs] = [rings[0].map(p => p[0]), rings[0].map(p => p[1])];
  const colors = ['#60833e', '#7d9c4e', '#9ab468', '#546f3a'].map(c => new THREE.Color(c));
  for (let x0 = Math.floor(Math.min(...xs) / 16) * 16; x0 < Math.max(...xs); x0 += 16) {
    for (let z0 = Math.floor(Math.min(...zs) / 16) * 16; z0 < Math.max(...zs); z0 += 16) {
      const positions = [], vertexColors = [];
      for (let i = 0; i < 220; i++) {
        const x = x0 + random() * 16, z = z0 + random() * 16;
        const patch = Math.sin(x * .65) * Math.sin(z * .43) + Math.sin((x + z) * .28) * .6;
        if (patch < -.35 || !inside(rings, x, z) || ground.blocked(x, z) ||
            buildings.grid.at(x, z).some(b => inside(b.rings, x, z))) continue;
        const y = heightAt(x, z) + .01;
        const color = colors[Math.floor(random() * colors.length)];
        for (let j = 0; j < 4; j++) {
          const a = random() * Math.PI * 2, d = .016 + random() * .016;
          const px = x + (random() - .5) * .19, pz = z + (random() - .5) * .19;
          const dx = Math.cos(a) * d, dz = Math.sin(a) * d;
          positions.push(px - dx, y, pz - dz, px + dx, y, pz + dz, px + dz * 1.8, y + .06 + random() * .15, pz - dx * 1.8);
          vertexColors.push(color.r * .47, color.g * .47, color.b * .47,
            color.r * .62, color.g * .62, color.b * .62, color.r, color.g, color.b);
        }
      }
      if (!positions.length) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(vertexColors, 3));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, material);
      geometry.computeBoundingSphere();
      group.add(mesh);
    }
  }
  return group;
}
