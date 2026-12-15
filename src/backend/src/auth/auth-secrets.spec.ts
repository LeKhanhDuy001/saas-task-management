import { getJwtSecret } from './auth-secrets.js';

describe('getJwtSecret', () => {
  it('uses development fallback secrets only in development', () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousAccess = process.env.JWT_ACCESS_SECRET;
    process.env.NODE_ENV = 'development';
    delete process.env.JWT_ACCESS_SECRET;

    try {
      expect(getJwtSecret('JWT_ACCESS_SECRET').length).toBeGreaterThanOrEqual(32);
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousAccess === undefined) delete process.env.JWT_ACCESS_SECRET;
      else process.env.JWT_ACCESS_SECRET = previousAccess;
    }
  });

  it('requires a configured secret outside development', () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousAccess = process.env.JWT_ACCESS_SECRET;
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_ACCESS_SECRET;

    try {
      expect(() => getJwtSecret('JWT_ACCESS_SECRET')).toThrow(
        'JWT_ACCESS_SECRET must be configured',
      );
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousAccess === undefined) delete process.env.JWT_ACCESS_SECRET;
      else process.env.JWT_ACCESS_SECRET = previousAccess;
    }
  });
});
