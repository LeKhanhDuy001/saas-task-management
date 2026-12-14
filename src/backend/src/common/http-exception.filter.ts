import {
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import type { Response } from 'express';

const ERROR_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE_ENTITY',
};

@Catch(HttpException)
export class HttpExceptionFilter implements ExceptionFilter<HttpException> {
  catch(exception: HttpException, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const status = exception.getStatus();
    const body = exception.getResponse();
    const responseMessage =
      typeof body === 'object' && body !== null && 'message' in body
        ? body.message
        : body;
    const message = Array.isArray(responseMessage)
      ? responseMessage.join('; ')
      : typeof responseMessage === 'string'
        ? responseMessage
        : exception.message;

    // Keep Nest validation and authorization errors in the shared API contract shape.
    response.status(status).json({
      code: ERROR_CODES[status] ?? 'HTTP_ERROR',
      message: message ?? exception.message,
      details: null,
    });
  }
}
