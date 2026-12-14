import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../prisma/prisma.service.js';
import { getJwtSecret } from '../auth-secrets.js';

type AccessClaims = {
  sub: string;
  email: string;
  type: 'access';
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: getJwtSecret('JWT_ACCESS_SECRET'),
    });
  }

  async validate(payload: AccessClaims) {
    if (payload.type !== 'access' || !payload.sub) {
      throw new UnauthorizedException();
    }
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, isVerified: true },
    });
    if (!user?.isVerified) {
      throw new UnauthorizedException();
    }
    return { id: user.id, email: user.email, isVerified: user.isVerified };
  }
}
