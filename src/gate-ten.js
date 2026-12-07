import * as THREE from 'three';
import { paint, solidMaterial } from './look.js';


export const GATE_TEN = { name: 'Main entrance · Gate 10', x: -38, z: 174, yaw: -0.16 };

export function buildGateTen(heightAt) {
  const group = new THREE.Group();
  group.name = 'Gate 10 wayfinding';
  group.position.set(-41, heightAt(-41, 165), 165);
  group.rotation.y = .13;
  const metal = new THREE.MeshStandardMaterial({ color: '#3c4649', roughness: .85 });
  for (const x of [-.83, .83]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(.075, 2.18, .075), metal);
    post.position.set(x, 1.09, 0);
    group.add(post);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 208;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#163251'; ctx.fillRect(0, 0, 512, 208);
  ctx.fillStyle = '#d6ba73'; ctx.fillRect(25, 22, 46, 4);
  ctx.fillStyle = '#fff5db'; ctx.font = '600 70px system-ui';
  ctx.fillText('Gate 10', 26, 110);
  ctx.font = '36px system-ui'; ctx.fillText('South Lawn ↑', 28, 168);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.05, .83),
    new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
  sign.position.set(0, 1.75, .044);
  group.add(sign);
  return group;
}

// The elevation grid averages out this short staircase.
const bottom = new THREE.Vector2(-26.2, 92.4);
const top = new THREE.Vector2(-24.9, 82.6);
const direction = top.clone().sub(bottom).normalize();
const run = bottom.distanceTo(top);
const steps = 21;
const width = 3.6;
const rise = 2.0;
const clamp = value => Math.max(0, Math.min(1, value));
const along = (x, z) => (x - bottom.x) * direction.x + (z - bottom.y) * direction.y;
const across = (x, z) => (x - bottom.x) * -direction.y + (z - bottom.y) * direction.x;

export function gradeGateTen(x, z, height) {
  const distance = along(x, z);
  const edge = clamp((12 - Math.abs(across(x, z))) / 4);
  const approach = clamp((distance + 48) / 33);
  const lawn = clamp((run + 5 - distance) / 12);
  return height - (rise + .3) * approach * lawn * edge;
}

export function buildSouthLawnSteps(originalHeight, groundHeight) {
  const topY = originalHeight(top.x, top.y);
  const baseY = groundHeight(bottom.x, bottom.y);
  const stepLength = run / steps;
  const treadY = index => baseY + (topY - baseY) * (index + 1) / steps;
  const group = new THREE.Group();
  group.name = 'South Lawn staircase';
  for (let index = 0; index < steps; index++) {
    const midpoint = bottom.clone().addScaledVector(direction, (index + .5) * stepLength);
    const y = treadY(index);
    const depth = y - baseY + .65;
    const geometry = paint(new THREE.BoxGeometry(width, depth, stepLength), '#b5a78d');
    const step = new THREE.Mesh(geometry, solidMaterial());
    step.position.set(midpoint.x, y - depth / 2, midpoint.y);
    step.rotation.y = Math.atan2(direction.x, direction.y);
    group.add(step);
  }
  const heightAt = (x, z) => {
    const distance = along(x, z);
    if (distance < 0 || distance > run || Math.abs(across(x, z)) > width / 2) return groundHeight(x, z);
    return Math.max(groundHeight(x, z), treadY(Math.min(steps - 1, Math.floor(distance / stepLength))));
  };
  return { group, heightAt };
}
