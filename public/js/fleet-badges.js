// Keep colors and abbreviations independent of polling order and active filters.
const colors = ['blue', 'purple', 'teal', 'amber'];

export function machineBadges(machines) {
  const badges = new Map();
  const used = new Set(machines.map(m => m.badge?.text).filter(Boolean));
  for (const { id, badge } of [...machines].sort((a, b) => a.id.localeCompare(b.id, 'en'))) {
    if (badge) {
      badges.set(id, badge);
      continue;
    }
    const hash = [...id].reduce((v, c) => (31 * v + c.charCodeAt(0)) >>> 0, 0);
    const short = id.replaceAll('-', '').toUpperCase();
    let text = short.length <= 5 ? short : short.slice(0, 3) + short.slice(-2);
    for (let n = 2; used.has(text); n++) text = short.slice(0, 3) + n;
    used.add(text);
    badges.set(id, { text, color: colors[hash % colors.length] });
  }
  return badges;
}

export function machineChip(id, badge) {
  const chip = document.createElement('em');
  chip.className = 'machine-chip';
  chip.dataset.color = badge.color;
  chip.textContent = badge.text;
  chip.title = id;
  chip.setAttribute('aria-label', id);
  return chip;
}

export function tagCharacters(office, rows, badges) {
  for (const row of rows) {
    const agent = office.agents.get(row.id);
    if (!agent) continue;
    agent.machine = row.machine;
    agent.machineBadge = badges.get(row.machine);
    const tag = agent.tagEl;
    tag.querySelector('.machine-chip')?.remove();
    tag.prepend(machineChip(row.machine, agent.machineBadge));
    tag.dataset.waiting = String(!!row.wait);
    tag.title = agent.name;
    tag.classList.toggle('compact', agent.floor.agents.size > 5);
  }
}

export function floorChips(button, agents) {
  const machines = new Map();
  for (const a of agents) if (a.machineBadge) machines.set(a.machine, a.machineBadge);
  if (!machines.size) return '';
  const ids = [...machines.keys()].sort();
  const names = ids.join(', ');
  button.title = names;
  const line = button.querySelector('.ag');
  const key = JSON.stringify([...machines]);
  if (line.dataset.chips !== key) {
    line.hidden = false;
    line.dataset.chips = key;
    line.replaceChildren(...ids.map(id => machineChip(id, machines.get(id))));
  }
  return ', ' + names;
}
