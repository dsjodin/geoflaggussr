async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Fel från servern (${res.status})`);
  return data;
}

export const api = {
  map: () => request('GET', '/api/map'),
  leaderboard: (limit = 20) => request('GET', `/api/leaderboard?limit=${limit}`),
  newGame: () => request('POST', '/api/games'),
  flagUrl: (gameId, index) => `/api/games/${gameId}/flags/${index}`,
  answer: (gameId, click) => request('POST', `/api/games/${gameId}/answer`, click ?? {}),
  saveScore: (gameId, name) => request('POST', `/api/games/${gameId}/score`, { name }),
};
