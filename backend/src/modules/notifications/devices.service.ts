import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { Actor } from '../../common/types/authenticated-user';
import { SessionsEnded, SessionsService } from '../sessions/sessions.service';
import { DeviceResponse, RegisterDeviceDto } from './dto/device.dto';
import { Device } from './schemas/device.schema';

type DeviceLean = Device & { _id: Types.ObjectId };

/**
 * Devices that receive push notifications, per signed-in session. A device is
 * forgotten as soon as its session ends (sign-out, sign-out everywhere, a revoked
 * session); devices of sessions that simply expired are cleaned up on the next send.
 */
@Injectable()
export class DevicesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DevicesService.name);
  private subscription?: Subscription;

  constructor(
    @InjectModel(Device.name) private readonly devices: Model<Device>,
    private readonly sessions: SessionsService,
  ) {}

  onModuleInit(): void {
    this.subscription = this.sessions.ended$.subscribe((ended) => {
      this.forgetSessions(ended).catch((error: unknown) =>
        this.logger.error(
          'Could not remove signed-out devices',
          error as Error,
        ),
      );
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /** Removes the devices of sessions that just ended. */
  async forgetSessions(ended: SessionsEnded): Promise<void> {
    if ('sessionIds' in ended) {
      await this.devices.deleteMany({
        session: { $in: ended.sessionIds.map((id) => new Types.ObjectId(id)) },
      });
      return;
    }
    await this.devices.deleteMany({
      user: new Types.ObjectId(ended.userId),
      ...(ended.exceptSessionId
        ? { session: { $ne: new Types.ObjectId(ended.exceptSessionId) } }
        : {}),
    });
  }

  /** Registers (or moves to this account and session) a device token. */
  async register(
    actor: Actor,
    dto: RegisterDeviceDto,
  ): Promise<DeviceResponse> {
    const now = new Date();
    const device = await this.devices
      .findOneAndUpdate(
        { token: dto.token },
        {
          $set: {
            user: new Types.ObjectId(actor.id),
            session: new Types.ObjectId(actor.sessionId),
            platform: dto.platform,
            lastSeenAt: now,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      )
      .lean<DeviceLean>();
    return this.toResponse(device, actor);
  }

  async unregister(actor: Actor, token: string): Promise<void> {
    await this.devices.deleteOne({
      token,
      user: new Types.ObjectId(actor.id),
    });
  }

  /** This account's devices that are still signed in (signed-out ones are removed). */
  async list(actor: Actor): Promise<DeviceResponse[]> {
    const rows = await this.signedIn(new Types.ObjectId(actor.id));
    return rows
      .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
      .slice(0, 50)
      .map((d) => this.toResponse(d, actor));
  }

  /** The tokens of a user's devices whose session is still signed in. */
  async activeTokens(userId: Types.ObjectId): Promise<string[]> {
    return (await this.signedIn(userId)).map((d) => d.token);
  }

  /**
   * A user's devices whose session is still active. Devices of signed-out, expired or
   * revoked sessions get no pushes and are deleted here, so they don't pile up.
   */
  private async signedIn(userId: Types.ObjectId): Promise<DeviceLean[]> {
    const devices = await this.devices
      .find({ user: userId })
      .lean<DeviceLean[]>();
    if (!devices.length) return [];
    const active = new Set(
      (await this.sessions.listActiveForUser(userId.toString())).map((s) =>
        s._id.toString(),
      ),
    );
    const [live, stale] = [
      devices.filter((d) => active.has(d.session.toString())),
      devices.filter((d) => !active.has(d.session.toString())),
    ];
    if (stale.length)
      await this.devices.deleteMany({
        _id: { $in: stale.map((d) => d._id) },
        // Unless it was registered again meanwhile (by a live session or someone else).
        user: userId,
        session: { $nin: [...active].map((id) => new Types.ObjectId(id)) },
      });
    return live;
  }

  /** Forgets a token FCM reported as dead. */
  async forget(token: string): Promise<void> {
    await this.devices.deleteOne({ token });
  }

  private toResponse(d: DeviceLean, actor: Actor): DeviceResponse {
    return {
      id: d._id.toString(),
      platform: d.platform,
      tokenEnding: d.token.slice(-6),
      current: d.session.toString() === actor.sessionId,
      lastSeenAt: d.lastSeenAt,
      createdAt: d.createdAt,
    };
  }
}
