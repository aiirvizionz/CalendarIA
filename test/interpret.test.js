'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const now = new Date(2026,11,31,14);
test('Spanish dates respect local boundaries and do not mistake morning for tomorrow',async()=>{
  const {interpret}=await import('../public/js/interpret.mjs');
  assert.deepEqual(interpret('Examen mañana a las 10 de la mañana, avísame 15 minutos antes',now),{date:'2027-01-01',time:'10:00',reminders:[15]});
  assert.deepEqual(interpret('Entrega a las 9 de la mañana',now),{time:'09:00'});
  assert.deepEqual(interpret('Llamada el 2027-01-03 a las 11:30',now),{date:'2027-01-03',time:'11:30'});
  assert.deepEqual(interpret('Reunión el 23 de enero a las 4 de la tarde',now),{date:'2027-01-23',time:'16:00'});
  assert.deepEqual(interpret('Mueve mi reunión del lunes al viernes',now),{date:'2027-01-01'});
  assert.deepEqual(interpret('Examen pasado mañana 3 pm',now),{date:'2027-01-02',time:'15:00'});
});
test('common queries are routed away from creation',async()=>{
  const {intent}=await import('../public/js/interpret.mjs');
  for(const [phrase,type] of [['¿Qué tengo mañana?','agenda'],['¿Cuándo tengo tiempo libre esta semana?','free'],['Encuentra una hora libre para estudiar','free'],['Muéstrame mis próximos exámenes','agenda'],['Mueve mi reunión al viernes','move'],['Cancelar cita','remove'],['Borra mi cita','remove'],['Examen de redes','create']]){
    assert.equal(intent(phrase),type,phrase);
  }
});

test('free slots support spoken Spanish and preserve duration validation', async () => {
  const { requestedMinutes, intent } = await import('../public/js/interpret.mjs');
  for (const [message, minutes] of [
    ['Busca media hora libre mañana', 30], ['¿Tengo una hora y media libre?', 90],
    ['Busca dos horas libres', 120], ['Busca 1,5h libres', 90],
    ['Encuentra 45 minutos libres', 45], ['Busca 0 min libres', 0],
    ['Busca espacios libres el jueves', 60], ['Busca 24h libres', 1440],
  ]) {
    assert.equal(intent(message), 'free');
    assert.equal(requestedMinutes(message), minutes, message);
  }
});

test('Gemini receives the local date and clock for relative times', () => {
  const { buildPrompt } = require('../src/services/gemini');
  const now = new Date('2027-01-01T05:45:00Z');
  const prompt = buildPrompt('America/Monterrey', undefined, 'single', now);
  assert.match(prompt, /2026-12-31 23:45/);
  assert.match(prompt, /medianoche/);
});
