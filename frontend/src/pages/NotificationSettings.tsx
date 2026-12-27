import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import type { User } from '../lib/types';

function Toggle({
  checked,
  onChange,
  label,
  hint,
  icon,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint: string;
  icon: string;
  disabled?: boolean;
}) {
  return (
    <div className={`flex items-start gap-3 py-3 ${disabled ? 'opacity-60' : ''}`}>
      <div className="w-9 h-9 rounded-lg bg-secondary-container/40 text-primary-container flex items-center justify-center shrink-0">
        <span className="material-symbols-outlined text-[18px]">{icon}</span>
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-body-md text-body-md font-medium text-on-surface">{label}</p>
        <p className="font-caption text-caption text-on-surface-variant">{hint}</p>
      </div>
      <button
        aria-checked={checked}
        aria-label={label}
        className={`shrink-0 mt-1 w-11 h-6 rounded-full transition-colors relative ${
          checked ? 'bg-primary-container' : 'bg-surface-container-high'
        } ${disabled ? 'cursor-not-allowed' : ''}`}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        role="switch"
        type="button"
      >
        <span
          className="absolute top-0.5 w-5 h-5 rounded-full bg-surface-container-lowest shadow-sm transition-all"
          style={{ insetInlineStart: checked ? 22 : 2 }}
        ></span>
      </button>
    </div>
  );
}

export default function NotificationSettings() {
  const { user, clinic } = useSession();
  const navigate = useNavigate();
  const { t } = useI18n();
  const [form, setForm] = useState<User | null>(user);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setForm(user);
  }, [user]);

  if (!form) {
    return (
      <AppShell>
        <Spinner label={t('notifs.loading')} />
      </AppShell>
    );
  }

  async function save(patch: Partial<User>) {
    setError(null);
    setForm((current) => (current ? { ...current, ...patch } : current));
    try {
      const updated = await api.patch<User>('/users/me', patch);
      setForm(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('notifs.saveError'));
      setForm(user);
    } finally {
      /* nothing to reset */
    }
  }

  const whatsappOn = clinic?.messaging.whatsapp ?? false;

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center justify-between lg:h-20 lg:px-8 xl:px-10">
          <div className="flex items-center gap-2 min-w-0">
            <button
              aria-label={t('common.back')}
              className="w-11 h-11 -ms-3 flex items-center justify-center rounded-full text-on-surface"
              onClick={() => navigate(-1)}
              type="button"
            >
              <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
            </button>
            <div className="min-w-0">
              <p className="font-caption text-[11px] text-on-surface-variant">{t('notifs.eyebrow')}</p>
              <h1 className="font-title-md text-title-md text-on-surface truncate">{t('notifs.title')}</h1>
            </div>
          </div>
          <Link className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shrink-0" to="/account">
            <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
          </Link>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        <div className="flex w-full flex-col gap-space-md pb-6 pt-space-sm lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
          <div className="flex items-start gap-2 rounded-xl bg-secondary-container/30 p-space-sm lg:col-span-12">
            <span className="material-symbols-outlined text-primary text-[18px] mt-0.5">verified_user</span>
            <p className="font-caption text-caption text-on-surface-variant">
              {t('notifs.intro')}
            </p>
          </div>

          {error && (
            <div className="lg:col-span-12">
              <ErrorNote message={error} />
            </div>
          )}
          {saved && (
            <div className="flex items-center gap-2 rounded-lg bg-secondary-container/40 px-3 py-2 text-primary-container lg:col-span-12">
              <span className="material-symbols-outlined text-[16px]">check_circle</span>
              <p className="font-caption text-caption">{t('notifs.saved')}</p>
            </div>
          )}

          <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] px-space-md divide-y divide-outline-variant/40 lg:col-span-7">
            <Toggle
              checked={form.smsNotifications}
              hint={t('notifs.smsHint')}
              icon="chat_bubble_outline"
              label={t('notifs.smsLabel')}
              onChange={(value) => save({ smsNotifications: value })}
            />
            <div className="py-3 pl-12">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px] text-on-surface-variant">sms</span>
                  <span className="font-body-md text-body-md text-on-surface">SMS</span>
                  {form.phoneChannel !== 'whatsapp' && (
                    <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
                  )}
                </div>
                <div className={`flex items-center gap-2 ${whatsappOn ? '' : 'opacity-40'}`}>
                  <span className="material-symbols-outlined text-[18px] text-on-surface-variant">forum</span>
                  <span className="font-body-md text-body-md text-on-surface">{t('notifs.whatsapp')}</span>
                  {form.phoneChannel === 'whatsapp' && whatsappOn && (
                    <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
                  )}
                </div>
              </div>
              <p className="font-caption text-caption text-on-surface-variant mt-1">
                <span className="ltr-value">{form.phone ?? t('notifs.noPhone')}</span>
                {whatsappOn
                  ? t('notifs.waFallback')
                  : t('notifs.smsOnly')}
              </p>
            </div>
            <Toggle
              checked={form.pushNotifications}
              hint={t('notifs.pushHint')}
              icon="notifications_active"
              label={t('notifs.pushLabel')}
              onChange={(value) => save({ pushNotifications: value })}
            />
            <Toggle
              checked={form.appointmentReminders}
              hint={t('notifs.reminderHint')}
              icon="alarm"
              label={t('notifs.reminderLabel')}
              onChange={(value) => save({ appointmentReminders: value })}
            />
          </section>

          <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] px-space-md py-3 lg:col-span-5">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-surface-container-high text-on-surface-variant flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[18px]">mark_email_read</span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="font-body-md text-body-md font-medium text-on-surface">{t('notifs.emailTitle')}</p>
                  <span className="material-symbols-outlined text-[14px] text-on-surface-variant">lock</span>
                </div>
                <p className="font-caption text-caption text-on-surface-variant truncate">{form.email}</p>
                <p className="font-caption text-caption text-on-surface-variant mt-1">
                  {t('notifs.emailNote')}
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-xl bg-surface-container-low p-space-md lg:col-span-12">
            <div className="flex items-center gap-2 pb-space-xs">
              <span className="material-symbols-outlined text-primary text-[18px]">checklist</span>
              <h2 className="font-body-md text-body-md font-semibold text-on-surface">{t('notifs.whatYouGet')}</h2>
            </div>
            <div className="lg:grid lg:grid-cols-2 lg:gap-x-8 xl:grid-cols-3">
            {[
              t('notifs.item1'),
              t('notifs.item2'),
              t('notifs.item3'),
              t('notifs.item4'),
              t('notifs.item5'),
              t('notifs.item6'),
            ].map((item) => (
              <div className="flex items-center gap-2 py-1" key={item}>
                <span className="material-symbols-outlined text-[16px] text-primary-container">check</span>
                <span className="font-caption text-caption text-on-surface-variant">{item}</span>
              </div>
            ))}
            </div>
          </section>
        </div>
      </main>
      <BottomNav />
    </AppShell>
  );
}
