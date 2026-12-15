import { allocateUniqueKey, isValidKey, keyFromName } from './category-key.mjs';
import { GOOGLE_EVENT_COLORS } from './google-colors.mjs';

export const MAX_CATEGORIES = 12;
const COLOR_IDS = new Set(GOOGLE_EVENT_COLORS.map(color => color.id));

/** Preserve saved keys, reserve them before generating new ones, and validate the whole draft. */
export function buildCategoryPayload(draft) {
  if (!Array.isArray(draft) || draft.length < 1 || draft.length > MAX_CATEGORIES) {
    throw new Error(`Debes tener entre 1 y ${MAX_CATEGORIES} categorías`);
  }
  const keys = new Set();
  for (const item of draft) {
    const key = String(item.key || '').trim();
    if (!key) continue;
    if (!isValidKey(key) || keys.has(key)) throw new Error('Una categoría guardada tiene una clave interna inválida');
    keys.add(key);
  }
  const names = new Set();
  return draft.map((item, position) => {
    const name = String(item.name || '').replace(/\s+/g, ' ').trim();
    const normalizedName = keyFromName(name);
    if (!name || name.length > 40 || !normalizedName) throw new Error('Cada categoría necesita un nombre válido de hasta 40 caracteres');
    if (names.has(normalizedName)) throw new Error('No puedes tener dos categorías con el mismo nombre');
    const googleColorId = Number(item.googleColorId);
    if (!COLOR_IDS.has(googleColorId)) throw new Error('Selecciona un color válido');
    const existingKey = String(item.key || '').trim();
    const key = existingKey || allocateUniqueKey(normalizedName, keys);
    if (!isValidKey(key)) throw new Error('No se pudo generar una clave única para una de las categorías');
    keys.add(key);
    names.add(normalizedName);
    return { name, key, googleColorId, position };
  });
}
