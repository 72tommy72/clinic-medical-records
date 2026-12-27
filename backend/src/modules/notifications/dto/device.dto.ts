import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { DEVICE_PLATFORMS } from '../schemas/device.schema';
import type { DevicePlatform } from '../schemas/device.schema';

export class RegisterDeviceDto {
  /** The FCM registration token from the app. */
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  token!: string;

  @IsIn(DEVICE_PLATFORMS)
  platform!: DevicePlatform;
}

export class DeviceTokenQueryDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  token!: string;
}

export class DeviceResponse {
  id!: string;
  platform!: DevicePlatform;
  /** The last characters of the token, to tell devices apart. */
  tokenEnding!: string;
  /** Registered by the session making this request. */
  current!: boolean;
  lastSeenAt!: Date;
  createdAt!: Date;
}
