'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const expectedGeminiModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
const { ValidationError } = require('../src/lib/event');
const {
  EVENT_SCHEMA,
  buildCategoryContext,
  buildInteractionRequest,
  createProviderError,
  extractInteractionText,
  isRetryableStatus,
  normalizeAiEventForCategories,
  validateAnalyzeRequest,
} = require('../src/services/gemini');

test('usa un schema de salida compatible con el subconjunto documentado por Gemini', () => {
  const serialized = JSON.stringify(EVENT_SCHEMA);
  assert.equal(EVENT_SCHEMA.additionalProperties, false);
  assert.equal(EVENT_SCHEMA.properties.fecha.format, 'date');
  assert.equal(EVENT_SCHEMA.properties.recordatorios.type, 'array');
  assert.equal(EVENT_SCHEMA.properties.recordatorios.items.type, 'integer');
  assert.doesNotMatch(serialized, /"minLength"|"maxLength"|"pattern"/);
  assert.deepEqual(EVENT_SCHEMA.required, ['titulo', 'fecha', 'hora', 'categoria', 'recordatorios']);
});

test('acepta texto dentro del límite de análisis', () => {
  assert.deepEqual(validateAnalyzeRequest({ text: 'Examen mañana a las 8' }), {
    text: 'Examen mañana a las 8',
    image: null,
    audio: null,
  });
});

test('construye texto como un UserInputStep de Interactions API', () => {
  const request = validateAnalyzeRequest({ text: 'Examen mañana a las 8' });
  const payload = buildInteractionRequest(request, 'America/Mexico_City');

  assert.deepEqual(payload.input, [{
    type: 'user_input',
    content: [{ type: 'text', text: 'Examen mañana a las 8' }],
  }]);
});

test('indica a Gemini que solo extraiga recordatorios pedidos explícitamente', () => {
  const request = validateAnalyzeRequest({ text: 'Examen mañana, recuérdame 2 horas antes' });
  const payload = buildInteractionRequest(request, 'America/Mexico_City');

  assert.match(payload.system_instruction, /avísame, recuérdame, dime, notifícame/i);
  assert.match(payload.system_instruction, /2 horas antes son 120/i);
  assert.match(payload.system_instruction, /recordatorios como \[\]/i);
});

test('Gemini clasifica por nombres actuales y no por claves históricas', () => {
  const eventTypes = [
    { name: 'Tareas', key: 'examen', googleColorId: 2, position: 0 },
    { name: 'Exámen', key: 'examen-2', googleColorId: 11, position: 1 },
    { name: 'Reunión', key: 'reunion', googleColorId: 5, position: 2 },
  ];
  const request = validateAnalyzeRequest({ text: 'Tengo un examen de redes mañana' });
  const payload = buildInteractionRequest(request, 'America/Mexico_City', eventTypes);

  assert.deepEqual(payload.response_format.schema.properties.categoria.enum, [
    'categoria_1', 'categoria_2', 'categoria_3',
  ]);
  assert.match(payload.system_instruction, /"nombre":"Tareas"/);
  assert.match(payload.system_instruction, /"nombre":"Exámen"/);
  assert.match(payload.system_instruction, /"nombre":"Reunión"/);
  assert.doesNotMatch(payload.system_instruction, /examen-2/);
  assert.doesNotMatch(payload.system_instruction, /"key"/);
});

test('traduce el token opaco a la clave real sin cambiar la categoría actual', () => {
  const eventTypes = [
    { name: 'Tareas', key: 'examen', googleColorId: 2, position: 0 },
    { name: 'Exámen', key: 'examen-2', googleColorId: 11, position: 1 },
    { name: 'Reunión', key: 'reunion', googleColorId: 5, position: 2 },
  ];

  const context = buildCategoryContext(eventTypes);
  assert.equal(context.categories[0].name, 'Tareas');
  assert.equal(context.categories[0].key, 'examen');
  assert.equal(context.categories[1].name, 'Exámen');
  assert.equal(context.categories[1].key, 'examen-2');

  assert.deepEqual(normalizeAiEventForCategories({
    titulo: 'Examen de redes',
    fecha: '2026-09-08',
    hora: '09:00',
    categoria: 'categoria_2',
    recordatorios: [],
  }, eventTypes), {
    title: 'Examen de redes',
    date: '2026-09-08',
    time: '09:00',
    category: 'examen-2',
    reminders: [],
  });
});

test('anida imagen y texto dentro del mismo UserInputStep', () => {
  const request = validateAnalyzeRequest({
    text: 'Extrae el evento de esta captura',
    image: { mimeType: 'image/png', data: 'YWJjZA==' },
  });
  const payload = buildInteractionRequest(request, 'America/Mexico_City');

  assert.equal(payload.input.length, 1);
  assert.equal(payload.input[0].type, 'user_input');
  assert.deepEqual(payload.input[0].content, [
    { type: 'text', text: 'Extrae el evento de esta captura' },
    { type: 'image', mime_type: 'image/png', data: 'YWJjZA==' },
  ]);
});

test('anida audio WAV dentro de un UserInputStep', () => {
  const request = validateAnalyzeRequest({
    audio: { mimeType: 'audio/wav', data: 'YWJjZA==' },
  });
  const payload = buildInteractionRequest(request, 'America/Mexico_City');

  assert.deepEqual(payload.input, [{
    type: 'user_input',
    content: [{ type: 'audio', mime_type: 'audio/wav', data: 'YWJjZA==' }],
  }]);
});

test('rechaza solicitudes vacías y texto excesivo', () => {
  assert.throws(() => validateAnalyzeRequest({}), ValidationError);
  assert.throws(() => validateAnalyzeRequest({ text: 'a'.repeat(3001) }), ValidationError);
});

test('rechaza MIME no permitido y base64 inválido', () => {
  assert.throws(() => validateAnalyzeRequest({
    image: { mimeType: 'image/svg+xml', data: 'YWJjZA==' },
  }), ValidationError);

  assert.throws(() => validateAnalyzeRequest({
    image: { mimeType: 'image/png', data: '<script>' },
  }), ValidationError);
});

test('acepta WAV y no permite mezclar imagen con audio', () => {
  const wav = { mimeType: 'audio/wav', data: 'YWJjZA==' };
  assert.equal(validateAnalyzeRequest({ audio: wav }).audio.mimeType, 'audio/wav');

  assert.throws(() => validateAnalyzeRequest({
    image: { mimeType: 'image/png', data: 'YWJjZA==' },
    audio: wav,
  }), ValidationError);
});

test('extrae texto exclusivamente de un model_output', () => {
  const payload = {
    steps: [
      { type: 'tool_output', content: [{ type: 'text', text: 'ignorar' }] },
      { type: 'model_output', content: [{ type: 'text', text: '{"titulo":"Evento"}' }] },
    ],
  };
  assert.equal(extractInteractionText(payload), '{"titulo":"Evento"}');
  assert.equal(extractInteractionText({ steps: [] }), '');
});

test('reintenta solo estados transitorios del proveedor', () => {
  for (const status of [408, 429, 500, 502, 503, 504]) {
    assert.equal(isRetryableStatus(status), true, `HTTP ${status} debe ser reintentable`);
  }
  for (const status of [400, 401, 403, 404]) {
    assert.equal(isRetryableStatus(status), false, `HTTP ${status} no debe reintentarse`);
  }
});

test('clasifica y sanitiza errores de autenticación de Gemini con mensaje exponible', () => {
  const error = createProviderError(403, {
    error: {
      status: 'PERMISSION_DENIED',
      message: 'API key AIzaabcdefghijklmnopqrstuvwxyz1234567890 was rejected',
    },
  });

  assert.equal(error.statusCode, 424);
  assert.equal(error.code, 'AI_PROVIDER_AUTH_ERROR');
  assert.match(error.message, /no está disponible temporalmente/);
  assert.doesNotMatch(error.message, /API key|Render/);
  assert.equal(error.provider.httpStatus, 403);
  assert.equal(error.provider.status, 'PERMISSION_DENIED');
  assert.equal(error.provider.model, expectedGeminiModel);
  assert.doesNotMatch(error.provider.message, /AIza/);
  assert.match(error.provider.message, /\[redacted-api-key\]/);
});

test('clasifica solicitudes inválidas y modelos no disponibles sin convertirlos en 500 genérico', () => {
  const requestError = createProviderError(400, {
    error: { status: 'INVALID_ARGUMENT', message: 'Invalid response format' },
  });
  const modelError = createProviderError(404, {
    error: { status: 'NOT_FOUND', message: 'Model not found' },
  });

  assert.equal(requestError.statusCode, 422);
  assert.equal(requestError.code, 'AI_PROVIDER_REQUEST_ERROR');
  assert.equal(modelError.statusCode, 424);
  assert.equal(modelError.code, 'AI_MODEL_UNAVAILABLE');
});

test('clasifica el límite del proveedor como HTTP 429', () => {
  const error = createProviderError(429, {
    error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' },
  });

  assert.equal(error.statusCode, 429);
  assert.equal(error.code, 'AI_PROVIDER_RATE_LIMITED');
  assert.equal(error.provider.status, 'RESOURCE_EXHAUSTED');
});
