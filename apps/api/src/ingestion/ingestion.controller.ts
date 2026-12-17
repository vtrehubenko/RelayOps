import { Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiProperty,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { IngestionReceipt } from '@relayops/shared';
import { IngestionGuard, type IngestionRequest } from './ingestion.guard';
import { IngestionService } from './ingestion.service';

class ReceiptDto implements IngestionReceipt {
  @ApiProperty({ format: 'uuid' }) eventId!: string;
  @ApiProperty() duplicate!: boolean;
}
@ApiTags('ingestion')
@Controller('ingest')
export class IngestionController {
  constructor(private readonly ingestion: IngestionService) {}
  @Post(':publicId')
  @HttpCode(202)
  @UseGuards(IngestionGuard)
  @ApiOperation({ summary: 'Durably receive a webhook; 202 does not mean delivered' })
  @ApiParam({ name: 'publicId', schema: { type: 'string', pattern: '^[a-f0-9]{48}$' } })
  @ApiConsumes('application/json', 'text/plain', 'application/octet-stream')
  @ApiBody({
    schema: {
      type: 'string',
      format: 'binary',
      description:
        'Exact uncompressed bytes, maximum 262144 bytes. JSON media types require valid UTF-8 JSON.',
    },
  })
  @ApiHeader({
    name: 'X-Hub-Signature-256',
    required: false,
    description:
      'Required for GitHub and signed generic webhooks. Use sha256 followed by an equals sign and the HMAC-SHA256 hex digest.',
  })
  @ApiHeader({
    name: 'Stripe-Signature',
    required: false,
    description: 'Required for Stripe endpoints with a fresh timestamp and v1 signature.',
  })
  @ApiHeader({
    name: 'X-GitHub-Delivery',
    required: false,
    description: 'Required for GitHub endpoints. Identifies redeliveries.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      '1–128 letters, digits, dot, underscore, colon or hyphen. Repeated key and same body/media type returns original event.',
  })
  @ApiResponse({ status: 202, type: ReceiptDto })
  @ApiResponse({ status: 400, description: 'Invalid JSON, media type or idempotency key' })
  @ApiResponse({ status: 401, description: 'Signature missing or invalid' })
  @ApiResponse({ status: 404, description: 'Unknown or inactive endpoint' })
  @ApiResponse({ status: 409, description: 'Idempotency key reused for different content' })
  @ApiResponse({ status: 413, description: 'Body exceeds 256 KiB' })
  @ApiResponse({ status: 415, description: 'Compressed bodies are unsupported' })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded; Retry-After: 60' })
  @ApiResponse({
    status: 503,
    description: 'Storage, rate limiting or signature verification unavailable; retry later',
  })
  receive(@Req() req: IngestionRequest) {
    return this.ingestion.receive(
      req.webhookEndpoint,
      Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
      req.headers,
    );
  }
}
