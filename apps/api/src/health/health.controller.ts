import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiProperty,
  ApiTags,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';
import { ReadinessService } from './readiness.service';
import type { HealthResponse } from '@relayops/shared';

class HealthResponseDto implements HealthResponse {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok';

  @ApiProperty({ enum: ['relayops-api'] })
  service!: 'relayops-api';

  @ApiProperty({ type: String, format: 'date-time' })
  timestamp!: string;
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly readiness: ReadinessService) {}

  @Get('ready')
  @ApiOkResponse({ description: 'Database schema and Redis are available.' })
  @ApiServiceUnavailableResponse({
    description: 'Service is draining or dependencies are unavailable.',
  })
  async ready() {
    if (!(await this.readiness.ready()))
      throw new ServiceUnavailableException('Service unavailable.');
    return { status: 'ready' };
  }

  @Get()
  @ApiOkResponse({
    description: 'API process is alive; dependency readiness is not checked.',
    type: HealthResponseDto,
  })
  getHealth(): HealthResponse {
    return { status: 'ok', service: 'relayops-api', timestamp: new Date().toISOString() };
  }
}
