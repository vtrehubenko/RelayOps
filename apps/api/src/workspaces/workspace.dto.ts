import { ApiProperty } from '@nestjs/swagger';
import type { WorkspaceRole, WorkspaceSummary } from '@relayops/shared';

export class WorkspaceDto implements WorkspaceSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() slug!: string;
  @ApiProperty({ enum: ['OWNER', 'MEMBER'] }) role!: WorkspaceRole;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}
