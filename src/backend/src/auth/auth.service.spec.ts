import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { JwtService } from '@nestjs/jwt';
import type { AuthMailerService } from './auth-mailer.service.js';

process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-that-is-at-least-32-characters';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret-that-is-at-least-32-characters';

describe('AuthService', () => {
  const prisma = {
    user: {
      create: vi.fn(),
      findUnique: vi.fn(),
    },
    authToken: {
      create: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    refreshToken: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  const jwt = { signAsync: vi.fn() };
  const mailer = {
    sendVerification: vi.fn(),
    sendPasswordReset: vi.fn(),
    sendWorkspaceInvitation: vi.fn(),
  };
  const service = new AuthService(
    prisma as unknown as PrismaService,
    jwt as unknown as JwtService,
    mailer as unknown as AuthMailerService,
  );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('normalizes email and stores a bcrypt hash at registration', async () => {
    prisma.user.create.mockImplementation(async ({ data }) => ({
      id: 'user-id',
      email: data.email,
      isVerified: false,
    }));

    await service.register({
      email: '  Person@Example.com ',
      password: 'a-strong-password',
      fullName: 'Test Person',
    });

    const userData = prisma.user.create.mock.calls[0][0].data;
    expect(userData.email).toBe('person@example.com');
    expect(userData.passwordHash).not.toBe('a-strong-password');
    await expect(
      bcrypt.compare('a-strong-password', userData.passwordHash),
    ).resolves.toBe(true);
    expect(prisma.authToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-id',
          purpose: 'email_verification',
        }),
      }),
    );
    expect(mailer.sendVerification).toHaveBeenCalledWith(
      'person@example.com',
      expect.any(String),
    );
  });

  it('does not issue a login session for an unverified account', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-id',
      email: 'person@example.com',
      passwordHash: await bcrypt.hash('a-strong-password', 4),
      fullName: 'Test Person',
      isVerified: false,
    });

    await expect(
      service.login({ email: 'person@example.com', password: 'a-strong-password' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('creates a one-hour reset token and sends it to a verified account', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-id',
      email: 'person@example.com',
      isVerified: true,
    });

    prisma.$transaction.mockResolvedValue([]);

    await expect(
      service.requestPasswordReset(' Person@Example.com '),
    ).resolves.toEqual({ accepted: true });

    expect(prisma.authToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-id',
          purpose: 'password_reset',
          usedAt: null,
        }),
      }),
    );
    expect(prisma.authToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-id',
          purpose: 'password_reset',
          tokenHash: expect.any(String),
          expiresAt: expect.any(Date),
        }),
      }),
    );
    expect(mailer.sendPasswordReset).toHaveBeenCalledWith(
      'person@example.com',
      expect.any(String),
    );
  });

  it('resends a fresh verification link to an unverified account', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-id',
      email: 'person@example.com',
      isVerified: false,
    });
    prisma.$transaction.mockResolvedValue([]);

    await expect(
      service.resendVerification(' Person@Example.com '),
    ).resolves.toEqual({ accepted: true });

    expect(prisma.authToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-id',
          purpose: 'email_verification',
          usedAt: null,
        }),
      }),
    );
    expect(mailer.sendVerification).toHaveBeenCalledWith(
      'person@example.com',
      expect.any(String),
    );
  });

  it('consumes an email verification token and marks the matching user verified', async () => {
    prisma.authToken.findUnique.mockResolvedValue({
      id: 'auth-token-id',
      userId: 'user-id',
      purpose: 'email_verification',
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
    });
    const tx = {
      authToken: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      user: { update: vi.fn() },
    };
    prisma.$transaction.mockImplementation((callback) => callback(tx));

    await expect(service.verifyEmail('a'.repeat(64))).resolves.toEqual({
      verified: true,
    });
    expect(tx.authToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'auth-token-id', usedAt: null }),
      }),
    );
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'user-id' },
      data: { isVerified: true },
    });
  });

  it('uses a password reset token once and revokes refresh sessions', async () => {
    prisma.authToken.findUnique.mockResolvedValue({
      id: 'reset-token-id',
      userId: 'user-id',
      purpose: 'password_reset',
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
    });
    const tx = {
      authToken: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        update: vi.fn(),
      },
      refreshToken: {
        updateMany: vi.fn(),
      },
    };
    prisma.$transaction.mockImplementation((callback) => callback(tx));

    await expect(
      service.resetPassword({
        token: 'r'.repeat(64),
        password: 'a-new-strong-password',
      }),
    ).resolves.toEqual({ reset: true });

    expect(tx.authToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'reset-token-id',
          usedAt: null,
        }),
      }),
    );
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'user-id' },
      data: {
        passwordHash: expect.any(String),
      },
    });
    expect(tx.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-id', revokedAt: null },
      }),
    );
  });
});
