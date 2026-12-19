import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  CookieOptions,
  Request,
  Response,
} from 'express';
import {
  AuthService,
  REFRESH_TTL_SECONDS,
} from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';

const COOKIE_NAME = 'taskflow.browser.refresh';
const COOKIE_PATH = '/api/v1/auth/browser';

@Controller('api/v1/auth/browser')
export class BrowserAuthController {
  constructor(
    private readonly authService: AuthService,
  ) {}

  private requireOrigin(request: Request): string {
    const origin = request.headers.origin;

    const configured =
      process.env.AUTH_BROWSER_ORIGINS ??
      process.env.APP_WEB_URL ??
      (process.env.NODE_ENV === 'production'
        ? ''
        : 'http://localhost:5173,http://127.0.0.1:5173');

    const allowed = configured
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);

    if (!origin || !allowed.includes(origin)) {
      throw new ForbiddenException('Invalid browser origin');
    }

    let url: URL;

    try {
      url = new URL(origin);
    } catch {
      throw new ForbiddenException('Invalid browser origin');
    }

    const loopback =
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1';

    if (
      url.origin !== origin ||
      (
        url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && loopback)
      )
    ) {
      throw new ForbiddenException('HTTPS is required');
    }

    return origin;
  }

  private cookieOptions(origin: string): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: origin.startsWith('https:'),
      path: COOKIE_PATH,
    };
  }

  private readRefreshCookie(request: Request): string | undefined {
    const values = (request.headers.cookie ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.startsWith(COOKIE_NAME + '='))
      .map((part) => part.slice(COOKIE_NAME.length + 1));

    if (values.length !== 1) {
      return undefined;
    }

    const token = values[0];

    // Only accept the expected JWT format.
    // The AuthService verifies its signature and expiry.
    if (
      token.length > 4096 ||
      !/^[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$/.test(token)
    ) {
      return undefined;
    }

    return token;
  }

  private setRefreshCookie(
    response: Response,
    origin: string,
    refreshToken: string,
  ): void {
    response.cookie(COOKIE_NAME, refreshToken, {
      ...this.cookieOptions(origin),
      maxAge: REFRESH_TTL_SECONDS * 1000,
    });
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const origin = this.requireOrigin(request);

    response.setHeader('Cache-Control', 'no-store');

    const result = await this.authService.login(body);

    this.setRefreshCookie(
      response,
      origin,
      result.refreshToken,
    );

    return {
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const origin = this.requireOrigin(request);

    response.setHeader('Cache-Control', 'no-store');

    const refreshToken = this.readRefreshCookie(request);

    if (!refreshToken) {
      throw new UnauthorizedException('No browser session');
    }

    const tokens = await this.authService.refresh(
      refreshToken,
    );

    this.setRefreshCookie(
      response,
      origin,
      tokens.refreshToken,
    );

    return {
      accessToken: tokens.accessToken,
    };
  }

  @Post('logout')
  @HttpCode(200)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const origin = this.requireOrigin(request);

    response.setHeader('Cache-Control', 'no-store');

    const refreshToken = this.readRefreshCookie(request);

    if (refreshToken) {
      try {
        await this.authService.logoutBrowser(
          refreshToken,
        );
      } catch (error) {
        // An expired or invalid session can still be cleared.
        // Unexpected database or server errors must propagate.
        if (!(error instanceof UnauthorizedException)) {
          throw error;
        }
      }
    }

    response.clearCookie(
      COOKIE_NAME,
      this.cookieOptions(origin),
    );

    return { loggedOut: true };
  }
}
