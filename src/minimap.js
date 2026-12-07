// minimap.js: a round, heading-up map in the corner. The campus is drawn once (the painted ground canvas from
// ground.js, then building footprints) at 2 px per metre; each frame just rotates and clips that image around the
// player, with landmark dots and a north marker.
import { toPts } from './geom.js';

const SCALE = 2, VIEW = 130; // px per metre on the base map; metres from the centre to the rim

export function createMinimap(el, { data, field, groundCanvas, stops }) {
  const { x0, z0, W, D } = field;
  const base = document.createElement('canvas');
  base.width = Math.ceil(W * SCALE); base.height = Math.ceil(D * SCALE);
  const b = base.getContext('2d');
  b.drawImage(groundCanvas, 0, 0, base.width, base.height);
  b.fillStyle = 'rgba(16, 28, 24, 0.12)'; b.fillRect(0, 0, base.width, base.height);
  b.lineJoin = 'round';
  for (const bd of data.buildings) {
    b.beginPath();
    for (const r of bd.rings.map(toPts)) { r.forEach(([x, z], i) => b[i ? 'lineTo' : 'moveTo']((x - x0) * SCALE, (z - z0) * SCALE)); b.closePath(); }
    b.fillStyle = '#e9dcc4'; b.fill('evenodd');
    b.strokeStyle = 'rgba(70, 55, 40, 0.55)'; b.lineWidth = 1.5; b.stroke();
  }

  const canvas = el.querySelector('canvas'), ctx = canvas.getContext('2d');
  let size = 0;
  const resize = () => {
    const css = canvas.clientWidth || 150, dpr = Math.min(devicePixelRatio || 1, 2);
    if (Math.round(css * dpr) !== canvas.width) { canvas.width = canvas.height = Math.round(css * dpr); }
    size = canvas.width;
  };

  return {
    draw(pos, camYaw) {
      resize();
      const s = size, r = s / 2, k = r / VIEW; // canvas px per metre
      ctx.clearRect(0, 0, s, s);
      ctx.save();
      ctx.beginPath(); ctx.arc(r, r, r, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#9aa88a'; ctx.fillRect(0, 0, s, s);
      ctx.translate(r, r);
      ctx.rotate(camYaw); // heading up
      ctx.drawImage(base, (x0 - pos.x) * k, (z0 - pos.z) * k, W * k, D * k);
      for (const stop of stops) {
        ctx.beginPath(); ctx.arc((stop.x - pos.x) * k, (stop.z - pos.z) * k, Math.max(2.5, s * 0.022), 0, Math.PI * 2);
        ctx.fillStyle = '#0d2b45'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = s * 0.008; ctx.stroke();
      }
      ctx.restore();
      // player arrow, always pointing up
      ctx.save(); ctx.translate(r, r);
      ctx.beginPath(); ctx.moveTo(0, -s * 0.055); ctx.lineTo(s * 0.04, s * 0.04); ctx.lineTo(0, s * 0.018); ctx.lineTo(-s * 0.04, s * 0.04); ctx.closePath();
      ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = s * 0.03; ctx.fill();
      ctx.restore();
      // north marker on the rim
      const nx = r + Math.sin(camYaw) * (r - s * 0.075), ny = r - Math.cos(camYaw) * (r - s * 0.075);
      ctx.font = `600 ${Math.round(s * 0.075)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(10,20,30,.55)'; ctx.beginPath(); ctx.arc(nx, ny, s * 0.06, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText('N', nx, ny + 0.5);
    },
  };
}
