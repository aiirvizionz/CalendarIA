export function showToast(message, type = 'info') {
  const region = document.getElementById('toastRegion');
  if (!region) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : ''}`;
  toast.textContent = message;
  region.appendChild(toast);
  window.setTimeout(() => toast.remove(), 5200);
}

export function errorMessage(error) {
  return error?.requestId ? `${error.message} · ID ${error.requestId}` : (error?.message || 'Ocurrió un error inesperado');
}
