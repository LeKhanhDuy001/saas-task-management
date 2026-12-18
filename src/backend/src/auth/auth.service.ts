import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthMailerService } from './auth-mailer.service.js';
import { getJwtSecret } from './auth-secrets.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { ResetPasswordDto } from './dto/reset-password.dto.js';

const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;
const EMAIL_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

type JwtClaims = {
  sub: string;
  email: string;
  type: 'access' | 'refresh';
  jti?: string;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly mailer: AuthMailerService,
  ) {
    getJwtSecret('JWT_ACCESS_SECRET');
    getJwtSecret('JWT_REFRESH_SECRET');
  }

  // BR01-BR03: normalize email, hash passwords, and require email verification.
  async register(input: RegisterDto) {
    const email = normalizeEmail(input.email);
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await this.prisma.user
      .create({
        data: {
          email,
          passwordHash,
          fullName: input.fullName.trim(),
        },
        select: { id: true, email: true, isVerified: true },
      })
      .catch((error: unknown) => {
        if (isUniqueConstraintError(error)) {
          throw new ConflictException('Email is already registered');
        }
        throw error;
      });

    const token = randomBytes(32).toString('hex');
    await this.prisma.authToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        purpose: 'email_verification',
        expiresAt: new Date(Date.now() + EMAIL_TOKEN_TTL_MS),
      },
    });
    await this.mailer.sendVerification(user.email, token);
    return user;
  }

  // BR05: refuse login until credentials are valid and the account is verified.
  async login(input: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: normalizeEmail(input.email) },
    });
    const validPassword =
      user !== null && (await bcrypt.compare(input.password, user.passwordHash));

    if (!user || !validPassword) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (!user.isVerified) {
      throw new UnauthorizedException('Verify your email before signing in');
    }

    const tokens = await this.issueTokens(user.id, user.email);
    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        isVerified: user.isVerified,
      },
    };
  }

  // BR07: rotate the persisted refresh-token hash atomically to prevent replay.
  async refresh(refreshToken: string) {
    const claims = await this.verifyRefreshToken(refreshToken);
    const tokenHash = hashToken(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    if (
      !stored ||
      stored.revokedAt ||
      stored.expiresAt <= new Date() ||
      stored.userId !== claims.sub ||
      !stored.user.isVerified
    ) {
      throw new UnauthorizedException('Refresh token is invalid or expired');
    }

    const replacement = await this.createTokenPair(
      stored.user.id,
      stored.user.email,
    );
    await this.prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) {
        throw new UnauthorizedException('Refresh token has already been used');
      }
      await tx.refreshToken.create({
        data: {
          userId: stored.user.id,
          tokenHash: replacement.refreshTokenHash,
          expiresAt: replacement.refreshExpiresAt,
        },
      });
    });

    return {
      accessToken: replacement.accessToken,
      refreshToken: replacement.refreshToken,
    };
  }

  // BR07: revoke the caller's refresh session; access JWTs expire after 15 minutes.
  async logoutBrowser(refreshToken: string): Promise<void> {
    const claims = await this.verifyRefreshToken(refreshToken);
    await this.logout(claims.sub, refreshToken);
  }

  async logout(userId: string, refreshToken: string): Promise<void> {
    const claims = await this.verifyRefreshToken(refreshToken);
    if (claims.sub !== userId) {
      throw new UnauthorizedException('Refresh token does not belong to user');
    }
    await this.prisma.refreshToken.updateMany({
      where: {
        userId,
        tokenHash: hashToken(refreshToken),
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  }

  // BR03-BR04: consume a time-limited verification token once.
  async verifyEmail(token: string): Promise<{ verified: true }> {
    const authToken = await this.findUsableAuthToken(token, 'email_verification');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.authToken.updateMany({
        where: { id: authToken.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) {
        throw new UnauthorizedException('Verification token is invalid or expired');
      }
      await tx.user.update({
        where: { id: authToken.userId },
        data: { isVerified: true },
      });
      await tx.authToken.updateMany({
        where: {
          userId: authToken.userId,
          purpose: 'email_verification',
          usedAt: null,
          id: { not: authToken.id },
        },
        data: { usedAt: now },
      });
    });
    return { verified: true };
  }

  // BR03-BR04: allow an unverified account to request a fresh, one-time link.
  async resendVerification(emailInput: string): Promise<{ accepted: true }> {
    const email = normalizeEmail(emailInput);
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, isVerified: true },
    });

    if (user && !user.isVerified) {
      const token = randomBytes(32).toString('hex');
      await this.prisma.$transaction([
        this.prisma.authToken.updateMany({
          where: {
            userId: user.id,
            purpose: 'email_verification',
            usedAt: null,
          },
          data: { usedAt: new Date() },
        }),
        this.prisma.authToken.create({
          data: {
            userId: user.id,
            tokenHash: hashToken(token),
            purpose: 'email_verification',
            expiresAt: new Date(Date.now() + EMAIL_TOKEN_TTL_MS),
          },
        }),
      ]);
      await this.mailer.sendVerification(user.email, token);
    }

    return { accepted: true };
  }

  // BR06: use a generic response to avoid account enumeration; store only token hashes.
  async requestPasswordReset(emailInput: string): Promise<{ accepted: true }> {
    const email = normalizeEmail(emailInput);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user?.isVerified) {
      const token = randomBytes(32).toString('hex');
      await this.prisma.$transaction([
        this.prisma.authToken.updateMany({
          where: { userId: user.id, purpose: 'password_reset', usedAt: null },
          data: { usedAt: new Date() },
        }),
        this.prisma.authToken.create({
          data: {
            userId: user.id,
            tokenHash: hashToken(token),
            purpose: 'password_reset',
            expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
          },
        }),
      ]);
      await this.mailer.sendPasswordReset(user.email, token);
    }
    return { accepted: true };
  }

  // BR06-BR07: consume one reset token and revoke every refresh session.
  async resetPassword(input: ResetPasswordDto): Promise<{ reset: true }> {
    const authToken = await this.findUsableAuthToken(input.token, 'password_reset');
    const now = new Date();
    const passwordHash = await bcrypt.hash(input.password, 12);
    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.authToken.updateMany({
        where: { id: authToken.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) {
        throw new UnauthorizedException('Reset token is invalid or expired');
      }
      await tx.user.update({
        where: { id: authToken.userId },
        data: { passwordHash },
      });
      await tx.refreshToken.updateMany({
        where: { userId: authToken.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.authToken.updateMany({
        where: {
          userId: authToken.userId,
          purpose: 'password_reset',
          usedAt: null,
          id: { not: authToken.id },
        },
        data: { usedAt: now },
      });
    });
    return { reset: true };
  }

  private async issueTokens(userId: string, email: string) {
    const pair = await this.createTokenPair(userId, email);
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: pair.refreshTokenHash,
        expiresAt: pair.refreshExpiresAt,
      },
    });
    return {
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
    };
  }

  private async createTokenPair(userId: string, email: string) {
    const refreshId = randomUUID();
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(
        { sub: userId, email, type: 'access' } satisfies JwtClaims,
        {
          secret: getJwtSecret('JWT_ACCESS_SECRET'),
          expiresIn: ACCESS_TTL_SECONDS,
        },
      ),
      this.jwt.signAsync(
        { sub: userId, email, type: 'refresh', jti: refreshId } satisfies JwtClaims,
        {
          secret: getJwtSecret('JWT_REFRESH_SECRET'),
          expiresIn: REFRESH_TTL_SECONDS,
        },
      ),
    ]);
    return {
      accessToken,
      refreshToken,
      refreshTokenHash: hashToken(refreshToken),
      refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
    };
  }

  private async verifyRefreshToken(token: string): Promise<JwtClaims> {
    try {
      const claims = await this.jwt.verifyAsync<JwtClaims>(token, {
        secret: getJwtSecret('JWT_REFRESH_SECRET'),
      });
      if (claims.type !== 'refresh' || !claims.sub || !claims.jti) {
        throw new UnauthorizedException('Invalid refresh token');
      }
      return claims;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Refresh token is invalid or expired');
    }
  }

  private async findUsableAuthToken(token: string, purpose: string) {
    const authToken = await this.prisma.authToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (
      !authToken ||
      authToken.purpose !== purpose ||
      authToken.usedAt ||
      authToken.expiresAt <= new Date()
    ) {
      throw new UnauthorizedException('Token is invalid or expired');
    }
    return authToken;
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}
