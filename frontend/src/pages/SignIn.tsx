import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { AppShell } from '../components/ui';
import { useI18n } from '../lib/i18n';
import { canOpen, homeForRole } from '../lib/roles';
import { useSession } from '../lib/session';

const DEMO_PASSWORD = 'Demo12345';

const DEMO_ACCOUNTS = {
  admin: 'admin@demo.local',
  doctor: 'doctor1@demo.local',
  patient: 'patient1@demo.local',
} as const;

export default function SignIn() {
  const { t } = useI18n();
  const { user, login, clinic } = useSession();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<{ title: string; detail: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) {
    // Staff land in their own workspace; patients land in their record. A visitor who was
    // bounced here from a page keeps that page only when their role may open it: a doctor
    // who was bounced from "/" must not be sent back into the patient portal.
    const requested = (location.state as { from?: string } | null)?.from;
    const home = requested && canOpen(user.role, requested) ? requested : homeForRole(user.role);
    return <Navigate to={home} replace />;
  }

  const phone = clinic?.branches.find((branch) => branch.phone)?.phone ?? null;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : t('signin.genericError');
      setError({
        title: err instanceof ApiError && err.status === 401 ? t('signin.invalid') : t('signin.failed'),
        detail: message,
      });
    } finally {
      setBusy(false);
    }
  }

  /**
   * The demo accounts are seeded by the API with one shared password. A visitor
   * looking at the project should not have to be told credentials to get in, so each
   * role gets a single button that signs in and lands on that role's home.
   */
  async function demoSignIn(demoEmail: string) {
    setError(null);
    setBusy(true);
    try {
      await login(demoEmail, DEMO_PASSWORD);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : t('signin.genericError');
      setError({ title: t('signin.failed'), detail: message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <main className="flex-1 flex flex-col relative w-full px-margin pt-safe pb-safe bg-surface lg:grid lg:grid-cols-2 lg:items-stretch lg:px-0 lg:pt-0 lg:pb-0">
      {/* Desktop: the brand stands beside the form instead of above it. */}
      <div className="relative hidden flex-col overflow-hidden bg-primary-container px-10 py-12 lg:flex">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-on-primary/15 text-on-primary">
            <span className="material-symbols-outlined text-[24px]">local_hospital</span>
          </span>
          <div>
            <p className="font-title-md text-title-md leading-none text-on-primary">MedRecords</p>
            <p className="font-caption text-caption text-on-primary/80">{t('signin.portalLabel')}</p>
          </div>
        </div>
        <div className="my-auto max-w-[460px] py-10">
          <h2 className="font-title-lg text-[38px] leading-[1.12] tracking-tight text-on-primary">{t('signin.title')}</h2>
          <p className="mt-3 max-w-[400px] font-body-lg text-body-lg text-on-primary/85">{t('signin.subtitle')}</p>
          <div className="mt-8 flex items-center gap-2.5 rounded-xl bg-on-primary/10 px-3 py-2.5">
            <span className="material-symbols-outlined text-[18px] text-on-primary">shield</span>
            <span className="font-caption text-caption text-on-primary/90">{t('signin.portalNote')}</span>
          </div>
        </div>
        {phone && (
          <p className="font-caption text-caption text-on-primary/70">
            {t('signin.help')}{' '}
            <a className="font-medium text-on-primary underline decoration-on-primary/40" href={`tel:${phone.replace(/\s+/g, '')}`}>
              {phone}
            </a>
          </p>
        )}
      </div>

      <div className="flex flex-col w-full pb-8 lg:mx-auto lg:max-w-[520px] lg:justify-center lg:px-10 lg:py-14">
        <div className="flex items-center gap-3 pt-4 pb-6 lg:hidden">
          <div className="w-11 h-11 rounded-xl overflow-hidden shadow-sm flex items-center justify-center bg-secondary-fixed">
            <img alt="MedRecords logo" className="w-full h-full object-cover" src="/images/medrecords-logo.svg" />
          </div>
          <div className="flex flex-col">
            <span className="font-title-md text-title-md text-on-surface tracking-tight leading-none">MedRecords</span>
            <span className="font-caption text-caption text-secondary font-medium tracking-wide">{t('signin.portalLabel')}</span>
          </div>
        </div>

        <div className="bg-surface-container-lowest rounded-xl shadow-sm p-6 mb-6">
          <div className="flex items-start justify-between mb-4">
            <div>
              <h1 className="font-title-lg text-title-lg text-on-surface font-semibold tracking-tight">{t('signin.title')}</h1>
              <p className="font-body-md text-body-md text-on-surface-variant mt-1">
                {t('signin.subtitle')}
              </p>
            </div>
            <div className="w-10 h-10 rounded-full bg-secondary-fixed flex items-center justify-center text-primary shrink-0">
              <span className="material-symbols-outlined text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>
                health_and_safety
              </span>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-3 bg-[#FEF2F2] rounded-lg p-3.5 mb-5 shadow-xs transition-all duration-300">
              <div className="w-6 h-6 rounded-full bg-[#FEE2E2] flex items-center justify-center shrink-0 text-error">
                <span className="material-symbols-outlined text-[16px]" style={{ fontVariationSettings: "'FILL' 1" }}>
                  error
                </span>
              </div>
              <div className="flex-1">
                <p className="font-caption-bold text-caption-bold text-error">{error.title}</p>
                <p className="font-caption text-caption text-[#991B1B]">{error.detail}</p>
              </div>
              <button
                aria-label={t('signin.dismiss')}
                className="text-error/70 hover:text-error p-1 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg"
                onClick={() => setError(null)}
                type="button"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
          )}

          <form className="space-y-4" onSubmit={onSubmit}>
            <div className="space-y-1.5">
              <label className="block font-label-md text-label-md text-on-surface font-medium" htmlFor="email">
                {t('signin.email')}
              </label>
              <div className="relative flex items-center bg-surface-container-low rounded-lg focus-within:bg-surface-container-lowest transition-colors">
                <span className="material-symbols-outlined absolute left-3.5 text-on-surface-variant/60 text-[20px]">
                  mail
                </span>
                <input
                  autoComplete="email"
                  className="w-full h-12 pl-11 pr-4 bg-transparent text-on-surface font-body-lg text-body-lg rounded-lg outline-none placeholder:text-on-surface-variant/40"
                  dir="ltr"
                  id="email"
                  name="email"
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="patient@example.com"
                  required
                  type="email"
                  value={email}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block font-label-md text-label-md text-on-surface font-medium" htmlFor="password">
                  {t('signin.password')}
                </label>
                <Link
                  className="font-caption-bold text-caption-bold text-primary min-h-[44px] flex items-center justify-end px-1 -me-1 hover:underline"
                  to="/forgot-password"
                >
                  {t('signin.forgot')}
                </Link>
              </div>
              <div className="relative flex items-center bg-surface-container-low rounded-lg focus-within:bg-surface-container-lowest transition-colors">
                <span className="material-symbols-outlined absolute left-3.5 text-on-surface-variant/60 text-[20px]">
                  lock
                </span>
                <input
                  autoComplete="current-password"
                  className="w-full h-12 pl-11 pr-12 bg-transparent text-on-surface font-body-lg text-body-lg rounded-lg outline-none placeholder:text-on-surface-variant/40"
                  dir="ltr"
                  id="password"
                  name="password"
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={t('signin.passwordPlaceholder')}
                  required
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                />
                <button
                  aria-label={t('signin.password')}
                  className="absolute right-0 h-12 w-12 flex items-center justify-center text-on-surface-variant/70 hover:text-primary transition-colors focus:outline-none"
                  onClick={() => setShowPassword((value) => !value)}
                  type="button"
                >
                  <span className="material-symbols-outlined text-[20px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1 pb-1">
              <label className="flex items-center gap-3 cursor-pointer group">
                <div className="relative flex items-center justify-center">
                  <input
                    checked={remember}
                    className="peer sr-only"
                    onChange={(event) => setRemember(event.target.checked)}
                    type="checkbox"
                  />
                  <div className="w-5 h-5 rounded bg-surface-container-high peer-checked:bg-primary-container transition-colors flex items-center justify-center shadow-xs">
                    <span
                      className={`material-symbols-outlined text-white text-[16px] transition-opacity ${
                        remember ? 'opacity-100' : 'opacity-0'
                      }`}
                    >
                      check
                    </span>
                  </div>
                </div>
                <span className="font-body-md text-body-md text-on-surface-variant group-hover:text-on-surface select-none">
                  {t('signin.remember')}
                </span>
              </label>
            </div>

            <div className="pt-2">
              <button
                className="w-full h-12 bg-primary-container text-on-primary font-label-md text-label-md font-semibold rounded-lg shadow-sm hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                disabled={busy}
                type="submit"
              >
                <span>{busy ? t('signin.submitting') : t('signin.submit')}</span>
                <span className="material-symbols-outlined text-[18px] flip-rtl">arrow_forward</span>
              </button>
            </div>
          </form>

          {/* One-click demo roles, so a visitor never has to be told credentials. */}
          <div className="mt-4 rounded-lg bg-surface-container-low p-3">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-primary">science</span>
              <span className="font-caption-bold text-caption-bold text-on-surface">{t('signin.demoTitle')}</span>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                { email: DEMO_ACCOUNTS.admin, label: t('signin.demoAdmin'), icon: 'admin_panel_settings' },
                { email: DEMO_ACCOUNTS.doctor, label: t('signin.demoDoctor'), icon: 'stethoscope' },
                { email: DEMO_ACCOUNTS.patient, label: t('signin.demoPatient'), icon: 'person' },
              ].map((account) => (
                <button
                  className="h-10 rounded-lg border border-outline-variant/70 bg-surface-container-lowest px-2 font-caption-bold text-caption-bold text-on-surface hover:bg-surface-container-high active:scale-[0.99] transition-all disabled:opacity-60 flex items-center justify-center gap-1.5"
                  disabled={busy}
                  key={account.email}
                  onClick={() => demoSignIn(account.email)}
                  type="button"
                >
                  <span className="material-symbols-outlined text-[16px] text-primary">{account.icon}</span>
                  <span className="truncate">{account.label}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 font-caption text-caption text-on-surface-variant/80 leading-snug">{t('signin.demoNote')}</p>
          </div>

          <div className="mt-6 pt-5 grid grid-cols-2 gap-3 bg-surface-container-low/60 rounded-xl p-3">
            <div className="flex items-center gap-2.5 p-1.5">
              <div className="w-7 h-7 rounded-lg bg-surface-container-lowest flex items-center justify-center text-primary shrink-0 shadow-xs">
                <span className="material-symbols-outlined text-[16px]">fingerprint</span>
              </div>
              <span className="font-caption text-caption text-on-surface-variant font-medium">{t('signin.twoFactorReady')}</span>
            </div>
            <div className="flex items-center gap-2.5 p-1.5">
              <div className="w-7 h-7 rounded-lg bg-surface-container-lowest flex items-center justify-center text-primary shrink-0 shadow-xs">
                <span className="material-symbols-outlined text-[16px]">verified_user</span>
              </div>
              <span className="font-caption text-caption text-on-surface-variant font-medium">{t('signin.audited')}</span>
            </div>
          </div>
        </div>

        <div className="bg-surface-container-lowest rounded-xl shadow-sm p-4 text-center mb-6">
          <p className="font-body-md text-body-md text-on-surface-variant">
            {t('signin.newPatient')}
            <Link
              className="font-caption-bold text-caption-bold text-primary hover:underline inline-flex items-center gap-0.5 ms-1"
              to="/register"
            >
              {t('signin.createAccount')}
              <span className="material-symbols-outlined text-[14px] flip-rtl">chevron_right</span>
            </Link>
          </p>
        </div>

        <div className="mt-auto px-4 text-center space-y-2 lg:hidden">
          <div className="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-full bg-surface-container-high text-on-surface-variant shadow-xs">
            <span className="material-symbols-outlined text-primary text-[15px]" style={{ fontVariationSettings: "'FILL' 1" }}>
              shield
            </span>
            <span className="font-caption text-caption font-medium">
              {t('signin.portalNote')}
            </span>
          </div>
          {phone && (
            <p className="font-caption text-caption text-on-surface-variant/70">
              {t('signin.help')}{' '}
              <a className="text-primary font-medium hover:underline" href={`tel:${phone.replace(/\s+/g, '')}`}>
                {phone}
              </a>
            </p>
          )}
        </div>
        </div>
      </main>
    </AppShell>
  );
}
