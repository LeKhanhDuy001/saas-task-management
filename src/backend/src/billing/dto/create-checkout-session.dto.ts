import { IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateCheckoutSessionDto {
  @ApiProperty({
    description: 'ID của gói dịch vụ cần đăng ký',
    format: 'uuid',
  })
  @IsUUID()
  planId!: string;
}