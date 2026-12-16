/* Two clear touch destinations without changing the desktop workspace. */
const mobileHomeMedia = window.matchMedia('(max-width: 900px)');
let mobilePane = 'create';

function setMobilePane(value, focusHeading = false) {
  mobilePane = value === 'events' ? 'events' : 'create';
  document.body.dataset.mobilePane = mobilePane;
  document.querySelectorAll('[data-mobile-pane]').forEach((button) => {
    const active = button.dataset.mobilePane === mobilePane;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const mobile = mobileHomeMedia.matches;
  const composer = document.getElementById('mobileComposer');
  const events = document.getElementById('mobileEvents');
  if (composer) composer.inert = mobile && mobilePane !== 'create';
  if (events) events.inert = mobile && mobilePane !== 'events';
  if (focusHeading && mobile) {
    const anchor = document.querySelector('.mobile-home-nav');
    anchor?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
}

function initMobileHome() {
  document.querySelectorAll('.mobile-home-nav-button').forEach((button) => {
    button.addEventListener('click', () => setMobilePane(button.dataset.mobilePane, true));
  });
  mobileHomeMedia.addEventListener('change', () => setMobilePane(mobilePane));
  setMobilePane('create');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMobileHome, { once: true });
} else {
  initMobileHome();
}
