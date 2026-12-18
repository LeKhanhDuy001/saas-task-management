import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthController } from './auth.controller.js';
import { BrowserAuthController } from './browser-auth.controller.js';
import { AuthMailerService } from './auth-mailer.service.js';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';

@Module({
  imports: [PrismaModule, PassportModule, JwtModule.register({})],
  controllers: [AuthController, BrowserAuthController],
  providers: [AuthService, AuthMailerService, JwtStrategy],
  exports: [AuthService, AuthMailerService, PassportModule],
})
export class AuthModule {}
