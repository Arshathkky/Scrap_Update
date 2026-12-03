export function isBcryptHash(value) {
  return typeof value === 'string' && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value);
}

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32 || secret === 'scrap_management_secret_key_2026') {
    throw new Error('Set JWT_SECRET to a unique random value of at least 32 characters');
  }
  return secret;
}

export function getInitialAdmin() {
  const email = process.env.INITIAL_ADMIN_EMAIL?.trim();
  const password = process.env.INITIAL_ADMIN_PASSWORD;

  if (!email && !password) return null;
  if (!email || !password || password.length < 16) {
    throw new Error('Set INITIAL_ADMIN_EMAIL and a unique INITIAL_ADMIN_PASSWORD of at least 16 characters');
  }

  return { email: email.toLowerCase(), password };
}
