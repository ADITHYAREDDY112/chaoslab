// Thin fetch wrapper. Throws Error(message) using the API's { error } shape.
async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  // /orders returns 503 with a useful trace body, so hand that back instead of throwing.
  if (!res.ok && !(path === '/orders' && data.trace)) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  topology: () => request('/topology'),
  state: () => request('/state'),
  impact: (id) => request(`/impact/${id}`),
  inject: (service, type, value) => request('/faults', { method: 'POST', body: { service, type, value } }),
  recover: (faultId) => request(`/faults/${faultId}`, { method: 'DELETE' }),
  reset: () => request('/reset', { method: 'POST' }),
  order: () => request('/orders', { method: 'POST' }),
  incidents: () => request('/incidents'),
};
