// minimap.js: a round, heading-up map in the corner. The campus is drawn once (the painted ground canvas from
// ground.js, then building footprints) at 2 px per metre; each frame just rotates and clips that image around the
// player, with landmark dots and a north marker.
import { toPts } from './geom.js';

const SCALE = 2, VIEW = 130; // px per metre on the base map; metres from the centre to the rim

export function createMinimap(el, { data, field, groundCanvas, stops, places }) {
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
    draw(pos, camYaw, route) {
      resize();
      const s = size, r = s / 2, k = r / VIEW; // canvas px per metre
      ctx.clearRect(0, 0, s, s);
      ctx.save();
      ctx.beginPath(); ctx.arc(r, r, r, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#9aa88a'; ctx.fillRect(0, 0, s, s);
      ctx.translate(r, r);
      ctx.rotate(camYaw); // heading up
      ctx.drawImage(base, (x0 - pos.x) * k, (z0 - pos.z) * k, W * k, D * k);
      if (route?.length) {
        ctx.beginPath();
        for (let i = 0; i < route.length; i++) {
          const [x, z] = route[i];
          ctx[i ? 'lineTo' : 'moveTo']((x - pos.x) * k, (z - pos.z) * k);
        }
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.strokeStyle = '#18332b'; ctx.lineWidth = s * 0.038; ctx.stroke();
        ctx.strokeStyle = '#ffe490'; ctx.lineWidth = s * 0.02; ctx.stroke();
      }
      for (const stop of stops) {
        ctx.beginPath(); ctx.arc((stop.x - pos.x) * k, (stop.z - pos.z) * k, Math.max(2.5, s * 0.022), 0, Math.PI * 2);
        ctx.fillStyle = '#0d2b45'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = s * 0.008; ctx.stroke();
      }
      ctx.restore();
      // Keep nearby labels upright and omit labels that collide with one another.
      ctx.save();
      ctx.beginPath(); ctx.arc(r, r, r, 0, Math.PI * 2); ctx.clip();
      const fontSize = Math.max(9, Math.round(s * 0.067));
      ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(2, s * 0.018);
      ctx.strokeStyle = 'rgba(14,23,26,.86)'; ctx.fillStyle = '#fff';
      const cos = Math.cos(camYaw), sin = Math.sin(camYaw);
      const labels = [];
      const streetLabels = places.nearbyStreets(pos.x, pos.z, 75).slice(0, 2)
        .map(street => ({ ...street, street: true }));
      const closest = [...stops, ...places.buildings, ...streetLabels].map(stop => {
        const [x, z] = stop.pin || [stop.x, stop.z];
        return { stop, x, z, distance: Math.hypot(x - pos.x, z - pos.z) };
      }).filter(({ stop, distance }) => distance < (stop.directory ? 76 : VIEW * 0.8))
        .sort((a, b) => a.distance - b.distance);
      for (const { stop, x: px, z: pz } of closest) {
        const dx = (px - pos.x) * k, dz = (pz - pos.z) * k;
        const x = r + dx * cos - dz * sin;
        const y = r + dx * sin + dz * cos + (stop.street ? fontSize * 1.6 : -fontSize);
        const text = stop.name.replace('Melbourne School of Design (MSD)', 'MSD');
        const width = ctx.measureText(text).width + 4;
        if (Math.hypot(Math.abs(x - r) + width / 2, Math.abs(y - r) + fontSize / 2) > r - 3) continue;
        if (Math.abs(x - r) < width / 2 + s * 0.045 && Math.abs(y - r) < fontSize) continue;
        if (labels.some(label => Math.abs(x - label.x) < (width + label.width) / 2 && Math.abs(y - label.y) < fontSize + 2)) continue;
        ctx.fillStyle = stop.street ? '#ffe8a8' : '#fff';
        ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
        labels.push({ x, y, width });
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
