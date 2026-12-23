// Local midnight boundaries honor days shortened or extended by a clock change.
function midnight(day, offset = 0) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset).getTime();
}

function occupiedMinutes(events, day) {
  const start = midnight(day);
  const end = midnight(day, 1);
  const ranges = events
    .filter(e => e.startDateTime && e.endDateTime && e.transparency !== 'transparent')
    .map(e => [Math.max(start, Date.parse(e.startDateTime)), Math.min(end, Date.parse(e.endDateTime))])
    .filter(([a, b]) => a < b)
    .sort(([a], [b]) => a - b);
  let through = start;
  let total = 0;
  for (const [a, b] of ranges) {
    total += Math.max(0, b - Math.max(through, a));
    through = Math.max(through, b);
  }
  return Math.round(total / 60000);
}

function minutesLabel(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? (h ? h + ' h ' : '') + m + ' min' : h + ' h';
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function renderInsights(list, days, events, colors) {
  const minutes = days.map(day => occupiedMinutes(events, day));
  const total = minutes.reduce((sum, value) => sum + value, 0);
  const dayNames = days.map(day => day.toLocaleDateString('es-MX', { weekday: 'long' }));
  const summary = element('section', 'week-report');
  const stats = element('div', 'report-totals');
  for (const [title, value] of [['Eventos', events.length], ['Tiempo ocupado', minutesLabel(total)]]) {
    const stat = element('div', 'report-stat');
    stat.append(element('span', '', title), element('b', '', value));
    stats.append(stat);
  }
  summary.append(stats);
  const peak = Math.max(...minutes);
  if (peak) {
    const chart = element('div', 'report-days');
    minutes.forEach((value, index) => {
      const bar = element('div', 'report-day');
      const duration = minutesLabel(value);
      bar.title = dayNames[index] + ' · ' + duration;
      bar.setAttribute('aria-label', bar.title);
      const column = element('div', 'day-column');
      column.style.height = (value * 48 / peak) + 'px';
      const hours = Number((value / 60).toFixed(1)).toLocaleString('es-MX');
      bar.append(element('small', '', hours === '0' && value ? '<0.1' : hours), column,
        element('span', '', ['D','L','M','X','J','V','S'][days[index].getDay()]));
      chart.append(bar);
    });
    summary.append(element('h3', '', 'Horas por día'), chart);
  }
  const names = new Map([...document.querySelectorAll('#categoryOptions input')].map(
    input => [input.value, input.closest('label')?.textContent.trim()]));
  const groups = new Map();
  for (const event of events) {
    const name = names.get(event.category) || event.category || 'Sin categoría';
    const group = groups.get(name) || { count: 0, color: colors[event.colorId] || '#858587' };
    group.count++;
    groups.set(name, group);
  }
  if (events.length) {
    summary.append(element('h3', '', 'Eventos por categoría'));
    for (const [name, {count, color}] of [...groups].sort((a, b) => b[1].count - a[1].count)) {
      const row = element('div', 'report-row');
      const track = element('div', 'report-track');
      const bar = element('div', 'report-fill');
      bar.style.backgroundColor = color;
      bar.style.width = (100 * count / events.length) + '%';
      track.append(bar);
      row.append(element('span', '', name), element('b', '', count), track);
      summary.append(row);
    }
    const busiest = dayNames[minutes.indexOf(peak)];
    const tip = peak
      ? 'El ' + busiest + ' tienes ' + minutesLabel(peak) + ' de actividad. Reserva una pausa entre compromisos.'
      : 'Tus eventos no tienen una duración horaria registrada. Asigna un horario para reservar tiempo.';
    summary.append(element('p', 'report-tip', tip),
      element('small', 'report-hint', 'Las horas excluyen los eventos de día completo y cuentan una sola vez los horarios superpuestos.'));
  } else summary.append(element('p', 'week-message', 'No hay eventos registrados esta semana.'));
  list.append(summary);
}
