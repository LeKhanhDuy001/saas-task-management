const DEVELOPMENT_SECRETS: Record<string, string> = {
  JWT_ACCESS_SECRET:
    'taskflow-local-access-secret-change-before-production',
  JWT_REFRESH_SECRET:
    'taskflow-local-refresh-secret-change-before-production',
};

export function getJwtSecret(name: 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET') {
  const configured = process.env[name];
  if (configured && configured.length >= 32) {
    return configured;
  }

  if (['development', 'test'].includes(process.env.NODE_ENV ?? '')) {
    return DEVELOPMENT_SECRETS[name];
  }

  throw new Error(`${name} must be configured with at least 32 characters`);
}
