import { Types } from 'mongoose';
import { Language, type User } from './schemas/user.schema';
import { UserResponse } from './dto/user.response';

export type UserLean = Omit<
  User,
  'passwordHash' | 'emailConfirmation' | 'passwordReset' | 'twoFactor'
> & {
  _id: Types.ObjectId;
};

export function toDateOnly(value: Date | null | undefined): string | null {
  return value ? new Date(value).toISOString().slice(0, 10) : null;
}

export function toUserResponse(user: UserLean): UserResponse {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email ?? null,
    role: user.role,
    isConfirmed: user.isConfirmed,
    isBlocked: user.isBlocked,
    phone: user.phone ?? null,
    address: user.address ?? null,
    gender: user.gender ?? null,
    dateOfBirth: toDateOnly(user.dateOfBirth),
    appointmentReminders: user.appointmentReminders ?? true,
    smsNotifications: user.smsNotifications ?? true,
    phoneChannel: user.phoneChannel ?? null,
    pushNotifications: user.pushNotifications ?? true,
    scheduleAlerts: user.scheduleAlerts ?? true,
    language: user.language ?? Language.English,
    twoFactorEnabled: user.twoFactorEnabled ?? false,
    lastLoginAt: user.lastLoginAt ?? null,
    branchId: user.branch?.toString() ?? null,
    createdAt: user.createdAt,
  };
}
