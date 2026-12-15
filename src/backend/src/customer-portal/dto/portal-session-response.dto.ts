import { ApiProperty } from '@nestjs/swagger';

export class PortalSessionResponseDto {
  @ApiProperty({ description: 'Short-lived Stripe portal URL; do not log or persist it' })
  portalUrl!: string;
}
