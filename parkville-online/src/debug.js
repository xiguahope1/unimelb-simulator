// debug.js: window.toolkit, the handles that let you (or a coding agent) check your own work from the console.
//
//   await toolkit.snap('north-lawn', 30)  renders 30 frames and saves a PNG: served by tools/serve.py it lands in
//                                         .snaps/north-lawn.png; anywhere else the browser downloads it.
//   toolkit.step(40)                      advances 40 frames of 1/30 s (a hidden tab throttles requestAnimationFrame)
//   toolkit.bench(60)                     GPU-synced ms per frame (median and p90), draw calls, triangles
//   toolkit.go(x, z)                      moves the player (local metres: +x east, +z south)
//   toolkit.look(yaw, pitch)              aims the camera (radians; yaw 0 looks north, pitch < 0 looks down a bit)
//   toolkit.freeCam = { pos: [x, y, z], at: [x, y, z] }   a free camera for overviews; set it back to null after
//   toolkit.info                          what was built: counts, triangles, draw calls, landmarks
// Keep these out of the shipped build if you like, but keep them while you build: you cannot judge what you
// cannot snapshot or measure.
export function installDebug({ renderer, frame, player, heightAt, info }) {
  const step = (n = 1) => { for (let i = 0; i < n; i++) frame(1 / 30); };
  window.toolkit = {
    info, renderer, player, heightAt, step, freeCam: null,
    go: (x, z) => { player.go(x, z); step(2); return [x, +heightAt(x, z).toFixed(2), z]; },
    look: (yaw, pitch) => { player.look(yaw, pitch); step(2); },
    async snap(name = 'snap', frames = 30) {
      step(frames);
      const blob = await new Promise(r => renderer.domElement.toBlob(r, 'image/png')); // copies the frame just drawn
      try {
        const res = await fetch(`/__snap/${encodeURIComponent(name)}.png`, { method: 'POST', body: blob });
        if (res.ok) return `.snaps/${name}.png`;
      } catch { /* not served by tools/serve.py: download instead */ }
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${name}.png` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return `downloaded ${name}.png`;
    },
    bench(n = 60) {
      const gl = renderer.getContext(), px = new Uint8Array(4), ms = [];
      for (let i = 0; i < n + 5; i++) {
        const t0 = performance.now();
        frame(1 / 30);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // blocks until the GPU has finished the frame
        if (i >= 5) ms.push(performance.now() - t0);
      }
      ms.sort((a, b) => a - b);
      const { calls, triangles } = renderer.info.render;
      return { ms: +ms[n >> 1].toFixed(2), p90: +ms[Math.floor(n * 0.9)].toFixed(2), calls, triangles,
        px: [renderer.domElement.width, renderer.domElement.height], glError: gl.getError() };
    },
  };
}
