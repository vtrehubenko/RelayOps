import { ApiProperty } from '@nestjs/swagger';
import type {
  DeliveryStatus,
  DeliveryErrorCode,
  DeliverySummary,
  DeliveryAttemptSummary,
} from '@relayops/shared';
class DeliverySummaryDto implements DeliverySummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) eventId!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) payloadPurgedAt!:
    string | null;
  @ApiProperty({ format: 'uuid' }) destinationId!: string;
  @ApiProperty() destinationName!: string;
  @ApiProperty() url!: string;
  @ApiProperty({
    enum: [
      'PENDING',
      'PROCESSING',
      'SUCCEEDED',
      'FAILED',
      'RETRY_SCHEDULED',
      'DEAD_LETTERED',
      'CANCELLED',
    ],
  })
  status!: DeliveryStatus;
  @ApiProperty() attemptCount!: number;
  @ApiProperty() maxAttempts!: number;
  @ApiProperty() cycleAttempts!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) nextAttemptAt!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, nullable: true }) startedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) finishedAt!: string | null;
}
class AttemptDto implements DeliveryAttemptSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() number!: number;
  @ApiProperty() manual!: boolean;
  @ApiProperty() startedAt!: string;
  @ApiProperty({ type: String, nullable: true }) finishedAt!: string | null;
  @ApiProperty({ type: Number, nullable: true }) statusCode!: number | null;
  @ApiProperty({ type: Number, nullable: true }) durationMs!: number | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'HTTP_ERROR, TIMEOUT, NETWORK_ERROR, TLS_ERROR, BLOCKED_DESTINATION, INACTIVE_TARGET or INTERRUPTED',
  })
  errorCode!: DeliveryErrorCode | null;
  @ApiProperty({ type: Boolean, nullable: true }) retryable!: boolean | null;
}
export class DeliveryActivityDto {
  @ApiProperty({ type: [DeliverySummaryDto] }) items!: DeliverySummaryDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}
export class DeliveryPageDto extends DeliveryActivityDto {
  @ApiProperty() deliveryEnabled!: boolean;
}
export class DeliveryDetailsDto extends DeliverySummaryDto {
  @ApiProperty({ type: [AttemptDto] }) attempts!: AttemptDto[];
  @ApiProperty() attemptsTruncated!: boolean;
}
