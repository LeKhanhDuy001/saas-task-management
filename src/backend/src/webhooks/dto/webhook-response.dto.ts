import { ApiProperty } from '@nestjs/swagger';

export class WebhookResponseDto {
  @ApiProperty({
    example: true,
    description: 'Webhook event received successfully',
  })
  received!: boolean;
}