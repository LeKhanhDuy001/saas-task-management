import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { databaseConfig } from './database-config.js';

describe('Database TLS configuration', () => {
  const url = 'postgresql://user:pass@db.example.invalid:5432/saas_task';
  let dir: string;
  let ca: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'taskflow-ca-test-'));
    ca = join(dir, 'ca.pem');
    writeFileSync(ca, 'test-ca');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('enables strict certificate validation with a supplied CA', () => {
    const config = databaseConfig({ NODE_ENV: 'production', DATABASE_URL: url, TASK_DB_CA_FILE: ca });
    expect(config.ssl).toEqual({ ca: 'test-ca', rejectUnauthorized: true });
    expect(config.max).toBe(10);
  });
  it('rejects missing CA and TLS overrides in a production URL', () => {
    expect(() => databaseConfig({ NODE_ENV: 'production', DATABASE_URL: url })).toThrow('TASK_DB_CA_FILE');
    expect(() => databaseConfig({ NODE_ENV: 'production', DATABASE_URL: url + '?sslmode=no-verify', TASK_DB_CA_FILE: ca })).toThrow('Remove SSL parameters');
  });
  it('leaves local connections compatible and allows explicit isolated smoke checks', () => {
    expect(databaseConfig({ NODE_ENV: 'development', DATABASE_URL: url }).ssl).toBeUndefined();
    expect(databaseConfig({ NODE_ENV: 'production', DATABASE_URL: url, TASK_DB_TLS_REQUIRED: 'false' }).ssl).toBeUndefined();
  });
});
