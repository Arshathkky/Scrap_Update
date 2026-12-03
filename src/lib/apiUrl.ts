const configuredApiUrl = import.meta.env.VITE_API_URL?.trim() || 'http://localhost:5000/api';

export const API_BASE_URL = import.meta.env.DEV
  ? '/api'
  : configuredApiUrl.replace(/\/$/, '');
