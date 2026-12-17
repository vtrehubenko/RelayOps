import { ApiProperty } from '@nestjs/swagger';
import type { EndpointSummary, DestinationSummary } from '@relayops/shared';

export class EndpointDto implements EndpointSummary {
  @ApiProperty({ enum: ['GENERIC', 'GITHUB', 'STRIPE'] }) provider!: EndpointSummary['provider'];
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) workspaceId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ description: 'POST webhook events here while the endpoint is active' })
  ingestionUrl!: string;
  @ApiProperty() isActive!: boolean;
  @ApiProperty() hasSigningSecret!: boolean;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}
export class DestinationDto implements DestinationSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) workspaceId!: string;
  @ApiProperty({ format: 'uuid' }) endpointId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ format: 'uri' }) url!: string;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}
