import { ApiProperty } from '@nestjs/swagger';
import type { CurrentUser } from '@relayops/shared';

export class UserDto implements CurrentUser {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'email' }) email!: string;
  @ApiProperty() name!: string;
}
