import * as THREE from 'three';
import { U } from './look.js';

// Sun (or moon) shadows: render the static occluders' depth from the light, sampled by the shared campus materials.
// Re-rendered only when the light has moved a little or the player has walked away from the shadowed area, so a
// moving sun costs one depth pass every few seconds, not every frame.
export function createSunlight(renderer, scene, casters) {
  const size = Math.min(2048, renderer.capabilities.maxTextureSize);
  const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  depth.minFilter = depth.magFilter = THREE.NearestFilter;
  const target = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth });
  const light = new THREE.OrthographicCamera(-150, 150, 150, -150, 1, 540);
  light.layers.set(1);
  for (const group of casters) group.traverse(o => { if (o.isMesh) o.layers.enable(1); });
  const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  const centre = new THREE.Vector3(-38, 2, -18), lastDir = new THREE.Vector3(), lastCentre = new THREE.Vector3(1e9, 0, 0);
  const right = new THREE.Vector3(), up = new THREE.Vector3();
  const texel = (light.right - light.left) / size;
  let lastTime = -1e9;

  function capture(focus) {
    centre.set(Math.round(focus.x / 10) * 10, focus.y, Math.round(focus.z / 10) * 10);
    light.position.copy(centre).addScaledVector(U.uSunDir.value, 275);
    light.lookAt(centre);
    light.updateMatrixWorld();
    // Keep the depth texture aligned to the same world-space texels when it recentres.
    right.setFromMatrixColumn(light.matrixWorld, 0);
    up.setFromMatrixColumn(light.matrixWorld, 1);
    const x = light.position.dot(right), y = light.position.dot(up);
    light.position.addScaledVector(right, Math.round(x / texel) * texel - x);
    light.position.addScaledVector(up, Math.round(y / texel) * texel - y);
    light.updateMatrixWorld();
    const previousTarget = renderer.getRenderTarget(), previousMaterial = scene.overrideMaterial;
    try {
      scene.overrideMaterial = material;
      renderer.setRenderTarget(target);
      renderer.render(scene, light);
    } finally {
      scene.overrideMaterial = previousMaterial;
      renderer.setRenderTarget(previousTarget);
    }
    U.uSunDepth.value = target.depthTexture;
    U.uSunProjection.value.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse);
    U.uSunTexel.value = 1 / size;
    lastDir.copy(U.uSunDir.value); lastCentre.copy(centre);
  }

  return {
    capture,
    // call every frame; recaptures when the light turned > ~0.25° (at most 10x a second) or the focus moved > 45 m
    update(focus, t) {
      const turned = lastDir.angleTo(U.uSunDir.value) > 0.0045 && t - lastTime > 100;
      const moved = Math.hypot(focus.x - lastCentre.x, focus.z - lastCentre.z) > 45;
      if (turned || moved) { capture(focus); lastTime = t; }
    },
  };
}
