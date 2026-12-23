/* Set the saved theme before rendering; never expose unstyled application markup. */
(() => {
  const root = document.documentElement;
  try {
    const saved = localStorage.getItem('calendaria:theme');
    root.dataset.oled=String(saved==='oled');
    root.dataset.calendarTheme = saved === 'light' || (saved === 'system' && !matchMedia('(prefers-color-scheme: dark)').matches) ? 'light' : 'dark';
  } catch { root.dataset.calendarTheme = 'dark'; }
  const failures = new Set();
  document.addEventListener('error', event => {
    const element = event.target;
    if (element?.matches?.('link[data-app-style]')) failures.add(element);
  }, true);
  function finish() {
    const styles = [...document.querySelectorAll('link[data-app-style]')];
    const ready = root.dataset.appInitialized === 'true' && styles.length > 0 &&
      styles.every(link => link.sheet && !failures.has(link)) &&
      ['appMenu','mainDock','menuTrigger','eventCategoriesSection','eventsViewSwitch','imageAnalysisMode'].every(id => document.getElementById(id));
    if (ready) {
      root.removeAttribute('data-app-loading');
      return;
    }
    document.getElementById('appStartupMessage').textContent = 'No se pudo cargar CalendarIA correctamente. Vuelve a intentarlo.';
    const retry = document.getElementById('appStartupRetry');
    retry.href = location.pathname + location.search;
    retry.hidden = false;
  }
  document.addEventListener('DOMContentLoaded', finish, { once:true });
})();
