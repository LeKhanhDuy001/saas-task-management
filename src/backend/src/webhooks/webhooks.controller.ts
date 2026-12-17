import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { WebhooksService } from './webhooks.service.js';
import { WebhookResponseDto } from './dto/webhook-response.dto.js';

@ApiTags('Webhooks')
@Controller('api/v1/webhooks')
export class WebhooksController {
  constructor(
    private readonly webhooksService:
      WebhooksService,
  ) {}

  @Post('stripe')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Receive Stripe webhook events',
  })
  @ApiHeader({
    name: 'Stripe-Signature',
    required: true,
    description: 'Stripe webhook signature',
  })
  @ApiOkResponse({type: WebhookResponseDto,})

  handleStripeWebhook(
    @Req()
    request: {rawBody?: Buffer;},
    @Headers('stripe-signature')
    signature?: string,

  ): Promise<WebhookResponseDto> {

    if (!signature) {
      throw new BadRequestException('Missing Stripe-Signature header',);
    }

    const rawBody = request.rawBody;

    if (
      !Buffer.isBuffer(rawBody) ||
      rawBody.length === 0
    ) {
      throw new BadRequestException('Missing raw request body',);
    }

    return this.webhooksService
      .handleStripeWebhook(
        rawBody,
        signature,
      );
  }
}