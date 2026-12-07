const STORAGE = 'parkville-character-v1';
const OPTIONS = [
  ['avatar', 'Avatar', [['Male', 'male'], ['Female', 'female']]],
  ['skin', 'Skin tone', [['Warm tan', '#d6a27c'], ['Fair', '#efd0ba'], ['Golden', '#c28e62'], ['Brown', '#9f6447'], ['Deep brown', '#694333']]],
  ['hairstyle', 'Hairstyle', [['Avatar default', 'preset'], ['Side-swept short', 'short'],
    ['Ponytail', 'ponytail'], ['Bun', 'bun'], ['Short curls', 'curls'], ['Bob', 'bob']]],
  ['hair', 'Hair colour', [['Dark brown', '#2a1f1a'], ['Black', '#1d1c22'], ['Chestnut', '#65402d'], ['Copper', '#995135'], ['Blond', '#cfa35b']]],
  ['eyes', 'Eye colour', [['Brown', '#3d3029'], ['Hazel', '#6c633c'], ['Green', '#497050'], ['Blue', '#4d7590'], ['Grey', '#64727a']]],
  ['hoodie', 'Hoodie', [['Navy', '#22395a'], ['Forest', '#385d49'], ['Burgundy', '#77384a'], ['Cream', '#cbc0a3'], ['Charcoal', '#3f4249']]],
  ['jeans', 'Jeans', [['Slate', '#3d5068'], ['Indigo', '#324d72'], ['Washed blue', '#708ca3'], ['Black', '#32343a']]],
  ['bag', 'Backpack', [['Charcoal', '#3c4248'], ['Olive', '#606748'], ['Rust', '#8e533d'], ['Plum', '#71516a']]],
];

export function setupCharacterOptions(player, canvas, { panel, toggle, fields, close, reset }) {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(STORAGE)); } catch {}
  const choices = {};
  const selects = new Map();
  for (const [key, label, options] of OPTIONS) {
    const control = document.createElement('label');
    control.textContent = label;
    const select = document.createElement('select');
    for (const [name, colour] of options) select.add(new Option(name, colour));
    if (options.some(([, colour]) => colour === saved?.[key])) select.value = saved[key];
    choices[key] = select.value;
    selects.set(key, select);
    select.addEventListener('change', () => {
      choices[key] = select.value;
      apply();
    });
    control.append(select);
    fields.append(control);
  }

  function apply() {
    player.setAppearance(choices);
    try { localStorage.setItem(STORAGE, JSON.stringify(choices)); } catch {}
  }
  function show(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) {
      document.exitPointerLock?.();
      player.setPortrait(true);
      selects.values().next().value.focus();
    } else {
      player.setPortrait(false);
      canvas.focus();
    }
  }

  toggle.addEventListener('click', () => show(panel.hidden));
  close.addEventListener('click', () => show(false));
  reset.addEventListener('click', () => {
    for (const [key, select] of selects) {
      select.selectedIndex = 0;
      choices[key] = select.value;
    }
    apply();
  });
  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') show(false);
  });
  apply();
}
