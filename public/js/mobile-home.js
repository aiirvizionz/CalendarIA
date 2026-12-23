/* The fixed dock controls the same workspace at every screen width.
   Keep both panels mounted so navigating never discards a draft. */
export function activatePanel(panel) {
  const agenda = panel === 'events';
  const composer = document.getElementById('mobileComposer');
  const events = document.getElementById('mobileEvents');
  composer.hidden = composer.inert = agenda;
  events.hidden = events.inert = !agenda;
  document.body.dataset.pane = agenda ? 'events' : 'create';
}
