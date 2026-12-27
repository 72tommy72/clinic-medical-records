import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ALL_ROLES } from '../../common/constants/role.enum';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Actor } from '../../common/types/authenticated-user';
import { DevicesService } from './devices.service';
import {
  DeviceResponse,
  DeviceTokenQueryDto,
  RegisterDeviceDto,
} from './dto/device.dto';

/**
 * The app registers its FCM token after sign-in, and removes it on sign-out. A
 * device only receives notifications while the session that registered it is active.
 */
@ApiTags('Account')
@ApiBearerAuth()
@Roles(...ALL_ROLES)
@Controller('users/me/devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get()
  list(@CurrentUser() actor: Actor): Promise<DeviceResponse[]> {
    return this.devices.list(actor);
  }

  @Post()
  register(
    @CurrentUser() actor: Actor,
    @Body() dto: RegisterDeviceDto,
  ): Promise<DeviceResponse> {
    return this.devices.register(actor, dto);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  unregister(
    @CurrentUser() actor: Actor,
    @Query() query: DeviceTokenQueryDto,
  ): Promise<void> {
    return this.devices.unregister(actor, query.token);
  }
}
