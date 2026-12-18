import {
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  BrowserAuthController,
} from './browser-auth.controller.js';
import { AuthService } from './auth.service.js';

describe('BrowserAuthController', () => {
  let app: INestApplication<App>;

  const origin = 'http://localhost:5173';
  const httpsOrigin = 'https://taskflow.example.test';
  const baseUrl = '/api/v1/auth/browser';
  const cookieName = 'taskflow.browser.refresh';

  const refreshToken = 'header.payload.signature';
  const nextRefreshToken = 'header.next.signature';

  const accessToken = 'mock-access-token';
  const nextAccessToken = 'mock-next-access-token';

  const credentials = {
    email: 'owner@example.com',
    password: 'test-password',
  };

  const user = {
    id: 'user-id',
    email: 'owner@example.com',
    fullName: 'Test Owner',
    isVerified: true,
  };

  const authService = {
    login: vi.fn(),
    refresh: vi.fn(),
    logoutBrowser: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    vi.stubEnv(
      'AUTH_BROWSER_ORIGINS',
      `${origin},${httpsOrigin}`,
    );

    authService.login.mockResolvedValue({
      accessToken,
      refreshToken,
      user,
    });

    authService.refresh.mockResolvedValue({
      accessToken: nextAccessToken,
      refreshToken: nextRefreshToken,
    });

    authService.logoutBrowser.mockResolvedValue(
      undefined,
    );

    const module = await Test.createTestingModule({
      controllers: [BrowserAuthController],
      providers: [
        {
          provide: AuthService,
          useValue: authService,
        },
      ],
    }).compile();

    app = module.createNestApplication();

    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );

    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it('sets an HttpOnly refresh cookie on login', async () => {
    const response = await request(app.getHttpServer())
      .post(`${baseUrl}/login`)
      .set('Origin', origin)
      .send(credentials)
      .expect(200);

    const cookie = String(
      response.headers['set-cookie'],
    );

    expect(cookie).toContain(
      `${cookieName}=${refreshToken}`,
    );

    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=2592000');
    expect(cookie).toContain(
      'Path=/api/v1/auth/browser',
    );

    expect(response.headers['cache-control'])
      .toBe('no-store');

    expect(response.body).toEqual({
      accessToken,
      user,
    });

    expect(response.body)
      .not.toHaveProperty('refreshToken');
  });

  it('enables Secure cookies for HTTPS origins', async () => {
    const response = await request(app.getHttpServer())
      .post(`${baseUrl}/login`)
      .set('Origin', httpsOrigin)
      .send(credentials)
      .expect(200);

    expect(String(response.headers['set-cookie']))
      .toContain('; Secure');
  });

  it('rejects untrusted origins', async () => {
    await request(app.getHttpServer())
      .post(`${baseUrl}/login`)
      .set('Origin', 'https://untrusted.example.test')
      .send(credentials)
      .expect(403);

    expect(authService.login)
      .not.toHaveBeenCalled();
  });

  it('rejects requests without an Origin', async () => {
    await request(app.getHttpServer())
      .post(`${baseUrl}/refresh`)
      .expect(403);

    expect(authService.refresh)
      .not.toHaveBeenCalled();
  });

  it('refreshes the session and rotates its cookie', async () => {
    const response = await request(app.getHttpServer())
      .post(`${baseUrl}/refresh`)
      .set('Origin', origin)
      .set('Cookie', `${cookieName}=${refreshToken}`)
      .expect(200);

    expect(authService.refresh)
      .toHaveBeenCalledWith(refreshToken);

    expect(String(response.headers['set-cookie']))
      .toContain(
        `${cookieName}=${nextRefreshToken}`,
      );

    expect(response.body).toEqual({
      accessToken: nextAccessToken,
    });

    expect(response.body)
      .not.toHaveProperty('refreshToken');
  });

  it('rejects refresh requests without a cookie', async () => {
    await request(app.getHttpServer())
      .post(`${baseUrl}/refresh`)
      .set('Origin', origin)
      .expect(401);

    expect(authService.refresh)
      .not.toHaveBeenCalled();
  });

  it('rejects malformed refresh cookies', async () => {
    await request(app.getHttpServer())
      .post(`${baseUrl}/refresh`)
      .set('Origin', origin)
      .set('Cookie', `${cookieName}=invalid`)
      .expect(401);

    expect(authService.refresh)
      .not.toHaveBeenCalled();
  });

  it('rejects expired refresh sessions', async () => {
    authService.refresh.mockRejectedValue(
      new UnauthorizedException('Expired session'),
    );

    await request(app.getHttpServer())
      .post(`${baseUrl}/refresh`)
      .set('Origin', origin)
      .set('Cookie', `${cookieName}=${refreshToken}`)
      .expect(401);
  });

  it('revokes the refresh session and clears the cookie', async () => {
    const response = await request(app.getHttpServer())
      .post(`${baseUrl}/logout`)
      .set('Origin', origin)
      .set('Cookie', `${cookieName}=${refreshToken}`)
      .expect(200);

    expect(authService.logoutBrowser)
      .toHaveBeenCalledWith(refreshToken);

    expect(String(response.headers['set-cookie']))
      .toContain(`${cookieName}=;`);

    expect(response.body).toEqual({
      loggedOut: true,
    });
  });

  it('clears cookies for expired logout sessions', async () => {
    authService.logoutBrowser.mockRejectedValue(
      new UnauthorizedException('Expired session'),
    );

    const response = await request(app.getHttpServer())
      .post(`${baseUrl}/logout`)
      .set('Origin', origin)
      .set('Cookie', `${cookieName}=${refreshToken}`)
      .expect(200);

    expect(String(response.headers['set-cookie']))
      .toContain(`${cookieName}=;`);
  });
});
