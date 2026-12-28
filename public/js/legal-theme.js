/* Legal pages follow the same preference and default as the main CalendarIA app. */
(() => {
  const key = 'calendaria:theme';
  const root = document.documentElement;
  const media = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

  function applyTheme() {
    let preference = 'dark';
    try { preference = window.localStorage.getItem(key) || 'dark'; } catch { /* Private mode fallback. */ }
    const isDark = preference !== 'light' && (preference !== 'system' || (media ? media.matches : true));
    root.dataset.oled = String(preference === 'oled');
    root.dataset.calendarTheme = isDark ? 'dark' : 'light';
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.content = preference === 'oled' ? '#000000' : isDark ? '#0b0f1a' : '#f6f8fd';
  }

  applyTheme(); // Synchronous in <head>, before styles render: no wrong-theme flash.
  window.addEventListener('storage', (event) => {
    if (!event.key || event.key === key) applyTheme();
  });
  if (media && typeof media.addEventListener === 'function') {
    media.addEventListener('change', applyTheme);
  }
})();
