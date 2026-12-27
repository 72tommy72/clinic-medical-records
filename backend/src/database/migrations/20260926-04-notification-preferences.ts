import type { mongo } from 'mongoose';

type Db = mongo.Db;
import type { Migration } from './index';

/**
 * New account fields: the language of emails and texts (the clinic's
 * DEFAULT_LANGUAGE for existing accounts), text-message notifications (on) and the
 * two-factor flag (off).
 */
export const m20260926_04_notificationPreferences: Migration = {
  id: '20260926-04-notification-preferences',
  description:
    'users: language (clinic default), smsNotifications (true), twoFactorEnabled (false)',
  async up(db: Db): Promise<void> {
    const language = process.env.DEFAULT_LANGUAGE === 'ar' ? 'ar' : 'en';
    const users = db.collection('users');
    await users.updateMany(
      { language: { $exists: false } },
      { $set: { language } },
    );
    await users.updateMany(
      { smsNotifications: { $exists: false } },
      { $set: { smsNotifications: true } },
    );
    await users.updateMany(
      { twoFactorEnabled: { $exists: false } },
      { $set: { twoFactorEnabled: false } },
    );
  },
};
