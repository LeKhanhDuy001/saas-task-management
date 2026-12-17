import { Injectable, UnauthorizedException,} from '@nestjs/common';
import type { CanActivate, } from '@nestjs/common';

@Injectable()
export class SubscriptionAuthPendingGuard implements CanActivate
{
  canActivate(): boolean {
    throw new UnauthorizedException(
      'Subscription API chưa tích hợp JWT Authentication',
    );
  }
}
