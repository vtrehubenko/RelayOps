import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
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
  @Get()
  @ApiOkResponse({
    description: 'API process is alive; dependency readiness is not checked.',
    type: HealthResponseDto,
  })
  getHealth(): HealthResponse {
    return { status: 'ok', service: 'relayops-api', timestamp: new Date().toISOString() };
  }
}
