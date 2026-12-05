// One serializer for the original and custom-category manual submit paths.
const byId = (id) => document.getElementById(id);

export function manualEventOptions() {
  const allDay = byId('manualAllDay')?.checked === true;
  const frequency = byId('manualFrequency')?.value || '';
  const count = byId('manualCount')?.value || '';
  return {
    ...(allDay ? { allDay: true, time: '' } : { durationMinutes: Number(byId('manualDuration')?.value ?? 60) }),
    location: byId('manualLocation')?.value.trim() || '',
    description: byId('manualDescription')?.value.trim() || '',
    ...(frequency ? { recurrence: { frequency, interval: Number(byId('manualInterval')?.value), ...(count ? { count: Number(count) } : {}) } } : {}),
  };
}

export function bindManualEventOptions({ selectedReminders, setSelectedReminders, refreshReminderControls }) {
  const allDay = byId('manualAllDay');
  const frequency = byId('manualFrequency');
  if (!allDay || !frequency) return;
  const sync = () => {
    byId('manualTimeField').classList.toggle('is-hidden', allDay.checked);
    byId('manualDurationField').classList.toggle('is-hidden', allDay.checked);
    byId('manualTime').disabled = allDay.checked;
    byId('manualDuration').disabled = allDay.checked;
    byId('manualRecurrenceFields').classList.toggle('is-hidden', !frequency.value);
  };
  allDay.addEventListener('change', sync);
  frequency.addEventListener('change', sync);
  byId('manualAddReminder').addEventListener('click', () => {
    const amount = byId('manualReminderAmount');
    const status = byId('manualReminderStatus');
    const minutes = Number(amount.value) * Number(byId('manualReminderUnit').value);
    if (amount.value === '' || !Number.isInteger(Number(amount.value)) || !Number.isInteger(minutes) || minutes < 0 || minutes > 40320) {
      status.textContent = 'El aviso debe estar entre 0 minutos y 4 semanas.';
      return;
    }
    const values = [...new Set([...selectedReminders('manual'), minutes])];
    if (values.length > 5) {
      status.textContent = 'Puedes seleccionar hasta 5 avisos.';
      return;
    }
    setSelectedReminders('manual', values);
    refreshReminderControls?.();
    status.textContent = 'Aviso añadido a la selección.';
    amount.value = '';
  });
  sync();
}

export function resetManualEventOptions() {
  byId('manualAllDay').checked = false;
  byId('manualAllDay').dispatchEvent(new Event('change'));
  byId('manualDuration').value = '60';
  byId('manualFrequency').value = '';
  byId('manualFrequency').dispatchEvent(new Event('change'));
  byId('manualInterval').value = '1';
  byId('manualCount').value = '';
  byId('manualLocation').value = '';
  byId('manualDescription').value = '';
  byId('manualReminderStatus').textContent = '';
  byId('manualEventOptions').open = false;
}
