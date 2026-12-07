// player.js: a simple character and a third-person camera.
//
// - WASD / arrows to walk (relative to where the camera looks), Shift to sprint, Space to jump. Click the canvas for
//   pointer lock, then the mouse turns the camera.
// - Collision is 2D against building footprints (cheap, exact enough), plus terrain height from heightAt(), so the
//   player walks on the same surface the GPU draws.
// - The step phase advances by distance walked, not by time, so the feet never slide whatever the speed.
// - The camera sits over the shoulder at ~4.5 m and pulls in when a building or the ground is in the way (a short
//   march along the view ray against the same footprints), snapping in fast and easing back out.
// Replace the capsule with your own character; keep the distance-driven phase.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { palette, solidMaterial, paint } from './look.js';
import { inside, closest } from './geom.js';

const R = 0.35, WALK = 4.2, SPRINT = 9, STRIDE = 1.5, DIST = 4.5, EYE = 1.55;

export function createPlayer({ camera, dom, heightAt, buildings, streets, bounds }) {
  const pos = new THREE.Vector3(0, heightAt(0, 0), 0);
  const st = { yaw: 0, camYaw: 0, camPitch: -0.18, vy: 0, ground: true, phase: 0, camDist: DIST, sprint: false };
  const keys = new Set();
  const touch = { x: 0, y: 0, sprint: false };

  // character: body + head + a pack on the back (shows facing) merged into one mesh; two feet animate with the phase
  const mat = solidMaterial();
  // a student about 1.72 m tall: navy hoodie, jeans, white sneakers, small daypack. -z is forward.
  const skin = '#d6a27c', hoodie = '#22395a', cuff = '#1b2e49', hair = '#2a1f1a';
  const body = new THREE.Mesh(mergeGeometries([
    paint(new THREE.CylinderGeometry(0.19, 0.155, 0.56, 12).scale(1, 1, 0.62).translate(0, 1.115, 0), hoodie), // torso
    paint(new THREE.CapsuleGeometry(0.085, 0.22, 4, 10).rotateZ(Math.PI / 2).scale(1, 1, 0.9).translate(0, 1.36, 0), hoodie), // shoulders
    paint(new THREE.CylinderGeometry(0.165, 0.16, 0.08, 12).scale(1, 1, 0.65).translate(0, 0.86, 0), cuff), // waistband
    paint(new THREE.CylinderGeometry(0.048, 0.055, 0.1, 8).translate(0, 1.45, 0), skin), // neck
    paint(new THREE.SphereGeometry(0.112, 16, 12).scale(0.92, 1.12, 1).translate(0, 1.585, 0), skin), // head
    paint(new THREE.SphereGeometry(0.118, 16, 10, 0, Math.PI * 2, 0, 1.75).scale(0.95, 1.08, 1.04).translate(0, 1.6, 0.012), hair),
    paint(new THREE.BoxGeometry(0.2, 0.045, 0.06).translate(0, 1.685, -0.085), hair), // fringe
    paint(new THREE.SphereGeometry(0.014, 6, 4).translate(-0.04, 1.6, -0.1), '#1c1714'), paint(new THREE.SphereGeometry(0.014, 6, 4).translate(0.04, 1.6, -0.1), '#1c1714'), // eyes
    paint(new THREE.BoxGeometry(0.05, 0.008, 0.01).translate(-0.042, 1.632, -0.103), hair), paint(new THREE.BoxGeometry(0.05, 0.008, 0.01).translate(0.042, 1.632, -0.103), hair), // brows
    paint(new THREE.SphereGeometry(0.02, 6, 4).translate(-0.106, 1.58, 0), skin), paint(new THREE.SphereGeometry(0.02, 6, 4).translate(0.106, 1.58, 0), skin), // ears
    ...[-1, 1].flatMap(s => [
      paint(new THREE.CapsuleGeometry(0.052, 0.4, 4, 8).rotateZ(s * 0.09).translate(s * 0.235, 1.1, 0.01), hoodie), // arm
      paint(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 8).translate(s * 0.255, 0.86, 0.01), cuff),                 // cuff
      paint(new THREE.SphereGeometry(0.047, 8, 6).scale(0.85, 1.15, 0.9).translate(s * 0.26, 0.8, 0.01), skin),     // hand
      paint(new THREE.BoxGeometry(0.035, 0.36, 0.03).rotateX(-0.1).translate(s * 0.1, 1.24, -0.11), '#2e2e30'),    // pack strap
    ]),
    paint(new THREE.CapsuleGeometry(0.11, 0.2, 4, 10).scale(1.15, 1, 0.55).translate(0, 1.16, 0.15), '#3c4248'),  // daypack
    paint(new THREE.BoxGeometry(0.16, 0.12, 0.03).translate(0, 1.07, 0.215), '#30353a'),                            // pack pocket
  ]), mat);
  const foot = () => new THREE.Mesh(mergeGeometries([
    paint(new THREE.CapsuleGeometry(0.072, 0.66, 4, 10).translate(0, 0.47, 0), '#3d5068'),                        // jeans
    paint(new THREE.CapsuleGeometry(0.06, 0.16, 4, 8).rotateX(Math.PI / 2).scale(1.05, 0.85, 1).translate(0, 0.055, -0.045), '#f2efe8'), // sneaker
    paint(new THREE.BoxGeometry(0.13, 0.025, 0.27).translate(0, 0.012, -0.045), '#cfc9bd'),                       // sole
  ]), mat);
  const feet = [foot(), foot()];
  const rig = new THREE.Group();
  rig.add(body, ...feet);
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = shadowCanvas.height = 32;
  const shadowContext = shadowCanvas.getContext('2d');
  const fade = shadowContext.createRadialGradient(16, 16, 2, 16, 16, 15);
  fade.addColorStop(0, 'rgba(31, 40, 52, 0.55)');
  fade.addColorStop(1, 'rgba(31, 40, 52, 0)');
  shadowContext.fillStyle = fade;
  shadowContext.fillRect(0, 0, 32, 32);
  const shadowMap = new THREE.CanvasTexture(shadowCanvas);
  shadowMap.colorSpace = THREE.SRGBColorSpace;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false }));
  const bike = new THREE.Group();
  const wheels = [-0.67, 0.67].map(z => {
    const wheel = new THREE.Group();
    const tire = new THREE.TorusGeometry(0.33, 0.045, 6, 18).rotateY(Math.PI / 2);
    wheel.add(new THREE.Mesh(paint(tire, '#242828'), mat));
    wheel.add(new THREE.Mesh(paint(new THREE.BoxGeometry(0.025, 0.59, 0.025), '#b5b2a8'), mat));
    wheel.position.set(0, 0.38, z);
    bike.add(wheel);
    return wheel;
  });
  const frame = (ay, az, by, bz) => {
    const tube = new THREE.CylinderGeometry(0.028, 0.028, Math.hypot(by - ay, bz - az), 6);
    tube.rotateX(Math.atan2(bz - az, by - ay)).translate(0, (ay + by) / 2, (az + bz) / 2);
    return paint(tube, '#bf5941');
  };
  bike.add(new THREE.Mesh(mergeGeometries([
    frame(0.38, 0.67, 0.9, 0.23), frame(0.9, 0.23, 0.47, 0.06),
    frame(0.47, 0.06, 0.38, 0.67), frame(0.9, 0.23, 0.9, -0.43),
    frame(0.47, 0.06, 0.9, -0.43), frame(0.38, -0.67, 1.02, -0.43),
    paint(new THREE.BoxGeometry(0.48, 0.035, 0.045).translate(0, 1.02, -0.43), '#373835'),
  ]), mat));
  bike.visible = false;
  rig.add(bike);

  // ---- input
  const jump = () => { if (st.ground) { st.vy = 5; st.ground = false; } };
  const bikeButton = document.getElementById('bike');
  const toggleBike = () => {
    st.cycling = !st.cycling;
    bike.visible = st.cycling;
    bikeButton.setAttribute('aria-pressed', String(st.cycling));
    bikeButton.textContent = st.cycling ? 'Dismount' : 'Bike';
  };
  bikeButton.addEventListener('click', () => {
    toggleBike();
    dom.focus({ preventScroll: true });
  });
  addEventListener('keydown', e => {
    if (e.target.closest?.('button, select, input') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'Space') jump();
    if (e.code === 'KeyB') toggleBike();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); touch.x = 0; touch.y = 0; touch.sprint = false; });
  const aim = (dx, dy, speed) => {
    st.camYaw -= dx * speed;
    st.camPitch = Math.min(0.9, Math.max(-1.2, st.camPitch - dy * speed));
  };
  dom.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button === 0) {
      dom.focus();
      dom.requestPointerLock?.()?.catch(() => {});
    }
  });
  addEventListener('mousemove', e => {
    if (document.pointerLockElement !== dom) return;
    aim(e.movementX, e.movementY, 0.0025);
  });
  let lookPointer = null, lookX, lookY;
  dom.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || lookPointer !== null) return;
    lookPointer = e.pointerId;
    lookX = e.clientX; lookY = e.clientY;
    dom.setPointerCapture(e.pointerId);
  });
  dom.addEventListener('pointermove', e => {
    if (e.pointerId !== lookPointer) return;
    aim(e.clientX - lookX, e.clientY - lookY, 0.007);
    lookX = e.clientX; lookY = e.clientY;
  });
  dom.addEventListener('lostpointercapture', e => {
    if (e.pointerId === lookPointer) lookPointer = null;
  });
  const joystick = document.getElementById('joystick');
  const stick = joystick.firstElementChild;
  let stickPointer = null;
  const moveStick = e => {
    if (e.pointerId !== stickPointer) return;
    const rect = joystick.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2, y = e.clientY - rect.top - rect.height / 2;
    const radius = rect.width * 0.34;
    const scale = Math.max(radius, Math.hypot(x, y));
    touch.x = x / scale; touch.y = -y / scale;
    stick.style.translate = `${touch.x * radius}px ${-touch.y * radius}px`;
  };
  joystick.addEventListener('pointerdown', e => {
    if (stickPointer !== null) return;
    stickPointer = e.pointerId;
    joystick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  joystick.addEventListener('pointermove', moveStick);
  joystick.addEventListener('lostpointercapture', () => {
    stickPointer = null;
    touch.x = touch.y = 0;
    stick.style.translate = '';
  });
  document.getElementById('jump').addEventListener('pointerdown', jump);
  const run = document.getElementById('run');
  run.addEventListener('pointerdown', e => {
    run.setPointerCapture(e.pointerId);
    touch.sprint = true;
  });
  run.addEventListener('lostpointercapture', () => { touch.sprint = false; });

  // ---- collision: push the circle out of nearby footprint edges (only below the roof)
  const near = (x, z) => {
    const solids = new Set();
    for (const [dx, dz] of [[R, R], [-R, R], [R, -R], [-R, -R]]) {
      for (const grid of [buildings.grid, streets.grid]) {
        for (const item of grid.at(x + dx, z + dz)) solids.add(item);
      }
    }
    return solids;
  };
  function collide() {
    for (const b of near(pos.x, pos.z)) {
      if (pos.y > b.top - 0.2 || pos.y + 1.8 < b.base - 2) continue;
      let best = null;
      for (const r of b.rings) for (let i = 0; i < r.length; i++) {
        const c = closest(pos.x, pos.z, ...r[i], ...r[(i + 1) % r.length]);
        if (!best || c[2] < best[2]) best = c;
      }
      if (!best) continue;
      const d = Math.sqrt(best[2]), into = inside(b.rings, pos.x, pos.z);
      if (!into && d >= R) continue;
      const nx = (pos.x - best[0]) / (d || 1), nz = (pos.z - best[1]) / (d || 1), s = into ? -1 : 1; // inside: out past the nearest edge
      pos.x = best[0] + nx * s * R; pos.z = best[1] + nz * s * R;
    }
  }
  const solid = (x, y, z) => y < heightAt(x, z) + 0.25 || [...buildings.grid.at(x, z)].some(b => y < b.top + 0.7 && y > b.base - 3 && inside(b.rings, x, z));

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
  function update(dt) {
    dt = Math.min(dt, 0.05);
    fwd.set(-Math.sin(st.camYaw), 0, -Math.cos(st.camYaw)); right.set(-fwd.z, 0, fwd.x);
    move.set(0, 0, 0);
    if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(fwd);
    if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(fwd);
    if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right);
    if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right);
    move.addScaledVector(fwd, touch.y).addScaledVector(right, touch.x);
    st.sprint = touch.sprint || keys.has('ShiftLeft') || keys.has('ShiftRight');
    const x0 = pos.x, z0 = pos.z;
    if (move.lengthSq() > 0) {
      const speed = st.cycling ? (st.sprint ? 17 : 11) : (st.sprint ? SPRINT : WALK);
      move.clampLength(0, 1).multiplyScalar(speed * dt);
      pos.add(move);
      const want = Math.atan2(-move.x, -move.z); // turn toward where it walks
      st.yaw += Math.atan2(Math.sin(want - st.yaw), Math.cos(want - st.yaw)) * Math.min(1, dt * 12);
    }
    collide();
    pos.x = THREE.MathUtils.clamp(pos.x, bounds[0], bounds[2]);
    pos.z = THREE.MathUtils.clamp(pos.z, bounds[1], bounds[3]);
    const g = heightAt(pos.x, pos.z);
    st.vy -= 14 * dt; pos.y += st.vy * dt;
    if (pos.y <= g) { pos.y = g; st.vy = 0; st.ground = true; }
    else if (st.ground && pos.y - g < 0.4 && st.vy <= 0) pos.y = g; // stick to downhill slopes
    shadow.position.set(pos.x + 0.13, g + 0.09, pos.z + 0.03);
    shadow.material.opacity = Math.max(0.25, 1 - (pos.y - g));

    // step phase by distance: one full cycle per two strides
    const moved = Math.hypot(pos.x - x0, pos.z - z0);
    st.phase = (st.phase + moved / (STRIDE * (st.sprint ? 1.6 : 1) * 2)) % 1;
    const phase = st.phase * Math.PI * 2;
    const stride = Math.min(1, moved / Math.max(dt, 0.001) / WALK);
    const swing = Math.sin(phase) * stride;
    rig.position.copy(pos);
    rig.rotation.y = st.yaw;
    body.position.y = st.cycling ? 0.35 : st.ground ? Math.abs(swing) * 0.035 : 0;
    body.rotation.z = st.cycling ? 0 : swing * 0.055;
    feet.forEach((f, i) => {
      const s = i ? swing : -swing;
      const lift = Math.max(0, Math.cos(phase + i * Math.PI)) * stride;
      f.position.set(i ? 0.13 : -0.13, st.cycling ? 0.43 + s * 0.1 : 0.06 + lift * 0.11, s * 0.15);
      f.rotation.x = s * 0.38;
      f.scale.y = st.cycling ? 0.84 : 1;
    });
    for (const wheel of wheels) wheel.rotation.x -= moved / 0.33;

    // camera: orbit the pivot, pull in when blocked
    const pivot = new THREE.Vector3(pos.x, pos.y + EYE, pos.z);
    const dir = new THREE.Vector3(Math.sin(st.camYaw) * Math.cos(st.camPitch), -Math.sin(st.camPitch), Math.cos(st.camYaw) * Math.cos(st.camPitch));
    const want = DIST * (st.cycling ? 1.25 : st.sprint ? 1.12 : 1);
    let free = want;
    for (let t = 0.3; t <= want; t += 0.25) { const p = pivot.clone().addScaledVector(dir, t); if (solid(p.x, p.y, p.z)) { free = Math.max(0.3, t - 0.3); break; } }
    st.camDist = free < st.camDist ? free : st.camDist + (free - st.camDist) * Math.min(1, dt * 3);
    camera.position.copy(pivot).addScaledVector(dir, st.camDist);
    const shoulder = Math.min(0.9, st.camDist * 0.2);
    const shoulderX = Math.cos(st.camYaw) * shoulder, shoulderZ = -Math.sin(st.camYaw) * shoulder;
    if (!solid(camera.position.x + shoulderX, camera.position.y, camera.position.z + shoulderZ)) {
      camera.position.x += shoulderX;
      camera.position.z += shoulderZ;
      pivot.x += shoulderX;
      pivot.z += shoulderZ;
    }
    rig.visible = st.camDist > 1.2; // pressed against a wall: don't fill the screen with the back of the character
    camera.lookAt(pivot);
    const fov = (camera.aspect < 1 ? 75 : 55) + (st.sprint && moved > 0 ? 4 : 0);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
  }

  return {
    rig, shadow, pos, state: st, update,
    go(x, z) { pos.set(x, heightAt(x, z), z); st.vy = 0; st.ground = true; },
    look(yaw, pitch = st.camPitch) { st.camYaw = yaw; st.camPitch = pitch; },
  };
}
