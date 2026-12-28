/* Category editor enhancement: compact summary, explicit editing and safe removal on touch screens. */
const mobileCategoryMedia = window.matchMedia('(max-width: 900px)');
let expandedCategoryId = null;

function mobileCategoryButton(className, label, text) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.setAttribute('aria-label', label);
  return button;
}

function enhanceRow(row) {
  if (!row || row.classList.contains('event-category-desktop-row') ||
      row.dataset.mobileCategoryEnhanced === 'true' || !mobileCategoryMedia.matches) return;

  const fields = row.querySelector('.event-category-fields');
  const handle = row.querySelector('.event-category-drag-handle');
  const nativeDelete = row.querySelector('.event-category-delete');
  const nameInput = row.querySelector('.event-category-name');
  const colorButton = row.querySelector('.event-category-color-trigger');
  if (!fields || !handle || !nativeDelete || !nameInput || !colorButton) return;

  const categoryId = row.dataset.draftId;
  const wasEditing = row.contains(document.activeElement);
  row.dataset.mobileCategoryEnhanced = 'true';
  row.classList.add('event-category-mobile-row');

  const summary = mobileCategoryButton('category-mobile-summary', 'Editar categoría ' + nameInput.value, '');
  const dot = document.createElement('span');
  dot.className = 'category-mobile-dot';
  const syncDot = () => {
    dot.style.backgroundColor = colorButton.style.getPropertyValue('--category-color');
  };
  syncDot();

  const copy = document.createElement('span');
  copy.className = 'category-mobile-copy';
  const title = document.createElement('strong');
  title.className = 'category-mobile-name';
  title.textContent = nameInput.value || 'Sin nombre';
  const subtitle = document.createElement('span');
  subtitle.className = 'category-mobile-color';
  subtitle.textContent = colorButton.querySelector('.event-category-color-name')?.textContent || 'Elegir color';
  copy.append(title, subtitle);

  const chevron = document.createElement('span');
  chevron.className = 'category-mobile-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  chevron.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  summary.append(dot, copy, chevron);

  const details = document.createElement('div');
  details.className = 'category-mobile-details';
  const detailsId = 'category-mobile-detail-' + categoryId.replace(/[^a-zA-Z0-9_-]/g, '-');
  details.id = detailsId;
  summary.setAttribute('aria-controls', detailsId);

  const help = document.createElement('p');
  help.className = 'category-mobile-help';
  help.textContent = 'Personaliza el nombre y el color de esta categoría.';

  const controls = document.createElement('div');
  controls.className = 'category-mobile-controls';
  handle.title = 'Arrastra para reordenar la categoría';
  handle.setAttribute('aria-label', 'Reordenar ' + (nameInput.value || 'categoría') + ' con las flechas o arrastrando');
  handle.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const up = mobileCategoryButton('category-mobile-move-up', 'Subir ' + nameInput.value, '↑');
  const down = mobileCategoryButton('category-mobile-move-down', 'Bajar ' + nameInput.value, '↓');
  const move = (direction) => {
    handle.dispatchEvent(new KeyboardEvent('keydown', {
      key: direction === 'up' ? 'ArrowUp' : 'ArrowDown',
      bubbles: true,
    }));
    window.setTimeout(() => {
      const targetRow = [...document.querySelectorAll('#eventCategoriesList .event-category-row')]
        .find((item) => item.dataset.draftId === categoryId);
      const target = targetRow?.querySelector(direction === 'up' ? '.category-mobile-move-up' : '.category-mobile-move-down');
      if (target?.disabled) targetRow.querySelector('.event-category-drag-handle')?.focus();
      else target?.focus();
    }, 0);
  };
  up.addEventListener('click', () => move('up'));
  down.addEventListener('click', () => move('down'));

  const remove = mobileCategoryButton('category-mobile-remove', 'Eliminar ' + nameInput.value, 'Eliminar categoría');
  remove.disabled = nativeDelete.disabled;

  const confirmation = document.createElement('div');
  confirmation.className = 'category-mobile-confirm';
  confirmation.hidden = true;
  const question = document.createElement('p');
  question.textContent = '¿Quitar esta categoría? Se aplicará cuando guardes los cambios.';
  const confirm = mobileCategoryButton('category-mobile-confirm-yes', 'Confirmar eliminación', 'Sí, eliminar');
  const cancel = mobileCategoryButton('category-mobile-confirm-cancel', 'Cancelar eliminación', 'Cancelar');
  confirmation.append(question, confirm, cancel);
  remove.addEventListener('click', () => {
    confirmation.hidden = false;
    confirm.focus();
  });
  cancel.addEventListener('click', () => {
    confirmation.hidden = true;
    remove.focus();
  });
  confirm.addEventListener('click', () => nativeDelete.click());

  const reorderLabel = document.createElement('span');
  reorderLabel.className = 'category-mobile-reorder-label';
  reorderLabel.textContent = 'Orden';
  controls.append(reorderLabel, up, down, handle, remove, nativeDelete);
  nativeDelete.hidden = true;

  details.append(help, fields, controls, confirmation);
  row.replaceChildren(summary, details);

  nameInput.addEventListener('input', () => {
    const label = nameInput.value.trim() || 'Sin nombre';
    title.textContent = label;
    summary.setAttribute('aria-label', 'Editar categoría ' + label);
    handle.setAttribute('aria-label', 'Reordenar ' + label + ' con las flechas o arrastrando');
    up.setAttribute('aria-label', 'Subir ' + label);
    down.setAttribute('aria-label', 'Bajar ' + label);
    remove.setAttribute('aria-label', 'Eliminar ' + label);
  });

  const setExpanded = (expanded) => {
    for (const item of document.querySelectorAll('#eventCategoriesList .event-category-mobile-row')) {
      const active = expanded && item === row;
      item.querySelector('.category-mobile-details').hidden = !active;
      item.querySelector('.category-mobile-summary').setAttribute('aria-expanded', String(active));
      item.classList.toggle('is-expanded', active);
    }
    expandedCategoryId = expanded ? categoryId : null;
  };
  const initiallyExpanded = expandedCategoryId === categoryId || wasEditing;
  if (wasEditing) window.setTimeout(() => nameInput.focus(), 0);
  details.hidden = !initiallyExpanded;
  summary.setAttribute('aria-expanded', String(initiallyExpanded));
  row.classList.toggle('is-expanded', initiallyExpanded);
  summary.addEventListener('click', () => setExpanded(summary.getAttribute('aria-expanded') !== 'true'));
  if (initiallyExpanded) expandedCategoryId = categoryId;
  up.disabled = !row.previousElementSibling;
  down.disabled = !row.nextElementSibling;
}

function enhanceRows() {
  document.querySelectorAll('#eventCategoriesList .event-category-row').forEach(enhanceRow);
}

function initialize() {
  const list = document.getElementById('eventCategoriesList');
  if (!list) return;
  enhanceRows();
  const observer = new MutationObserver(enhanceRows);
  observer.observe(list, { childList: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initialize, { once: true });
} else {
  initialize();
}
