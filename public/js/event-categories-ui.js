import { isValidKey, keyFromName } from './category-key.mjs';
import { buildCategoryPayload, MAX_CATEGORIES } from './category-draft.mjs';
import { GOOGLE_EVENT_COLORS } from './google-colors.mjs';
import { request as sendRequest } from './http-client.js';
import { errorMessage, showToast } from './ui-feedback.js';

const ALLOWED_COLOR_IDS = new Set(GOOGLE_EVENT_COLORS.map((color) => color.id));

let uiSequence = 0;

const state = {
  session: { authenticated: false, integrations: null },
  csrfToken: '',
  categories: [],
  draft: [],
  loaded: false,
  dirty: false,
  saving: false,
  desktopSelectedId: '',
  colorEditingId: '',
  colorReturnFocus: null,
};

const $ = (id) => document.getElementById(id);
const desktopMedia = window.matchMedia('(min-width: 901px)');

function request(url, options = {}) {
  return sendRequest(url, options, state.csrfToken);
}


function createSection() {
  if ($('eventCategoriesSection')) return;
  const shell = document.querySelector('.app-shell');
  if (!shell) return;

  const section = document.createElement('section');
  section.id = 'eventCategoriesSection';
  section.className = 'event-categories-card';
  section.setAttribute('aria-labelledby', 'eventCategoriesTitle');
  section.innerHTML = `
    <div class="event-categories-heading">
      <div class="event-categories-heading-copy">
        <button id="eventCategoriesBackButton" class="event-categories-back" type="button" aria-label="Volver al inicio">
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          Inicio
        </button>
        <h2 id="eventCategoriesTitle" tabindex="-1">Categorías</h2>
        <p class="event-categories-description">Elige un nombre y un color para reconocer cada tipo de evento en Google Calendar.</p>
      </div>
      <span id="eventCategoriesStatus" class="event-categories-status">Verificando…</span>
    </div>

    <div id="eventCategoriesLocked" class="event-categories-locked">
      <span class="event-categories-lock-icon" aria-hidden="true"><svg class="ui-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg></span>
      <div>
        <strong id="eventCategoriesLockedTitle">Conecta Google para personalizar tus categorías</strong>
        <p id="eventCategoriesLockedText">Tus categorías se vinculan de forma segura a tu cuenta.</p>
      </div>
    </div>

    <div id="eventCategoriesEditor" class="event-categories-editor is-hidden">
      <div id="eventCategoriesWorkspace" class="event-categories-workspace">
        <div class="event-categories-list-panel">
          <div class="event-categories-desktop event-categories-list-heading">
            <h3>Tus categorías</h3>
            <span><svg viewBox="0 0 18 24" aria-hidden="true"><circle cx="5" cy="5" r="1.7"/><circle cx="13" cy="5" r="1.7"/><circle cx="5" cy="12" r="1.7"/><circle cx="13" cy="12" r="1.7"/><circle cx="5" cy="19" r="1.7"/><circle cx="13" cy="19" r="1.7"/></svg>Arrastra para reordenar</span>
          </div>
          <div id="eventCategoriesList" class="event-categories-list"></div>
        </div>
        <section id="eventCategoryDesktopDetail" class="event-categories-desktop event-category-desktop-detail" aria-label="Editar categoría"></section>
      </div>
      <p id="eventCategoriesError" class="event-categories-error is-hidden" role="alert"></p>
      <button id="eventCategoriesRetryButton" class="button button-secondary is-hidden" type="button"><svg class="ui-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 7v5h-5M4 17v-5h5M5.5 8a7 7 0 0 1 11.6-3L20 8M4 16l2.9 3A7 7 0 0 0 18.5 16"/></svg> Reintentar sincronización</button>

      <div class="event-categories-toolbar">
        <div class="event-categories-add">
          <button id="eventCategoriesAddButton" class="button button-secondary" type="button">+ Añadir categoría</button>
          <span id="eventCategoriesToolbarCopy" class="event-categories-toolbar-copy" aria-live="polite"></span>
        </div>
        <div class="event-categories-actions">
          <button id="eventCategoriesDiscardButton" class="button button-ghost" type="button">Descartar cambios</button>
          <button id="eventCategoriesSaveButton" class="button button-primary" type="button">Guardar cambios</button>
        </div>
      </div>
    </div>`;
  shell.appendChild(section);

  const picker = document.createElement('div');
  picker.id = 'eventCategoryColorPicker';
  picker.className = 'event-category-color-picker is-hidden';
  picker.setAttribute('role', 'dialog');
  picker.setAttribute('aria-modal', 'true');
  picker.setAttribute('aria-labelledby', 'eventCategoryColorPickerTitle');
  picker.innerHTML = `
    <div class="event-category-color-panel">
      <div class="event-category-color-header">
        <div>
          <h3 id="eventCategoryColorPickerTitle">Color de la categoría</h3>
          <p>Elige un color compatible con eventos de Google Calendar.</p>
        </div>
        <button id="eventCategoryColorClose" class="event-category-color-close" type="button" aria-label="Cerrar selector de color"><svg class="ui-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
      </div>
      <div id="eventCategoryColorOptions" class="event-category-color-options"></div>
    </div>`;
  document.body.appendChild(picker);
}

function integrationEnabled(name) {
  return Boolean(state.session.integrations?.[name]);
}

function colorById(id) {
  return GOOGLE_EVENT_COLORS.find((color) => color.id === Number(id)) || GOOGLE_EVENT_COLORS[7];
}

function nextUiId(item) {
  if (item?._uiId) return item._uiId;
  if (item?.id) return `saved:${item.id}`;
  if (item?.key) return `key:${item.key}`;
  uiSequence += 1;
  return `draft:${uiSequence}`;
}

function cloneCategories(items) {
  return items.map((item) => ({
    id: String(item.id || ''),
    name: String(item.name || '').trim(),
    key: String(item.key || '').trim(),
    googleColorId: Number(item.googleColorId),
    position: Number(item.position),
    _uiId: nextUiId(item),
  }));
}

function normalizeCategories(items) {
  if (!Array.isArray(items)) return [];
  return cloneCategories(items)
    .filter((item) => item.name && item.key && isValidKey(item.key) && ALLOWED_COLOR_IDS.has(item.googleColorId))
    .sort((a, b) => a.position - b.position);
}

function categorySavedLabel(count) {
  return count === 1 ? '1 categoría guardada' : `${count} categorías guardadas`;
}

function setStatus(text, kind = '') {
  const status = $('eventCategoriesStatus');
  if (!status) return;
  status.textContent = text;
  status.classList.toggle('is-dirty', kind === 'dirty');
  status.classList.toggle('is-saved', kind === 'saved');
}

function setEditorError(message = '') {
  const error = $('eventCategoriesError');
  if (!error) return;
  error.textContent = message;
  error.classList.toggle('is-hidden', !message);
}

function renderAccess() {
  const authenticated = Boolean(state.session.authenticated);
  const googleConfigured = integrationEnabled('google');
  const locked = $('eventCategoriesLocked');
  const editor = $('eventCategoriesEditor');
  if (!locked || !editor) return;

  if (state.session.integrations === null && !state.session.authenticated) {
    locked.classList.remove('is-hidden');
    editor.classList.add('is-hidden');
    $('eventCategoriesLockedTitle').textContent = 'Verificando conexión';
    $('eventCategoriesLockedText').textContent = 'Estamos comprobando la sesión de Google.';
    setStatus('Cargando…');
    return;
  }
  if (!authenticated || !googleConfigured) {
    locked.classList.remove('is-hidden');
    editor.classList.add('is-hidden');
    $('eventCategoriesLockedTitle').textContent = googleConfigured
      ? 'Conecta Google para personalizar tus categorías'
      : 'Google OAuth no está disponible';
    $('eventCategoriesLockedText').textContent = googleConfigured
      ? 'Tus categorías se vinculan de forma segura a tu cuenta.'
      : 'Esta función necesita la integración de Google activa.';
    setStatus(authenticated ? 'No disponible' : 'Requiere sesión');
    return;
  }

  locked.classList.add('is-hidden');
  editor.classList.toggle('is-hidden', !state.loaded);
  if (!state.loaded) setStatus('Cargando…');
}

function renderCategoryControls() {
  if (!state.loaded || !state.categories.length) return;

  const categoryOptions = $('categoryOptions');
  if (categoryOptions) {
    const previous = categoryOptions.querySelector('input:checked')?.value || '';
    categoryOptions.replaceChildren();
    for (const category of state.categories) {
      const label = document.createElement('label');
      label.className = 'choice';
      label.dataset.eventTypeChoice = 'true';
      label.style.setProperty('--event-type-color', colorById(category.googleColorId).hex);

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'category';
      input.value = category.key;
      input.checked = previous === category.key;

      const text = document.createElement('span');
      text.textContent = category.name;
      label.append(input, text);
      categoryOptions.appendChild(label);
    }
  }

  const reviewSelect = $('reviewCategoryInput');
  if (reviewSelect) {
    const previous = reviewSelect.value;
    reviewSelect.replaceChildren();
    for (const category of state.categories) {
      const option = document.createElement('option');
      option.value = category.key;
      option.textContent = category.name;
      reviewSelect.appendChild(option);
    }
    if (previous && state.categories.some((category) => category.key === previous)) reviewSelect.value = previous;
    else reviewSelect.selectedIndex = -1;
  }
}

function updateEditorActions() {
  const add = $('eventCategoriesAddButton');
  const discard = $('eventCategoriesDiscardButton');
  const save = $('eventCategoriesSaveButton');
  if (!add || !discard || !save) return;

  add.disabled = state.saving || state.draft.length >= MAX_CATEGORIES;
  discard.disabled = state.saving || !state.dirty;
  save.disabled = state.saving || !state.dirty;
  save.textContent = state.saving ? 'Guardando…' : 'Guardar cambios';
  $('eventCategoriesSection')?.classList.toggle('has-unsaved-categories', state.dirty);
  $('eventCategoriesToolbarCopy').textContent = `${state.draft.length}/${MAX_CATEGORIES} categorías`;
  const workspace = $('eventCategoriesWorkspace');
  if (workspace) workspace.inert = state.saving;
}

function markDirty() {
  state.dirty = true;
  setEditorError('');
  setStatus('Cambios sin guardar', 'dirty');
  updateEditorActions();
}

function moveDraft(from, to) {
  if (to < 0 || to >= state.draft.length || from === to) return;
  const [item] = state.draft.splice(from, 1);
  state.draft.splice(to, 0, item);
  const restore = document.activeElement?.classList.contains('event-category-drag-handle');
  markDirty();
  renderEditor();
  // On phones the observer moves the handle into the expanded editor.
  // Restore focus after that DOM move so the next arrow key reaches the handle.
  if (restore) queueMicrotask(() => {
    const row = $('eventCategoriesList')?.children[to];
    if (row?.dataset.draftId === item._uiId) row.querySelector('.event-category-drag-handle')?.focus();
  });
}

function beginPointerReorder(event, row, draftId) {
  if (state.saving) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;

  event.preventDefault();
  const handle = event.currentTarget;
  const list = $('eventCategoriesList');
  if (!list) return;
  const pointerId = event.pointerId;
  let moved = false;
  row.classList.add('is-dragging');
  document.body.classList.add('is-category-dragging');

  try { handle.setPointerCapture(pointerId); } catch { /* No-op. */ }

  const placeAtPointer = (clientY) => {
    const otherRows = [...list.querySelectorAll('.event-category-row')]
      .filter((candidate) => candidate !== row);
    let insertionIndex = 0;
    for (const candidate of otherRows) {
      const rect = candidate.getBoundingClientRect();
      if (clientY > rect.top + rect.height / 2) insertionIndex += 1;
    }

    const currentIndex = state.draft.findIndex((category) => category._uiId === draftId);
    if (currentIndex < 0 || currentIndex === insertionIndex) return;

    const [item] = state.draft.splice(currentIndex, 1);
    state.draft.splice(insertionIndex, 0, item);
    const referenceRows = [...list.querySelectorAll('.event-category-row')]
      .filter((candidate) => candidate !== row);
    list.insertBefore(row, referenceRows[insertionIndex] || null);
    // Re-establish capture after moving the handle's parent in the DOM.
    try { handle.setPointerCapture(pointerId); } catch { /* No-op. */ }
    moved = true;
  };

  const onMove = (moveEvent) => {
    if (moveEvent.pointerId !== pointerId) return;
    moveEvent.preventDefault();

    const scrollable = desktopMedia.matches
      ? [list.closest('.event-categories-list-panel'), $('eventCategoriesSection')]
          .find(element => element && element.scrollHeight > element.clientHeight + 1 &&
            ['auto', 'scroll'].includes(getComputedStyle(element).overflowY))
      : null;
    const bounds = scrollable?.getBoundingClientRect();
    const top = Math.max(0, bounds?.top ?? 0);
    const bottom = Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight);
    const edge = Math.min(64, Math.max(12, (bottom - top) / 4));
    const delta = moveEvent.clientY < top + edge ? -18 : moveEvent.clientY > bottom - edge ? 18 : 0;
    if (delta) (scrollable || window).scrollBy({ top: delta, behavior: 'instant' });
    placeAtPointer(moveEvent.clientY);
  };

  const finish = (finishEvent) => {
    if (finishEvent.pointerId !== pointerId) return;
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', finish);
    handle.removeEventListener('pointercancel', finish);
    try { handle.releasePointerCapture(pointerId); } catch { /* No-op. */ }
    row.classList.remove('is-dragging');
    document.body.classList.remove('is-category-dragging');
    if (moved) {
      markDirty();
      renderEditor();
    }
  };

  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', finish);
  handle.addEventListener('pointercancel', finish);
}

// Desktop and mobile share the same draft and save contract. The existing
// row inputs remain the only serialized fields; the desktop panel edits them.
function selectDesktopCategory(draftId) {
  state.desktopSelectedId = draftId;
  renderDesktopDetail();
}

function renderDesktopDetail() {
  const panel = $('eventCategoryDesktopDetail');
  const list = $('eventCategoriesList');
  if (!panel || !list) return;
  if (!desktopMedia.matches || !state.loaded) {
    panel.replaceChildren();
    return;
  }
  const category = state.draft.find((item) => item._uiId === state.desktopSelectedId) || state.draft[0];
  if (!category) {
    panel.replaceChildren();
    state.desktopSelectedId = '';
    return;
  }
  state.desktopSelectedId = category._uiId;
  const rows = [...list.querySelectorAll('.event-category-row')];
  const row = rows.find((item) => item.dataset.draftId === category._uiId);
  if (!row) return;
  const rowName = row.querySelector('.event-category-name');
  const rowColor = row.querySelector('.event-category-color-trigger');
  const rowColorName = row.querySelector('.event-category-color-name');
  const rowLabel = row.querySelector('.event-category-desktop-label');
  const rowDot = row.querySelector('.event-category-desktop-dot');
  if (!rowName || !rowColor || !rowColorName || !rowLabel || !rowDot) return;
  for (const item of rows) {
    const selected = item === row;
    item.classList.toggle('is-desktop-selected', selected);
    item.querySelector('.event-category-desktop-select')?.setAttribute('aria-pressed', String(selected));
  }

  panel.innerHTML = `
    <h3 class="event-category-detail-heading">Editar categoría</h3>
    <input id="eventCategoryDesktopName" aria-label="Nombre de la categoría" type="text" maxlength="40" placeholder="Ej. Universidad">
    <div class="event-category-detail-palette" role="group" aria-label="Colores de Google Calendar"></div>
    <div class="event-category-detail-footer">
      <span class="event-category-detail-color-label" aria-live="polite"></span>
      <button type="button" class="event-category-detail-delete">Eliminar categoría</button>
    </div>`;
  const input = panel.querySelector('#eventCategoryDesktopName');
  const palette = panel.querySelector('.event-category-detail-palette');
  const colorLabel = panel.querySelector('.event-category-detail-color-label');
  const deleteButton = panel.querySelector('.event-category-detail-delete');
  input.value = category.name;
  deleteButton.disabled = state.saving || state.draft.length <= 1;

  const syncName = () => {
    const label = category.name.trim() || 'Sin nombre';
    rowLabel.textContent = label;
    row.querySelector('.event-category-drag-handle')?.setAttribute('aria-label', 'Reordenar ' + label);
  };
  const syncColor = () => {
    const color = colorById(category.googleColorId);
    rowDot.style.backgroundColor = color.hex;
    rowColor.style.setProperty('--category-color', color.hex);
    rowColorName.textContent = color.label;
    colorLabel.textContent = 'Color seleccionado: ' + color.label;
    palette.querySelectorAll('button').forEach((button) => {
      const selected = Number(button.dataset.colorId) === color.id;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  };
  input.addEventListener('input', () => {
    rowName.value = input.value;
    rowName.dispatchEvent(new Event('input', { bubbles: true }));
    syncName();
  });
  for (const color of GOOGLE_EVENT_COLORS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'event-category-detail-swatch';
    button.dataset.colorId = String(color.id);
    button.style.setProperty('--swatch-color', color.hex);
    button.title = color.label;
    button.setAttribute('aria-label', color.label);
    button.addEventListener('click', () => {
      if (category.googleColorId === color.id || state.saving) return;
      category.googleColorId = color.id;
      syncColor();
      markDirty();
    });
    palette.appendChild(button);
  }
  deleteButton.addEventListener('click', () => row.querySelector('.event-category-delete')?.click());
  syncName();
  syncColor();
}

function renderEditor() {
  const list = $('eventCategoriesList');
  if (!list || !state.loaded) return;
  const desktop = desktopMedia.matches;
  $('eventCategoriesWorkspace')?.classList.toggle('is-desktop-editor', desktop);
  list.replaceChildren();

  state.draft.forEach((category, index) => {
    const row = document.createElement('div');
    row.className = desktop ? 'event-category-row event-category-desktop-row' : 'event-category-row';
    row.dataset.draftId = category._uiId;

    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'event-category-drag-handle';
    handle.title = 'Arrastra para cambiar el orden';
    handle.setAttribute('aria-label', `Reordenar ${category.name || `categoría ${index + 1}`}`);
    handle.innerHTML = '<svg viewBox="0 0 18 24" aria-hidden="true"><circle cx="5" cy="5" r="1.7"/><circle cx="13" cy="5" r="1.7"/><circle cx="5" cy="12" r="1.7"/><circle cx="13" cy="12" r="1.7"/><circle cx="5" cy="19" r="1.7"/><circle cx="13" cy="19" r="1.7"/></svg>';
    handle.addEventListener('pointerdown', (event) => beginPointerReorder(event, row, category._uiId));
    handle.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveDraft(index, index - 1);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveDraft(index, index + 1);
      }
    });

    const fields = document.createElement('div');
    fields.className = 'event-category-fields';

    const nameField = document.createElement('label');
    nameField.className = 'event-category-field';
    const nameLabel = document.createElement('span');
    nameLabel.className = 'event-category-field-label';
    nameLabel.textContent = 'Nombre';
    const name = document.createElement('input');
    name.type = 'text';
    name.className = 'event-category-name';
    name.maxLength = 40;
    name.value = category.name;
    name.placeholder = 'Ej. Universidad';
    name.setAttribute('aria-label', `Nombre de la categoría ${index + 1}`);
    name.addEventListener('input', () => {
      const current = state.draft.find((item) => item._uiId === category._uiId);
      if (current) current.name = name.value;
      markDirty();
    });
    nameField.append(nameLabel, name);

    const colorField = document.createElement('div');
    colorField.className = 'event-category-field';
    const colorLabel = document.createElement('span');
    colorLabel.className = 'event-category-field-label';
    colorLabel.textContent = 'Color';
    const selectedColor = colorById(category.googleColorId);
    const colorButton = document.createElement('button');
    colorButton.type = 'button';
    colorButton.className = 'event-category-color-trigger';
    colorButton.style.setProperty('--category-color', selectedColor.hex);
    colorButton.setAttribute('aria-label', `Cambiar color de ${category.name || `categoría ${index + 1}`}`);
    colorButton.innerHTML = `
      <span class="event-category-color-swatch" aria-hidden="true"></span>
      <span class="event-category-color-name">${selectedColor.label}</span>
      <svg class="event-category-color-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    colorButton.addEventListener('click', () => openColorPicker(category._uiId, colorButton));
    colorField.append(colorLabel, colorButton);
    fields.append(nameField, colorField);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'event-category-delete';
    remove.title = 'Eliminar categoría';
    remove.setAttribute('aria-label', `Eliminar ${category.name || 'categoría'}`);
    remove.disabled = state.saving || state.draft.length <= 1;
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9 7V5h6v2m-8 0 1 13h8l1-13M10 10v7m4-7v7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    remove.addEventListener('click', () => {
      if (state.draft.length <= 1) return;
      state.draft = state.draft.filter((item) => item._uiId !== category._uiId);
      markDirty();
      renderEditor();
    });

    row.append(handle, fields, remove);
    if (desktop) {
      const select = document.createElement('button');
      select.type = 'button';
      select.className = 'event-category-desktop-select';
      select.setAttribute('aria-pressed', 'false');
      const dot = document.createElement('span');
      dot.className = 'event-category-desktop-dot';
      dot.style.backgroundColor = selectedColor.hex;
      dot.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'event-category-desktop-label';
      label.textContent = category.name || 'Sin nombre';
      select.append(dot, label);
      select.addEventListener('click', () => selectDesktopCategory(category._uiId));
      row.appendChild(select);
    }
    list.appendChild(row);
  });

  renderDesktopDetail();
  if (!state.dirty) setStatus(categorySavedLabel(state.categories.length), 'saved');
  updateEditorActions();
}

function renderColorPickerOptions() {
  const container = $('eventCategoryColorOptions');
  if (!container) return;
  container.replaceChildren();
  const category = state.draft.find((item) => item._uiId === state.colorEditingId);
  if (!category) return;

  for (const color of GOOGLE_EVENT_COLORS) {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'event-category-color-option';
    option.classList.toggle('is-selected', color.id === category.googleColorId);
    option.style.setProperty('--category-color', color.hex);
    option.setAttribute('aria-pressed', String(color.id === category.googleColorId));
    option.innerHTML = `
      <span class="event-category-color-option-swatch" aria-hidden="true"></span>
      <span class="event-category-color-option-label">${color.label}</span>
      <span class="event-category-color-option-check" aria-hidden="true"><svg class="ui-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m5 12 4 4L19 6"/></svg></span>`;
    option.addEventListener('click', () => {
      const current = state.draft.find((item) => item._uiId === state.colorEditingId);
      if (!current) return;
      current.googleColorId = color.id;
      markDirty();
      closeColorPicker();
      renderEditor();
    });
    container.appendChild(option);
  }
}

function openColorPicker(draftId, returnFocus) {
  const picker = $('eventCategoryColorPicker');
  if (!picker) return;
  state.colorEditingId = draftId;
  state.colorReturnFocus = returnFocus || null;
  renderColorPickerOptions();
  picker.classList.remove('is-hidden');
  document.body.classList.add('is-color-picker-open');
  window.setTimeout(() => $('eventCategoryColorClose')?.focus(), 0);
}

function closeColorPicker() {
  const picker = $('eventCategoryColorPicker');
  if (!picker || picker.classList.contains('is-hidden')) return;
  picker.classList.add('is-hidden');
  document.body.classList.remove('is-color-picker-open');
  const previousCategoryId = state.colorEditingId;
  state.colorEditingId = '';
  const focusTarget = state.colorReturnFocus;
  state.colorReturnFocus = null;
  window.setTimeout(() => {
    const restored = focusTarget?.isConnected ? focusTarget
      : [...document.querySelectorAll('#eventCategoriesList .event-category-row')]
        .find((row) => row.dataset.draftId === previousCategoryId)
        ?.querySelector('.event-category-color-trigger');
    restored?.focus?.();
  }, 0);
}

function nextAvailableColorId() {
  const used = new Set(state.draft.map((category) => category.googleColorId));
  return GOOGLE_EVENT_COLORS.find((color) => !used.has(color.id))?.id || 9;
}

function addDraftCategory() {
  if (state.draft.length >= MAX_CATEGORIES) return;
  const existingNames = new Set(state.draft.map((category) => keyFromName(category.name)));
  let suffix = 1;
  let name = 'Nueva categoría';
  while (existingNames.has(keyFromName(name))) {
    suffix += 1;
    name = `Nueva categoría ${suffix}`;
  }

  uiSequence += 1;
  state.draft.push({
    id: '',
    name,
    key: '',
    googleColorId: nextAvailableColorId(),
    position: state.draft.length,
    _uiId: `draft:${uiSequence}`,
  });
  markDirty();
  renderEditor();

  if (desktopMedia.matches) {
    selectDesktopCategory(state.draft[state.draft.length - 1]._uiId);
    $('eventCategoriesList')?.lastElementChild?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    const input = $('eventCategoryDesktopName');
    input?.focus();
    input?.select();
    return;
  }
  const inputs = document.querySelectorAll('.event-category-name');
  const last = inputs[inputs.length - 1];
  last?.focus();
  last?.select?.();
}

async function savePreferences() {
  if (!state.loaded || !state.dirty || state.saving) return;
  let categories;
  try {
    categories = buildCategoryPayload(state.draft);
  } catch (error) {
    setEditorError(errorMessage(error));
    return;
  }

  const originalAccount = state.session.user?.email;
  const originalToken = state.csrfToken;
  state.saving = true;
  setEditorError('');
  setStatus('Guardando…');
  updateEditorActions();
  try {
    const session = await request('/api/session');
    if (!session?.authenticated || !session.csrfToken ||
        session.user?.email !== originalAccount || session.csrfToken !== originalToken ||
        !state.loaded || state.csrfToken !== originalToken) {
      throw new Error('Tu sesión cambió. Vuelve a conectar Google antes de guardar.');
    }
    const result = await request('/api/preferences/event-types', {
      method: 'PUT',
      body: JSON.stringify({ eventTypes: categories }),
    });
    if (!state.loaded || state.csrfToken !== originalToken) return;
    const saved = normalizeCategories(result?.eventTypes);
    if (!saved.length) throw new Error('No se pudieron recuperar las categorías guardadas');
    state.categories = saved;
    state.draft = cloneCategories(saved);
    state.dirty = false;
    renderCategoryControls();
    showToast('Categorías guardadas', 'success');
  } catch (error) {
    if (state.loaded && state.csrfToken === originalToken) {
      setEditorError(errorMessage(error));
      setStatus('No se pudo guardar');
    }
  } finally {
    state.saving = false;
    if (state.loaded && !state.dirty) renderEditor();
    else updateEditorActions();
  }
}

function discardChanges() {
  state.draft = cloneCategories(state.categories);
  state.dirty = false;
  setEditorError('');
  renderEditor();
}

async function loadCategories() {
  state.loaded = false;
  renderAccess();
  try {
    const result = await request('/api/preferences/event-types');
    const categories = normalizeCategories(result?.eventTypes);
    if (!categories.length) throw new Error('No se encontraron categorías');
    state.categories = categories;
    state.draft = cloneCategories(categories);
    state.loaded = true;
    state.dirty = false;
    $('eventCategoriesRetryButton')?.classList.add('is-hidden');
    setEditorError('');
    renderAccess();
    renderCategoryControls();
    renderEditor();
  } catch (error) {
    state.loaded = false;
    renderAccess();
    $('eventCategoriesEditor')?.classList.remove('is-hidden');
    setEditorError(errorMessage(error));
    $('eventCategoriesRetryButton')?.classList.remove('is-hidden');
    setStatus('Error de sincronización');
  }
}

async function syncSession({ reloadPreferences = true } = {}) {
  try {
    const session = await request('/api/session');
    state.session = session || { authenticated: false, integrations: null };
    state.csrfToken = session?.csrfToken || '';
  } catch {
    state.session = { authenticated: false, integrations: null };
    state.csrfToken = '';
  }

  if (!state.session.authenticated || !integrationEnabled('google')) {
    state.categories = [];
    state.draft = [];
    state.loaded = false;
    state.dirty = false;
    renderAccess();
    return;
  }

  renderAccess();
  if (reloadPreferences) await loadCategories();
}

function bindEvents() {
  $('eventCategoriesBackButton')?.addEventListener('click', () => document.querySelector('[data-dock="home"]')?.click());
  $('eventCategoriesAddButton')?.addEventListener('click', addDraftCategory);
  $('eventCategoriesDiscardButton')?.addEventListener('click', discardChanges);
  $('eventCategoriesRetryButton')?.addEventListener('click', async () => {
    const button = $('eventCategoriesRetryButton');
    button.disabled = true;
    try { await syncSession({ reloadPreferences: true }); }
    finally { button.disabled = false; }
  });
  $('eventCategoriesSaveButton')?.addEventListener('click', savePreferences);
  $('eventCategoryColorClose')?.addEventListener('click', closeColorPicker);
  $('eventCategoryColorPicker')?.addEventListener('click', (event) => {
    if (event.target === $('eventCategoryColorPicker')) closeColorPicker();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeColorPicker();
  });
}

function initialize() {
  createSection();
  bindEvents();
  desktopMedia.addEventListener('change', () => {
    closeColorPicker();
    if (state.loaded) renderEditor();
  });
  renderAccess();
}

window.addEventListener('calendaria:session-updated', (event) => {
  if (event.detail?.authenticated) {
    const wasAuthenticated = state.session.authenticated;
    state.session = event.detail;
    state.csrfToken = event.detail.csrfToken || '';
    if (!wasAuthenticated && !state.loaded && $('eventCategoriesSection')) {
      void loadCategories();
    }
    return;
  }
  state.session = { authenticated: false, integrations: event.detail?.integrations || state.session.integrations };
  state.csrfToken = '';
  state.categories = [];
  state.draft = [];
  state.loaded = false;
  state.dirty = false;
  renderAccess();
});

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', initialize, { once: true });
} else {
  initialize();
}
