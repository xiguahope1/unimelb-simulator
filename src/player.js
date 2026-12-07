// player.js: a simple character and a third-person camera.
//
// - WASD / arrows to walk (relative to where the camera looks), Shift to sprint, Space to jump. Click the canvas for
//   pointer lock, then the mouse turns the camera.
// - Collision is 2D against building footprints (cheap, exact enough), plus terrain height from heightAt(), so the
//   player walks on the same surface the GPU draws.
// - Footfalls are driven by distance travelled and the knees bend to follow the ankles.
// - The camera sits over the shoulder at ~3.7 m and pulls in when a building or the ground is in the way (a short
//   march along the view ray against the same footprints), snapping in fast and easing back out.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { palette, solidMaterial, paint } from './look.js';
import { inside, closest } from './geom.js';

const R = 0.35, WALK = 2.25, SPRINT = 4.8, DIST = 3.7, EYE = 1.55;

const THIGH = 0.405, SHIN = 0.385, HIP_Y = 0.853, ANKLE_Y = 0.075;

export function createPlayer({ camera, dom, heightAt, buildings, streets, bounds }) {
  const pos = new THREE.Vector3(0, heightAt(0, 0), 0);
  const st = { yaw: 0, camYaw: 0, camPitch: -0.18, vy: 0, ground: true, phase: 0, camDist: DIST, sprint: false };
  const keys = new Set();
  const touch = { x: 0, y: 0, sprint: false };

  // The torso and backpack move together while each leg follows its own footfall.
  const mat = solidMaterial();
  // a student about 1.72 m tall: navy hoodie, jeans, white sneakers, small daypack. -z is forward.
  const skin = '#d6a27c', hoodie = '#22395a', cuff = '#1b2e49', hair = '#2a1f1a';
  const ellipsoid = (x, y, z, sx, sy, sz, color) => paint(
    new THREE.SphereGeometry(1, 12, 8).scale(sx, sy, sz).translate(x, y, z), color);
  const faceY = 1.59;
  const smilePath = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-.034, 1.537, -.093),
    new THREE.Vector3(0, 1.516, -.124),
    new THREE.Vector3(.034, 1.537, -.093),
  );
  const body = new THREE.Mesh(mergeGeometries([
    paint(new THREE.CapsuleGeometry(.161, .29, 5, 14).scale(1.08, .95, .71).translate(0, 1.115, 0), hoodie), // torso
    paint(new THREE.CapsuleGeometry(0.085, 0.22, 4, 10).rotateZ(Math.PI / 2).scale(1, 1, 0.9).translate(0, 1.36, 0), hoodie), // shoulders
    paint(new THREE.CylinderGeometry(0.165, 0.16, 0.08, 12).scale(1, 1, 0.65).translate(0, 0.86, 0), cuff), // waistband
    paint(new THREE.CylinderGeometry(0.048, 0.055, 0.1, 8).translate(0, 1.45, 0), skin), // neck
    ellipsoid(0, 1.378, .063, .145, .077, .100, cuff), // folded hood
    ellipsoid(0, 1.002, -.102, .108, .064, .021, cuff),
    ...[-1, 1].flatMap(side => [
      paint(new THREE.BoxGeometry(.035, .36, .03).rotateX(-.1).translate(side * .1, 1.24, -.11), '#2e2e30'),
      paint(new THREE.BoxGeometry(.009, .125, .010).rotateZ(side * .13)
        .translate(side * .041, 1.288, -.108), '#ddd3bb'),
    ]),
    paint(new THREE.CapsuleGeometry(0.11, 0.2, 4, 10).scale(1.15, 1, 0.55).translate(0, 1.16, 0.15), '#3c4248'),  // daypack
    paint(new THREE.BoxGeometry(0.16, 0.12, 0.03).translate(0, 1.07, 0.215), '#30353a'),                            // pack pocket
  ]), mat);
  const head = new THREE.Mesh(mergeGeometries([
    ellipsoid(0, faceY, 0, .101, .119, .109, skin),
    ellipsoid(0, 1.536, -.017, .077, .068, .086, skin), // cheeks and jaw
    paint(new THREE.SphereGeometry(.115, 20, 12, 0, Math.PI * 2, 0, 1.65)
      .scale(.96, 1.02, 1.03).translate(0, 1.615, .015), hair),
    ...[-1, 1].flatMap(side => [
      ellipsoid(side * .100, 1.579, .002, .021, .030, .015, skin),
      ellipsoid(side * .115, 1.580, -.005, .007, .015, .006, '#ab735a'),
      ellipsoid(side * .041, 1.599, -.101, .023, .014, .009, '#f3ece2'),
      ellipsoid(side * .039, 1.599, -.109, .010, .011, .005, '#3d3029'),
      ellipsoid(side * .038, 1.603, -.113, .003, .003, .002, '#f7f4ea'),
      paint(new THREE.BoxGeometry(.045, .008, .008).rotateZ(side * -.09)
        .translate(side * .043, 1.625, -.101), hair),
      ellipsoid(side * .054, 1.566, -.088, .025, .016, .008, '#cc957b'),
    ]),
    ellipsoid(0, 1.574, -.112, .019, .027, .018, skin),
    ellipsoid(0, 1.563, -.126, .019, .012, .013, '#d79c7a'),
    paint(new THREE.TubeGeometry(smilePath, 12, .0038, 6, false), '#694438'),
    // Three overlapping tapered locks make a simple side-swept fringe.
    ...[[-.050, 1.675, -.06, -.42], [-.003, 1.694, -.07, -.40], [.043, 1.695, -.06, -.34]]
      .map(([x, y, z, tilt]) => paint(new THREE.SphereGeometry(1, 10, 7)
        .scale(.049, .031, .057).rotateZ(tilt).translate(x, y, z), hair)),
  ]), mat);
  const headPivot = new THREE.Group();
  headPivot.position.y = 1.475;
  headPivot.scale.set(1.19, 1.15, 1.12);
  headPivot.add(head);
  body.add(headPivot);
  const ponytail = new THREE.Mesh(mergeGeometries([
    ellipsoid(0, 1.632, .097, .060, .052, .042, hair),
    ellipsoid(0, 1.610, .132, .032, .028, .024, '#8a655c'),
    paint(new THREE.CapsuleGeometry(.036, .102, 5, 12).rotateX(-.29)
      .translate(0, 1.537, .155), hair),
    ellipsoid(0, 1.465, .166, .028, .055, .027, hair),
  ]), mat);
  const bun = new THREE.Mesh(mergeGeometries([
    ellipsoid(0, 1.688, .109, .052, .048, .047, hair),
    ellipsoid(0, 1.715, .139, .042, .037, .032, hair),
  ]), mat);
  const curls = new THREE.Mesh(mergeGeometries(
    Array.from({ length: 12 }, (_, i) => {
      const a = i * Math.PI / 6;
      return ellipsoid(Math.cos(a) * .081, 1.687 + (i % 3) * .009, Math.sin(a) * .079,
        .043, .045, .043, hair);
    })), mat);
  const bob = new THREE.Mesh(mergeGeometries([
    ellipsoid(0, 1.584, .073, .107, .114, .058, hair),
    ...[-1, 1].map(side => ellipsoid(side * .091, 1.567, .010, .030, .088, .057, hair)),
  ]), mat);
  const hairstyles = { ponytail, bun, curls, bob };
  for (const mesh of Object.values(hairstyles)) {
    mesh.visible = false;
    headPivot.add(mesh);
  }

  const facePositions = head.geometry.attributes.position;
  const jaw = [];
  for (let i = 0; i < facePositions.count; i++) {
    const y = facePositions.getY(i), z = facePositions.getZ(i);
    if (y < 1.49 || y > 1.60 || z > -.013) continue;
    const narrowing = .13 * Math.sin(Math.PI * (y - 1.49) / .11);
    jaw.push({ i, x: facePositions.getX(i), narrowing });
  }

  for (const mesh of [head, ...Object.values(hairstyles)]) mesh.geometry.translate(0, -headPivot.position.y, 0);
  const arms = [-1, 1].map(side => {
    const arm = new THREE.Mesh(mergeGeometries([
      paint(new THREE.CapsuleGeometry(.051, .34, 4, 10).translate(0, -.202, 0), hoodie),
      paint(new THREE.CylinderGeometry(.045, .043, .045, 10).translate(0, -.398, 0), cuff),
      ellipsoid(0, -.451, -.006, .035, .049, .027, skin),
      ellipsoid(-side * .025, -.432, -.022, .015, .024, .015, skin),
    ]), mat);
    arm.position.set(side * .205, 1.339, 0);
    arm.rotation.z = side * .115;
    body.add(arm);
    return arm;
  });
  const rig = new THREE.Group();
  rig.add(body);
  const sides = 12;
  const cuffs = [0.084, 0.077, 0.065, 0.061, 0.059, 0.045];
  const indices = [];
  for (let ring = 0; ring < cuffs.length - 1; ring++) {
    for (let j = 0; j < sides; j++) {
      const a = ring * sides + j, b = ring * sides + (j + 1) % sides;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const angles = Array.from({ length: sides }, (_, j) => j / sides * Math.PI * 2);
  function makePants() {
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute('position', new THREE.BufferAttribute(
      new Float32Array(cuffs.length * sides * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const mesh = new THREE.Mesh(paint(geometry, '#3d5068'), mat);
    mesh.frustumCulled = false;
    return mesh;
  }
  const shoeGeometry = mergeGeometries([
    paint(new THREE.CapsuleGeometry(0.058, 0.124, 4, 8).rotateX(Math.PI / 2)
      .scale(0.91, 0.65, 1).translate(0, -0.033, -0.043), '#f2efe8'),
    paint(new THREE.CapsuleGeometry(0.055, 0.135, 3, 8).rotateX(Math.PI / 2)
      .scale(0.99, 0.19, 1).translate(0, -0.064, -0.043), '#cfc9bd'),
  ]);
  const legs = [-1, 1].map(side => {
    const pants = makePants();
    const shoe = new THREE.Mesh(shoeGeometry, mat);
    rig.add(pants, shoe);
    return { side, pants, shoe };
  });
  const dyes = {
    skin: [skin, '#ab735a', '#cc957b', '#d79c7a'], hair: [hair], eyes: ['#3d3029'],
    hoodie: [hoodie, cuff], jeans: ['#3d5068'], bag: ['#3c4248', '#30353a', '#2e2e30'],
  };
  const colourKey = c => [c.r, c.g, c.b].map(v => Math.round(v * 100000)).join(',');
  const channels = new Map();
  for (const [slot, colours] of Object.entries(dyes)) {
    const base = new THREE.Color(colours[0]);
    for (const hex of colours) {
      const colour = new THREE.Color(hex);
      channels.set(colourKey(colour), { slot, shade: [colour.r / base.r, colour.g / base.g, colour.b / base.b] });
    }
  }
  const dyeGroups = [];
  for (const mesh of [body, head, ...Object.values(hairstyles), ...arms, ...legs.map(leg => leg.pants)]) {
    const attr = mesh.geometry.attributes.color, groups = new Map();
    const colour = new THREE.Color();
    for (let i = 0; i < attr.count; i++) {
      const channel = channels.get(colourKey(colour.fromBufferAttribute(attr, i)));
      if (!channel) continue;
      if (!groups.has(channel)) groups.set(channel, []);
      groups.get(channel).push(i);
    }
    dyeGroups.push({ attr, groups });
  }

  let lastAvatar = 'male';
  function setAppearance(appearance) {
    const avatar = appearance.avatar === 'female' ? 'female' : 'male';
    if (avatar !== lastAvatar) {
      const female = avatar === 'female';
      for (const { i, x, narrowing } of jaw) facePositions.setX(i, female ? x * (1 - narrowing) : x);
      facePositions.needsUpdate = true;
      lastAvatar = avatar;
    }
    const hairstyle = !appearance.hairstyle || appearance.hairstyle === 'preset'
      ? (avatar === 'female' ? 'ponytail' : 'short') : appearance.hairstyle;
    for (const [name, mesh] of Object.entries(hairstyles)) mesh.visible = name === hairstyle;
    const colours = Object.fromEntries(Object.entries(dyes)
      .map(([slot, defaults]) => [slot, new THREE.Color(appearance[slot] ?? defaults[0])]));
    for (const { attr, groups } of dyeGroups) {
      for (const [{ slot, shade }, indices] of groups) {
        const { r, g, b } = colours[slot];
        for (const i of indices) attr.setXYZ(i, Math.min(1, r * shade[0]), Math.min(1, g * shade[1]), Math.min(1, b * shade[2]));
      }
      attr.needsUpdate = true;
    }
  }

  function poseLeg({ side, pants, shoe }, hipY, hipZ, ankleY, ankleZ, pitch) {
    const x = side * 0.082;
    const dy = ankleY - hipY, dz = ankleZ - hipZ;
    const distance = Math.hypot(dy, dz);
    const reach = THREE.MathUtils.clamp(distance, 0.025, THIGH + SHIN - 0.001);
    const uy = dy / (distance || 1), uz = dz / (distance || 1);
    const along = (THIGH ** 2 - SHIN ** 2 + reach ** 2) / (2 * reach);
    const bend = Math.sqrt(Math.max(0, THIGH ** 2 - along ** 2));
    const kneeY = hipY + uy * along - uz * bend;
    const kneeZ = hipZ + uz * along + uy * bend;
    const footY = hipY + uy * reach, footZ = hipZ + uz * reach;
    const thighAngle = Math.atan2(hipZ - kneeZ, hipY - kneeY);
    const shinAngle = Math.atan2(kneeZ - footZ, kneeY - footY);
    const centers = [
      [hipY + 0.035, hipZ, 0],
      [hipY, hipZ, thighAngle],
      [THREE.MathUtils.lerp(hipY, kneeY, 0.72), THREE.MathUtils.lerp(hipZ, kneeZ, 0.72), thighAngle],
      [kneeY, kneeZ, (thighAngle + shinAngle) / 2],
      [THREE.MathUtils.lerp(kneeY, footY, 0.44), THREE.MathUtils.lerp(kneeZ, footZ, 0.44), shinAngle],
      [footY, footZ, shinAngle],
    ];
    const vertices = pants.geometry.attributes.position;
    centers.forEach(([y, z, angle], ring) => {
      for (let j = 0; j < sides; j++) {
        const radial = cuffs[ring] * Math.sin(angles[j]);
        vertices.setXYZ(ring * sides + j, x + cuffs[ring] * Math.cos(angles[j]),
          y - Math.sin(angle) * radial, z + Math.cos(angle) * radial);
      }
    });
    vertices.needsUpdate = true;
    pants.geometry.computeVertexNormals();
    shoe.position.set(x, footY, footZ);
    shoe.rotation.x = pitch;
  }
  let gait = 0;
  let pedalAngle = 0;
  const crankArm = 0.14;
  const crankY = 0.47, crankZ = 0.06;
  const pedalX = 0.082;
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
  const pedals = legs.map(({ side }) => {
    const pedal = new THREE.Mesh(paint(new THREE.BoxGeometry(0.09, 0.022, 0.105), '#34393a'), mat);
    pedal.position.x = side * pedalX;
    bike.add(pedal);
    return pedal;
  });
  bike.visible = false;
  rig.add(bike);

  // ---- input
  const jump = () => { if (st.ground) { st.vy = 5; st.ground = false; } };
  const bikeButton = document.getElementById('bike');
  const toggleBike = () => {
    if (st.riding) return;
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
    if (e.code === 'KeyC' && !st.riding) st.portrait = !st.portrait;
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
      if (pos.y > b.top - 0.2 || pos.y + 1.8 < (b.offset > 0.25 ? b.base : b.base - 2)) continue;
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
  const solid = (x, y, z) => y < heightAt(x, z) + 0.25 || [...buildings.grid.at(x, z)].some(b => y < b.top + 0.7 && y > (b.offset > 0.25 ? b.base : b.base - 3) && inside(b.rings, x, z));

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
  function update(dt, ride) {
    st.riding = Boolean(ride);
    if (ride) {
      pos.copy(ride.position);
      rig.visible = false;
      shadow.visible = false;
      const pivot = new THREE.Vector3(pos.x, pos.y + 1.7, pos.z);
      const orbit = new THREE.Vector3(Math.sin(st.camYaw) * Math.cos(st.camPitch),
        -Math.sin(st.camPitch) + .22, Math.cos(st.camYaw) * Math.cos(st.camPitch));
      camera.position.copy(pivot).addScaledVector(orbit, 9);
      camera.lookAt(pivot);
      return;
    }
    shadow.visible = true;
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
      st.portrait = false;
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

    const moved = Math.hypot(pos.x - x0, pos.z - z0);
    const cycleLength = st.sprint ? 2.28 : 1.56;
    if (st.ground && !st.cycling) st.phase = (st.phase + moved / cycleLength) % 1;
    const walking = st.ground && !st.cycling && move.lengthSq() > 0;
    const pace = walking ? Math.min(1, moved / Math.max(dt * WALK, 0.001)) : 0;
    gait = THREE.MathUtils.lerp(gait, pace, Math.min(1, dt * 13));
    if (gait < 0.002) gait = 0;
    const bob = Math.sin(st.phase * Math.PI * 2) ** 2 * (st.sprint ? 0.024 : 0.018) * gait;
    let hipY = st.cycling ? 1.04 : HIP_Y + bob;
    const hipZ = st.cycling ? 0.21 : 0;
    rig.position.copy(pos);
    rig.rotation.y = st.yaw;
    const lean = st.cycling ? -0.23 : st.sprint ? -0.1 * gait : 0;
    const stance = st.sprint ? 0.4 : 0.54;
    const reach = cycleLength * stance * 0.5;
    const cos = Math.cos(st.yaw), sin = Math.sin(st.yaw);
    if (st.cycling) pedalAngle = (pedalAngle + moved * 1.25) % (Math.PI * 2);
    const targets = legs.map((leg, i) => {
      if (st.cycling) {
        const angle = pedalAngle + i * Math.PI;
        const pedalY = crankY + Math.cos(angle) * crankArm;
        const pedalZ = crankZ + Math.sin(angle) * crankArm;
        pedals[i].position.set(leg.side * pedalX, pedalY, pedalZ);
        return [pedalY + ANKLE_Y + 0.011, pedalZ + 0.045, 0];
      }
      if (!st.ground) {
        return [ANKLE_Y + (i ? 0.08 : 0.16), i ? 0.13 : -0.16, i ? 0.2 : 0.12];
      }
      const t = (st.phase + i * 0.5) % 1;
      const swing = t > stance;
      const progress = swing ? (t - stance) / (1 - stance) : t / stance;
      const lift = swing ? Math.sin(Math.PI * progress) ** 2 : 0;
      const z = gait * reach * (swing
        ? Math.cos(Math.PI * progress)
        : 2 * progress - 1);
      const x = leg.side * 0.082;
      const footGround = heightAt(pos.x + x * cos + z * sin, pos.z + z * cos - x * sin);
      const y = ANKLE_Y + THREE.MathUtils.clamp(footGround - pos.y, -0.08, 0.08)
        + lift * gait * (st.sprint ? 0.145 : 0.085);
      const pitch = swing ? Math.sin(2 * Math.PI * progress) * 0.17 * gait : 0;
      // Keep the torso within reach of both foot targets, including on slopes.
      const extension = THIGH + SHIN - 0.006;
      hipY = Math.min(hipY, y + Math.sqrt(extension ** 2 - z ** 2));
      return [y, z, pitch];
    });
    const armSwing = Math.cos(st.phase * Math.PI * 2) * gait * (st.sprint ? .53 : .28);
    arms.forEach((arm, i) => {
      arm.rotation.x = st.cycling ? .92 : (i === 0 ? armSwing : -armSwing) + (!st.ground ? .23 : 0);
    });
    headPivot.rotation.y = st.portrait ? 0 : Math.atan2(Math.sin(st.camYaw - st.yaw), Math.cos(st.camYaw - st.yaw)) * .14;
    headPivot.rotation.x = st.cycling ? .14 : -.045 * gait * Math.cos(st.phase * Math.PI * 2);
    body.rotation.x = lean;
    body.position.set(0, hipY - HIP_Y * Math.cos(lean), hipZ - HIP_Y * Math.sin(lean));
    legs.forEach((leg, i) => poseLeg(leg, hipY, hipZ, ...targets[i]));
    for (const wheel of wheels) wheel.rotation.x -= moved / 0.33;

    // camera: orbit the pivot, pull in when blocked
    if (st.portrait) {
      const eye = new THREE.Vector3(pos.x, pos.y + 1.42, pos.z);
      const direction = new THREE.Vector3(-Math.sin(st.yaw), 0, -Math.cos(st.yaw));
      let distance = 1.35;
      for (let t = .25; t <= distance; t += .1) {
        const p = eye.clone().addScaledVector(direction, t);
        if (solid(p.x, p.y, p.z)) { distance = t - .1; break; }
      }
      camera.position.copy(eye).addScaledVector(direction, distance);
      camera.lookAt(eye);
      rig.visible = true;
      return;
    }
    const pivot = new THREE.Vector3(pos.x, pos.y + EYE, pos.z);
    const dir = new THREE.Vector3(Math.sin(st.camYaw) * Math.cos(st.camPitch), -Math.sin(st.camPitch), Math.cos(st.camYaw) * Math.cos(st.camPitch));
    const want = DIST * (st.cycling ? 1.25 : st.sprint ? 1.12 : 1);
    let free = want;
    for (let t = 0.3; t <= want; t += 0.25) { const p = pivot.clone().addScaledVector(dir, t); if (solid(p.x, p.y, p.z)) { free = Math.max(0.3, t - 0.3); break; } }
    st.camDist = free < st.camDist ? free : st.camDist + (free - st.camDist) * Math.min(1, dt * 3);
    camera.position.copy(pivot).addScaledVector(dir, st.camDist);
    const shoulder = Math.min(0.63, st.camDist * 0.17);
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
    rig, shadow, pos, state: st, update, setAppearance,
    setPortrait(enabled) { st.portrait = enabled && !st.riding; },
    togglePortrait() { if (!st.riding) st.portrait = !st.portrait; },
    go(x, z) { st.portrait = false; pos.set(x, heightAt(x, z), z); st.vy = 0; st.ground = true; },
    look(yaw, pitch = st.camPitch) { st.camYaw = yaw; st.camPitch = pitch; },
  };
}
