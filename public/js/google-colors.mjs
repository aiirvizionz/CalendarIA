export const GOOGLE_EVENT_COLORS = Object.freeze([
  { id: 1, label: 'Lavanda', hex: '#a4bdfc' },
  { id: 2, label: 'Menta', hex: '#7ae7bf' },
  { id: 3, label: 'Uva', hex: '#dbadff' },
  { id: 4, label: 'Flamenco', hex: '#ff887c' },
  { id: 5, label: 'Girasol', hex: '#fbd75b' },
  { id: 6, label: 'Mandarina', hex: '#ffb878' },
  { id: 7, label: 'Turquesa', hex: '#46d6db' },
  { id: 8, label: 'Grafito', hex: '#e1e1e1' },
  { id: 9, label: 'Azul cobalto', hex: '#5484ed' },
  { id: 10, label: 'Albahaca', hex: '#51b749' },
  { id: 11, label: 'Tomate', hex: '#dc2127' },
]);
export const GOOGLE_COLOR_HEX = Object.freeze(Object.fromEntries(GOOGLE_EVENT_COLORS.map(({id, hex}) => [id, hex])));

// The event list uses slightly darker accents for contrast on its light cards.
export const GOOGLE_EVENT_ACCENT_HEX = Object.freeze({
  ...GOOGLE_COLOR_HEX,
  2: '#4fae8a', 4: '#c96862', 6: '#d98b3c', 8: '#8f949b', 9: '#426fc8', 11: '#b81f25',
});
