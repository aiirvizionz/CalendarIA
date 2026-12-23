// Gestures only surface the existing controls. Destructive actions still require a click and confirmation.
export function installAgendaGestures(panel) {
  let start;
  let timer;
  let suppress;
  const refresh = document.getElementById('refreshEventsButton');
  const reset = () => {
    clearTimeout(timer);
    start = null;
    panel.classList.remove('pull-ready');
  };
  const reveal = (item, action) => {
    if (!item?.isConnected) return;
    const control = action && item.querySelector('.' + action + ':not([hidden])');
    if (action && !control) return;
    if (item.matches('details')) item.open = true;
    const target = control || item.querySelector('.event-actions');
    if (!target) return;
    target.classList.add('gesture-target');
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    window.setTimeout(() => target.classList.remove('gesture-target'), 1900);
    suppress = { item, until: performance.now() + 420 };
  };
  panel.addEventListener('click', event => {
    if (suppress && performance.now() < suppress.until && suppress.item.contains(event.target) &&
        !event.target.closest('a, button')) {
      event.preventDefault();
      event.stopPropagation();
      suppress = null;
    }
  }, true);
  panel.addEventListener('touchstart', event => {
    reset();
    if (event.touches.length !== 1 || event.target.closest('button, a, input, select, textarea')) return;
    const item = event.target.closest('#weekItems details') || event.target.closest('#eventsList .event-card');
    const scroller = event.target.closest('#weekItems, #eventsList, #eventsCalendarView, #weekView');
    start = { touch: event.touches[0], item, canPull: scroller && scroller.scrollTop <= 0 };
    if (item) timer = window.setTimeout(() => {
      reveal(item);
      reset();
    }, 530);
  }, {passive:true});
  panel.addEventListener('touchmove', event => {
    if (!start || event.touches.length !== 1) return reset();
    const dx = Math.abs(event.touches[0].clientX - start.touch.clientX);
    const dy = event.touches[0].clientY - start.touch.clientY;
    if (dx > 8 || Math.abs(dy) > 8) clearTimeout(timer);
    if (!refresh.disabled && start.canPull && dy > 14 && dy > dx * 2) {
      if (event.cancelable) event.preventDefault();
      panel.classList.toggle('pull-ready', dy >= 76);
    }
  }, {passive:false});
  panel.addEventListener('touchcancel', reset, {passive:true});
  panel.addEventListener('touchend', event => {
    if (!start) return;
    const dx = event.changedTouches[0].clientX - start.touch.clientX;
    const dy = event.changedTouches[0].clientY - start.touch.clientY;
    if (start.canPull && dy >= 76 && dy > Math.abs(dx) * 2) refresh.click();
    else if (start.item && Math.abs(dx) >= 48 && Math.abs(dx) > 1.6 * Math.abs(dy)) {
      reveal(start.item, dx > 0 ? 'edit-event' : 'delete-event');
    }
    reset();
  }, {passive:true});
}
