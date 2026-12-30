async function fetchJson(url, signal) {
  const res = await fetch(url, { cache: 'no-store', credentials: 'same-origin', signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

export const boxpulseApi = {
  getOverview: (signal) => fetchJson('/api/v1/overview', signal),
  getPackages: (refresh = false, signal) =>
    fetchJson(refresh ? '/api/v1/packages?refresh=1' : '/api/v1/packages', signal),
};
