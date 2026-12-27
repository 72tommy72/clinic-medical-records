import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, PersonAvatar, AppShell } from '../components/ui';
import { api } from '../lib/api';
import { useFormatters, useI18n } from '../lib/i18n';
import { useClinical } from '../lib/clinical-i18n';
import { useSession } from '../lib/session';
import type { User } from '../lib/types';

export default function Account() {
  const { user, patient, clinic, logout, reloadPatient } = useSession();
  const { locale, setLocale, t } = useI18n();
  const f = useFormatters();
  const { tr } = useClinical();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [address, setAddress] = useState(user?.address ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<number | null>(null);

  useEffect(() => {
    setName(user?.name ?? '');
    setPhone(user?.phone ?? '');
    setAddress(user?.address ?? '');
  }, [user]);

  useEffect(() => {
    api
      .get<{ id: string }[] | { data: { id: string }[] }>('/users/me/sessions')
      .then((res) => setSessions(Array.isArray(res) ? res.length : res.data.length))
      .catch(() => setSessions(null));
  }, []);

  async function saveProfile() {
    setSaving(true);
    setError(null);
    try {
      await api.patch<User>('/users/me', {
        name: name.trim() || undefined,
        phone: phone.trim() || undefined,
        address: address.trim() || undefined,
      });
      await reloadPatient();
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('acct.saveError'));
    } finally {
      setSaving(false);
    }
  }

  async function setLanguage(language: 'en' | 'ar') {
    try {
      setLocale(language);
      await api.patch<User>('/users/me', { language });
      await reloadPatient();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('acct.langError'));
    }
  }

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center gap-2 lg:h-20 lg:px-8 xl:px-10">
          <button
            aria-label={t('common.back')}
            className="w-11 h-11 -ms-3 flex items-center justify-center rounded-full text-on-surface"
            onClick={() => navigate(-1)}
            type="button"
          >
            <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
          </button>
          <h1 className="font-title-md text-title-md text-on-surface truncate">{t('acct.title')}</h1>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        <div className="flex w-full flex-col gap-space-md pb-6 pt-space-sm lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
          <div className="flex items-center gap-3 lg:col-span-12">
            <PersonAvatar
              person={{ id: patient?.id ?? user?.id, name: user?.name ?? '', gender: patient?.gender }}
              size={56}
            />
            <div className="min-w-0 flex-1">
              <p className="font-title-md text-title-md text-on-surface truncate">{tr(user?.name ?? '')}</p>
              <p className="font-caption text-caption text-on-surface-variant">
                {t('acct.patientId')} <span className="ltr-value">{patient?.medicalRecordNumber ?? '—'}</span>
              </p>
            </div>
            <button
              className="shrink-0 h-9 px-3 rounded-lg bg-surface-container-high text-on-surface font-caption-bold text-caption-bold flex items-center gap-1"
              onClick={() => setEditing((value) => !value)}
              type="button"
            >
              <span className="material-symbols-outlined text-[16px]">{editing ? 'close' : 'edit'}</span>
              {editing ? t('acct.cancelEdit') : t('acct.edit')}
            </button>
          </div>

          {error && (
            <div className="lg:col-span-12">
              <ErrorNote message={error} />
            </div>
          )}

          <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md space-y-space-sm lg:col-span-7 lg:row-span-2">
            <div className="flex items-center justify-between">
              <h2 className="font-body-md text-body-md font-semibold text-on-surface">{t('acct.personal')}</h2>
              {user?.isConfirmed && (
                <span className="inline-flex items-center gap-1 font-caption-bold text-[11px] text-primary-container">
                  <span className="material-symbols-outlined text-[14px]">verified_user</span>
                  {t('acct.verified')}
                </span>
              )}
            </div>

            {editing ? (
              <div className="space-y-2">
                <label className="block">
                  <span className="font-caption text-caption text-on-surface-variant">{t('acct.fullName')}</span>
                  <input
                    className="mt-1 w-full h-11 px-3 rounded-lg bg-surface-container-low font-body-md text-body-md outline-none"
                    onChange={(event) => setName(event.target.value)}
                    value={name}
                  />
                </label>
                <label className="block">
                  <span className="font-caption text-caption text-on-surface-variant">{t('acct.phone')}</span>
                  <input
                    className="mt-1 w-full h-11 px-3 rounded-lg bg-surface-container-low font-body-md text-body-md outline-none"
                    onChange={(event) => setPhone(event.target.value)}
                    value={phone}
                  />
                </label>
                <label className="block">
                  <span className="font-caption text-caption text-on-surface-variant">{t('acct.address')}</span>
                  <input
                    className="mt-1 w-full h-11 px-3 rounded-lg bg-surface-container-low font-body-md text-body-md outline-none"
                    onChange={(event) => setAddress(event.target.value)}
                    placeholder={t('acct.addressPlaceholder')}
                    value={address}
                  />
                </label>
                <button
                  className="w-full h-11 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center justify-center gap-2 disabled:opacity-60"
                  disabled={saving}
                  onClick={saveProfile}
                  type="button"
                >
                  <span className="material-symbols-outlined text-[18px]">save</span>
                  {saving ? t('acct.saving') : t('acct.save')}
                </button>
              </div>
            ) : (
              <div className="divide-y divide-outline-variant/40">
                {[
                  [t('acct.email'), user?.email ?? '—', t('acct.emailLocked'), true],
                  [t('acct.phone'), user?.phone ?? t('acct.notSet'), null, true],
                  [t('acct.address'), user?.address ?? t('acct.notSet'), null, false],
                  [
                    t('acct.gender'),
                    patient?.gender ? t(patient.gender === 'female' ? 'acct.female' : 'acct.male') : t('acct.notSet'),
                    null,
                    false,
                  ],
                  [t('acct.dob'), patient?.dateOfBirth ? f.date(patient.dateOfBirth, { day: '2-digit', month: 'short', year: 'numeric' }) : t('acct.notSet'), null, true],
                  [t('acct.bloodType'), patient?.bloodType ?? t('acct.notSet'), null, true],
                ].map(([label, value, hint, ltr]) => (
                  <div className="flex items-start justify-between gap-3 py-2" key={label as string}>
                    <div className="min-w-0">
                      <p className="font-caption text-caption text-on-surface-variant">{label}</p>
                      <p className="font-body-md text-body-md text-on-surface truncate">
                        <span className={ltr ? 'ltr-value' : undefined}>{value}</span>
                      </p>
                    </div>
                    {hint && <span className="shrink-0 font-caption text-[11px] text-on-surface-variant/70">{hint}</span>}
                  </div>
                ))}
              </div>
            )}

            <div className="pt-space-xs">
              <p className="font-caption text-caption text-on-surface-variant pb-1">{t('account.language')}</p>
              <div className="flex gap-space-sm">
                {(
                  [
                    ['en', 'English'],
                    ['ar', 'العربية'],
                  ] as const
                ).map(([code, label]) => (
                  <button
                    className={`h-9 px-4 rounded-lg font-label-md text-label-md ${
                      locale === code
                        ? 'bg-primary-container text-on-primary'
                        : 'bg-surface-container-high text-on-surface'
                    }`}
                    key={code}
                    onClick={() => setLanguage(code)}
                    type="button"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="font-caption text-caption text-on-surface-variant/70 pt-1">{t('account.languageNote')}</p>
            </div>
          </section>

          <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] px-space-md divide-y divide-outline-variant/40 lg:col-span-5">
            <Link className="flex items-center justify-between py-3" to="/account/notifications">
              <span className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant">notifications</span>
                {t('notifs.title')}
              </span>
              <span className="flex items-center gap-1 font-caption text-caption text-on-surface-variant">
                {[
                  user?.appointmentReminders ? t('acct.reminders') : null,
                  user?.smsNotifications ? 'SMS' : null,
                  user?.pushNotifications ? t('acct.push') : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || t('acct.allOff')}
                <span className="material-symbols-outlined text-[16px] flip-rtl">chevron_right</span>
              </span>
            </Link>
            <Link className="flex items-center justify-between py-3" to="/account/security">
              <span className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant">security</span>
                {t('acct.twoFactor')}
              </span>
              <span className="flex items-center gap-1 font-caption text-caption text-on-surface-variant">
                {user?.twoFactorEnabled ? t('acct.on') : t('acct.off')}
                <span className="material-symbols-outlined text-[16px] flip-rtl">chevron_right</span>
              </span>
            </Link>
            <Link className="flex items-center justify-between py-3" to="/account/security">
              <span className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant">devices</span>
                {t('acct.devices')}
              </span>
              <span className="flex items-center gap-1 font-caption text-caption text-on-surface-variant">
                {sessions === null ? '—' : t('acct.active', { count: String(sessions) })}
                <span className="material-symbols-outlined text-[16px] flip-rtl">chevron_right</span>
              </span>
            </Link>
          </section>

          <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] px-space-md divide-y divide-outline-variant/40 lg:col-span-5">
            <Link className="flex items-center justify-between py-3" to="/results">
              <span className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant">biotech</span>
                {t('acct.myResults')}
              </span>
              <span className="material-symbols-outlined text-[16px] text-on-surface-variant flip-rtl">chevron_right</span>
            </Link>
            <Link className="flex items-center justify-between py-3" to="/bills">
              <span className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant">receipt_long</span>
                {t('acct.myBills')}
              </span>
              <span className="material-symbols-outlined text-[16px] text-on-surface-variant flip-rtl">chevron_right</span>
            </Link>
            <Link className="flex items-center justify-between py-3" to="/records">
              <span className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant">download</span>
                {t('acct.downloadRecord')}
              </span>
              <span className="material-symbols-outlined text-[16px] text-on-surface-variant flip-rtl">chevron_right</span>
            </Link>
          </section>

          <button
            className="w-full h-11 rounded-lg bg-surface-container-high text-error font-label-md text-label-md flex items-center justify-center gap-2 lg:col-span-12 lg:mt-2"
            onClick={async () => {
              await logout();
              navigate('/sign-in', { replace: true });
            }}
            type="button"
          >
            <span className="material-symbols-outlined text-[18px]">logout</span>
            {t('acct.signOut')}
          </button>

          <p className="text-center font-caption text-caption text-on-surface-variant/70 lg:col-span-12">
            {t('acct.footerApp')}{' '}
            <span className="ltr-value">{clinic?.name ?? t('acct.clinic')}</span>
            {' · '}
            <span className="ltr-value">{import.meta.env.VITE_APP_VERSION ?? '0.1.0'}</span>
          </p>
        </div>
      </main>
      <BottomNav />
    </AppShell>
  );
}
