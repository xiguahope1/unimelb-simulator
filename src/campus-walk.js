// Checkpoints follow public paths from Swanston Street to University Oval.
export function createCampusWalk(legs, { panel, target, distance, end }) {
  let active = -1;

  function stop() {
    active = -1;
    panel.hidden = true;
  }

  function showLeg() {
    target.textContent = legs[active].name;
    distance.textContent = `Stop ${active + 1} of ${legs.length}`;
  }

  function start() {
    if (!legs.length) return;
    active = 0;
    panel.hidden = false;
    showLeg();
  }

  function update(pos) {
    if (active < 0 || active === legs.length) return;
    const [x, z] = legs[active].points.at(-1);
    const metres = Math.hypot(pos.x - x, pos.z - z);
    if (metres <= 9) {
      active++;
      if (active === legs.length) {
        target.textContent = 'Campus walk complete';
        distance.textContent = '';
      } else showLeg();
      return;
    }
    const label = `Stop ${active + 1} of ${legs.length} · ${Math.ceil(metres / 5) * 5} m away`;
    if (distance.textContent !== label) distance.textContent = label;
  }

  end.addEventListener('click', stop);
  return {
    start, stop, update,
    get route() { return legs[active]?.points; },
    get startPoint() { return legs[0]?.points[0]; },
  };
}
