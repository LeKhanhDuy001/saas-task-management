import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Controller('api/health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  @Get('db')
  async checkDatabase() {
    const result = await this.prisma.$queryRaw<
      Array<{ result: number }>
    >`SELECT 1::int AS result`;

    return {
      status: result[0]?.result === 1 ? 'ok' : 'error',
      database: 'connected',
      message: 'NestJS -> Prisma -> Neon PostgreSQL',
    };
  }
}
