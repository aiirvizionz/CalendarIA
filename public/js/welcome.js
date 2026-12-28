// This demo uses fixed examples only. It requests no device or account access.
(() => {
  const examples = [
    ['Aa', 'Comida con Ana mañana a las 2 en Café Luna', 'Mañana', '14:00', 'Comida con Ana', 'Café Luna'],
    ['♪', 'El viernes a las seis de la tarde tengo clase de piano en el estudio', 'Viernes', '18:00', 'Clase de piano', 'Estudio'],
    ['▧', 'Taller de fotografía · Sábado 10:30 · Sala 3', 'Sábado', '10:30', 'Taller de fotografía', 'Sala 3']
  ];
  const group = document.querySelector('.modes');
  const scene = document.querySelector('.scene');
  const fields = scene.querySelectorAll('.symbol, .message p, .date span, .date b, h2, .ticket p');
  const buttons = [...group.querySelectorAll('button')];
  buttons.forEach((button, index) => button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    fields.forEach((node, i) => { node.textContent = examples[index][i]; });
    if (scene.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      scene.animate([{ opacity: .4, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'ease-out' });
    }
  }));
  group.hidden = false;
})();
