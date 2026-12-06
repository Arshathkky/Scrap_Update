const rawApiUrl = (import.meta.env.VITE_API_URL?.trim() || 'https://scrap-update.onrender.com').replace(/\/$/, '');
const configuredApiUrl = rawApiUrl.endsWith('/api') ? rawApiUrl : `${rawApiUrl}/api`;

export const API_BASE_URL = import.meta.env.DEV
  ? '/api'
  : configuredApiUrl;
