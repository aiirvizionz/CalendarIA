'use strict';

const CATEGORIES = Object.freeze(['examen', 'estudio', 'social', 'presentacion', 'tarea', 'otro']);
const ALLOWED_REMINDERS = Object.freeze([10, 60, 360, 1440, 10080]);
const MAX_REMINDER_MINUTES = 40320;
const MAX_REMINDERS = 5;
const CATEGORY_KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CATEGORY_KEY_MAX_LENGTH = 80;
const TITLE_MAX_LENGTH = 120;

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function isValidTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function normalizeTitle(value) {
  if (typeof value !== 'string') throw new ValidationError('El título debe ser texto');
  const title = value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!title) throw new ValidationError('El título es obligatorio');
  if (title.length > TITLE_MAX_LENGTH) throw new ValidationError(`El título no puede superar ${TITLE_MAX_LENGTH} caracteres`);
  return title;
}

function normalizeCategory(value) {
  const category = String(value || '').trim();
  if (!category
    || category.length > CATEGORY_KEY_MAX_LENGTH
    || !CATEGORY_KEY_PATTERN.test(category)) {
    throw new ValidationError('La categoría no es válida');
  }
  return category;
}

function normalizeReminders(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new ValidationError('Los recordatorios deben enviarse como una lista');

  const reminders = [...new Set(value.map(Number))].sort((a, b) => a - b);
  if (reminders.length > MAX_REMINDERS) {
    throw new ValidationError(`No puedes configurar más de ${MAX_REMINDERS} recordatorios`);
  }
  if (reminders.some((minutes) => !Number.isInteger(minutes) || minutes < 0 || minutes > MAX_REMINDER_MINUTES)) {
    throw new ValidationError(`Cada recordatorio debe estar entre 0 y ${MAX_REMINDER_MINUTES} minutos`);
  }
  return reminders;
}

function optionalText(value, max, label) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > max) {
    throw new ValidationError(label + ' debe ser texto de hasta ' + max + ' caracteres');
  }
  return value.trim();
}

function normalizeRecurrence(value) {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('La repetición no es válida');
  const { frequency, interval = 1, count } = value;
  if (!['daily', 'weekly', 'monthly', 'yearly'].includes(frequency)
    || !Number.isInteger(interval) || interval < 1 || interval > 99
    || (count != null && (!Number.isInteger(count) || count < 2 || count > 365))) {
    throw new ValidationError('La repetición no es válida');
  }
  return { frequency, interval, ...(count == null ? {} : { count }) };
}

function validateEvent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('El evento es inválido');
  }

  const title = normalizeTitle(input.title);
  const date = String(input.date || '');
  if (input.allDay != null && typeof input.allDay !== 'boolean') throw new ValidationError('El indicador de día completo no es válido');
  const allDay = input.allDay === true;
  const time = allDay ? '' : String(input.time || '');
  const category = normalizeCategory(input.category);

  if (!isValidDate(date)) throw new ValidationError('La fecha debe usar el formato YYYY-MM-DD y ser válida');
  if (!allDay && !isValidTime(time)) throw new ValidationError('La hora debe usar el formato HH:MM entre 00:00 y 23:59');
  if (input.durationMinutes != null && (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 1 || input.durationMinutes > 1440)) {
    throw new ValidationError('La duración debe estar entre 1 y 1440 minutos');
  }
  const location = optionalText(input.location, 300, 'La ubicación');
  const description = optionalText(input.description, 2000, 'La descripción');
  const recurrence = normalizeRecurrence(input.recurrence);

  return {
    title,
    date,
    time,
    category,
    reminders: normalizeReminders(input.reminders),
    ...(allDay ? { allDay: true } : input.durationMinutes != null ? { durationMinutes: input.durationMinutes } : {}),
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    ...(recurrence ? { recurrence } : {}),
  };
}

function addMinutesToLocalDateTime(date, time, minutes) {
  if (!isValidDate(date) || !isValidTime(time) || !Number.isInteger(minutes)) {
    throw new ValidationError('No se pudo calcular la duración del evento');
  }

  const [year, month, day] = date.split('-').map(Number);
  const [hours, mins] = time.split(':').map(Number);
  const value = new Date(Date.UTC(year, month - 1, day, hours, mins + minutes));

  const pad = (number) => String(number).padStart(2, '0');
  return {
    date: `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`,
    time: `${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}`,
  };
}

function normalizeAiEvent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('La IA devolvió una estructura inválida');
  }

  return validateEvent({
    title: input.titulo,
    date: input.fecha,
    time: input.hora,
    category: input.categoria,
    reminders: input.recordatorios,
    allDay: input.todo_el_dia,
    durationMinutes: input.todo_el_dia === true ? undefined : input.duracion_minutos,
    location: input.ubicacion,
    description: input.descripcion,
    recurrence: input.repeticion && input.repeticion.frecuencia !== 'none' ? { frequency: input.repeticion.frecuencia, interval: input.repeticion.intervalo, count: input.repeticion.ocurrencias || undefined } : undefined,
  });
}

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = 400;
    this.code = 'VALIDATION_ERROR';
  }
}

module.exports = {
  ALLOWED_REMINDERS,
  CATEGORIES,
  ValidationError,
  addMinutesToLocalDateTime,
  isValidDate,
  isValidTime,
  normalizeAiEvent,
  validateEvent,
};
