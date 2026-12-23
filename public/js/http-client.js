function timeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`El servidor devolvió una respuesta inválida (${response.status})`);
  }
}

export async function request(url, options = {}, csrfToken = '') {
  const method = String(options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  if (!headers.has('X-Time-Zone')) headers.set('X-Time-Zone', timeZone());
  if (options.body != null && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken);
  }

  const response = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: 'same-origin',
  });
  const payload = await readJson(response);

  if (!response.ok) {
    if (response.status === 401 && ['GOOGLE_AUTH_EXPIRED', 'AUTH_REQUIRED'].includes(payload?.error?.code)) {
      window.dispatchEvent(new CustomEvent('calendaria:session-expired'));
    }
    const error = new Error(payload?.error?.message || `La solicitud falló (${response.status})`);
    error.code = payload?.error?.code || 'REQUEST_FAILED';
    error.requestId = payload?.error?.requestId || '';
    error.status = response.status;
    throw error;
  }

  return payload;
}

