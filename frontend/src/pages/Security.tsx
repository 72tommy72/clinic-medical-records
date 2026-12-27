import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useFormatters, useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';

type Session = {
  id: string;
  current: boolean;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
};


/** A short, readable device label: the raw user-agent string is too long for a row. */
function deviceLabel(ua: string | null): { browser: string; platform: string } | null {
  if (!ua) return null;
  const browser =
    /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari'
    : null;
  const platform =
    /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iOS/.test(ua) ? 'iOS'
    : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : null;
  if (!browser && !platform) return null;
  return { browser: browser ?? '', platform: platform ?? '' };
}

type SetupResponse = { secret: string; otpauthUri: string };
type RecoveryCodes = { recoveryCodes: string[] };

/** Password, two-factor and signed-in devices. Every action calls the API. */
export default function Security() {
  const navigate = useNavigate();
  const { user, reloadPatient } = useSession();
  const { t } = useI18n();
  const f = useFormatters();

  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [showAllDevices, setShowAllDevices] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [setup, setSetup] = useState<SetupResponse | null>(null);
  const [setupPassword, setSetupPassword] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [disableCode, setDisableCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');

  const twoFactorOn = user?.twoFactorEnabled ?? false;

  const loadSessions = () =>
    api
      .get<Session[] | { data: Session[] }>('/users/me/sessions')
      .then((res) => setSessions(Array.isArray(res) ? res : res.data))
      .catch((err) => setError(err instanceof Error ? err.message : t('sec.devicesError')));

  useEffect(() => {
    void loadSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function changePassword() {
    setError(null);
    setNote(null);
    if (newPassword !== confirmPassword) {
      setError(t('sec.passwordMismatch'));
      return;
    }
    setSavingPassword(true);
    try {
      await api.patch('/users/me/password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNote(t('sec.passwordChanged'));
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sec.passwordError'));
    } finally {
      setSavingPassword(false);
    }
  }

  async function startSetup() {
    setError(null);
    setNote(null);
    setTwoFactorBusy(true);
    try {
      const res = await api.post<SetupResponse>('/users/me/2fa/setup', { password: setupPassword });
      setSetup(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sec.twoFactorError'));
    } finally {
      setTwoFactorBusy(false);
    }
  }

  async function enableTwoFactor() {
    setError(null);
    setTwoFactorBusy(true);
    try {
      const res = await api.post<RecoveryCodes>('/users/me/2fa/enable', { code: code.trim() });
      setRecoveryCodes(res.recoveryCodes);
      setSetup(null);
      setCode('');
      setSetupPassword('');
      setNote(t('sec.twoFactorOn'));
      await reloadPatient();
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sec.twoFactorError'));
    } finally {
      setTwoFactorBusy(false);
    }
  }

  async function disableTwoFactor() {
    setError(null);
    setTwoFactorBusy(true);
    try {
      await api.post('/users/me/2fa/disable', { password: disablePassword, code: disableCode.trim() });
      setDisableCode('');
      setDisablePassword('');
      setRecoveryCodes(null);
      setNote(t('sec.twoFactorOff'));
      await reloadPatient();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sec.twoFactorError'));
    } finally {
      setTwoFactorBusy(false);
    }
  }

  async function newRecoveryCodes() {
    setError(null);
    setTwoFactorBusy(true);
    try {
      const res = await api.post<RecoveryCodes>('/users/me/2fa/recovery-codes', {
        password: disablePassword,
        code: disableCode.trim(),
      });
      setRecoveryCodes(res.recoveryCodes);
      setDisableCode('');
      setDisablePassword('');
      setNote(t('sec.codesReplaced'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sec.twoFactorError'));
    } finally {
      setTwoFactorBusy(false);
    }
  }


  /** Same device label and IP collapse into one row: test runs otherwise fill the list with clones. */
  const deviceGroups = useMemo(() => {
    if (!sessions) return [] as {
      key: string; label: string; ip: string | null; lastUsedAt: string; current: boolean; ids: string[];
    }[];
    const map = new Map<string, {
      key: string; label: string; ip: string | null; lastUsedAt: string; current: boolean; ids: string[];
    }>();
    for (const session of sessions) {
      const label = (() => {
        const d = deviceLabel(session.userAgent);
        if (!d) return t('sec.unknownDevice');
        return [d.browser, d.platform].filter(Boolean).join(' \u00b7 ');
      })();
      const key = `${label}|${session.ip ?? ''}`;
      const when = session.lastUsedAt ?? session.createdAt;
      const found = map.get(key);
      if (!found) {
        map.set(key, { key, label, ip: session.ip, lastUsedAt: when, current: session.current, ids: [session.id] });
      } else {
        found.ids.push(session.id);
        found.current = found.current || session.current;
        if (new Date(when) > new Date(found.lastUsedAt)) found.lastUsedAt = when;
      }
    }
    return [...map.values()].sort((a, b) => {
      if (a.current !== b.current) return a.current ? -1 : 1;
      return new Date(b.lastUsedAt).getTime() - new Date(a.lastUsedAt).getTime();
    });
  }, [sessions, t]);

  async function revokeGroup(ids: string[]) {
    setError(null);
    try {
      for (const id of ids) await api.delete(`/users/me/sessions/${id}`);
      setSessions((current) => (current ? current.filter((s) => !ids.includes(s.id)) : current));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sec.devicesError'));
    }
  }


  const input =
    'mt-1 w-full h-11 px-3 rounded-lg bg-surface-container-low font-body-md text-body-md outline-none';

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
          <h1 className="font-title-md text-title-md text-on-surface truncate">{t('sec.title')}</h1>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        <div className="flex w-full flex-col gap-space-md pb-6 pt-space-sm lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
          {error && (
            <div className="lg:col-span-12">
              <ErrorNote message={error} />
            </div>
          )}
          {note && (
            <div className="flex items-center gap-2 rounded-lg bg-secondary-container/40 px-3 py-2 text-primary-container lg:col-span-12">
              <span className="material-symbols-outlined text-[16px]">check_circle</span>
              <p className="font-caption text-caption">{note}</p>
            </div>
          )}

          <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md space-y-space-sm lg:col-span-7">
            <h2 className="font-body-md text-body-md font-semibold text-on-surface">{t('sec.passwordTitle')}</h2>
            <label className="block">
              <span className="font-caption text-caption text-on-surface-variant">{t('sec.currentPassword')}</span>
              <input
                autoComplete="current-password"
                className={input}
                onChange={(event) => setCurrentPassword(event.target.value)}
                type="password"
                value={currentPassword}
              />
            </label>
            <label className="block">
              <span className="font-caption text-caption text-on-surface-variant">{t('sec.newPassword')}</span>
              <input
                autoComplete="new-password"
                className={input}
                onChange={(event) => setNewPassword(event.target.value)}
                type="password"
                value={newPassword}
              />
            </label>
            <label className="block">
              <span className="font-caption text-caption text-on-surface-variant">{t('sec.confirmPassword')}</span>
              <input
                autoComplete="new-password"
                className={input}
                onChange={(event) => setConfirmPassword(event.target.value)}
                type="password"
                value={confirmPassword}
              />
            </label>
            <button
              className="w-full h-11 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center justify-center gap-2 disabled:opacity-60"
              disabled={savingPassword || !currentPassword || !newPassword}
              onClick={changePassword}
              type="button"
            >
              <span className="material-symbols-outlined text-[18px]">lock_reset</span>
              {savingPassword ? t('sec.saving') : t('sec.changePassword')}
            </button>
            <p className="font-caption text-caption text-on-surface-variant">{t('sec.passwordNote')}</p>
          </section>

          <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md space-y-space-sm lg:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="font-body-md text-body-md font-semibold text-on-surface">{t('sec.twoFactorTitle')}</h2>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-caption-bold text-[11px] ${
                  twoFactorOn
                    ? 'bg-secondary-container/60 text-primary-container'
                    : 'bg-surface-container-high text-on-surface-variant'
                }`}
              >
                <span className="material-symbols-outlined text-[13px]">{twoFactorOn ? 'check' : 'remove'}</span>
                {twoFactorOn ? t('acct.on') : t('acct.off')}
              </span>
            </div>
            <p className="font-caption text-caption text-on-surface-variant">{t('sec.twoFactorNote')}</p>

            {!twoFactorOn && !setup && (
              <>
                <label className="block">
                  <span className="font-caption text-caption text-on-surface-variant">{t('sec.passwordConfirmLabel')}</span>
                  <input
                    autoComplete="current-password"
                    className={input}
                    onChange={(event) => setSetupPassword(event.target.value)}
                    type="password"
                    value={setupPassword}
                  />
                </label>
                <button
                  className="w-full h-11 rounded-lg bg-surface-container-high text-on-surface font-label-md text-label-md flex items-center justify-center gap-2 disabled:opacity-60"
                  disabled={twoFactorBusy || !setupPassword}
                  onClick={startSetup}
                  type="button"
                >
                  <span className="material-symbols-outlined text-[18px]">shield_lock</span>
                  {t('sec.startSetup')}
                </button>
              </>
            )}

            {setup && (
              <>
                <p className="font-caption text-caption text-on-surface-variant">{t('sec.setupNote')}</p>
                <div className="rounded-lg bg-surface-container-low p-space-sm">
                  <p className="font-caption text-caption text-on-surface-variant">{t('sec.secret')}</p>
                  <p className="font-body-md text-body-md text-on-surface ltr-value break-all">{setup.secret}</p>
                  <p className="font-caption text-caption text-on-surface-variant mt-2">{t('sec.uri')}</p>
                  <p className="font-caption text-[11px] text-on-surface-variant ltr-value break-all">{setup.otpauthUri}</p>
                </div>
                <label className="block">
                  <span className="font-caption text-caption text-on-surface-variant">{t('sec.codeFromApp')}</span>
                  <input
                    className={`${input} ltr-value`}
                    inputMode="numeric"
                    onChange={(event) => setCode(event.target.value)}
                    placeholder="123456"
                    value={code}
                  />
                </label>
                <button
                  className="w-full h-11 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center justify-center gap-2 disabled:opacity-60"
                  disabled={twoFactorBusy || code.trim().length < 6}
                  onClick={enableTwoFactor}
                  type="button"
                >
                  <span className="material-symbols-outlined text-[18px]">verified_user</span>
                  {t('sec.enable')}
                </button>
              </>
            )}

            {twoFactorOn && (
              <>
                <label className="block">
                  <span className="font-caption text-caption text-on-surface-variant">{t('sec.passwordConfirmLabel')}</span>
                  <input
                    autoComplete="current-password"
                    className={input}
                    onChange={(event) => setDisablePassword(event.target.value)}
                    type="password"
                    value={disablePassword}
                  />
                </label>
                <label className="block">
                  <span className="font-caption text-caption text-on-surface-variant">{t('sec.codeOrRecovery')}</span>
                  <input
                    className={`${input} ltr-value`}
                    onChange={(event) => setDisableCode(event.target.value)}
                    value={disableCode}
                  />
                </label>
                <div className="flex gap-space-sm">
                  <button
                    className="flex-1 h-11 rounded-lg bg-surface-container-high text-on-surface font-label-md text-label-md disabled:opacity-60"
                    disabled={twoFactorBusy || !disablePassword || !disableCode}
                    onClick={newRecoveryCodes}
                    type="button"
                  >
                    {t('sec.newCodes')}
                  </button>
                  <button
                    className="flex-1 h-11 rounded-lg bg-error-container text-on-error-container font-label-md text-label-md disabled:opacity-60"
                    disabled={twoFactorBusy || !disablePassword || !disableCode}
                    onClick={disableTwoFactor}
                    type="button"
                  >
                    {t('sec.turnOff')}
                  </button>
                </div>
              </>
            )}

            {recoveryCodes && (
              <div className="rounded-lg bg-surface-container-low p-space-sm space-y-1">
                <p className="font-caption-bold text-caption-bold text-on-surface">{t('sec.codesTitle')}</p>
                <p className="font-caption text-caption text-on-surface-variant">{t('sec.codesNote')}</p>
                <div className="grid grid-cols-2 gap-1 pt-1">
                  {recoveryCodes.map((item) => (
                    <span className="font-body-md text-body-md text-on-surface ltr-value" key={item}>
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md space-y-space-sm lg:col-span-12">
            <h2 className="font-body-md text-body-md font-semibold text-on-surface">{t('sec.devicesTitle')}</h2>
            {!sessions && <Spinner label={t('sec.devicesLoading')} />}
            {deviceGroups
              .slice(0, showAllDevices ? deviceGroups.length : 5)
              .map((group) => (
                <div
                  className="flex items-start justify-between gap-3 py-2 border-b border-outline-variant/40 last:border-0"
                  key={group.key}
                >
                  <div className="min-w-0">
                    <p className="font-body-md text-body-md text-on-surface">{group.label}</p>
                    <p className="font-caption text-caption text-on-surface-variant">
                      {group.current ? t('sec.thisDevice') : (group.ip ?? '\u2014')}
                    </p>
                    <p className="font-caption text-caption text-on-surface-variant">
                      {t('sec.lastUsed', {
                        when: f.date(group.lastUsedAt, {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                      })}
                    </p>
                  </div>
                  {!group.current && (
                    <button
                      className="shrink-0 h-9 px-3 rounded-lg bg-surface-container-high text-on-surface font-caption-bold text-caption-bold"
                      onClick={() => revokeGroup(group.ids)}
                      type="button"
                    >
                      {t('sec.signOut')}
                    </button>
                  )}
                </div>
              ))}
            {deviceGroups.length > 5 && (
              <button
                className="h-9 w-full rounded-lg bg-surface-container-high text-on-surface font-caption-bold text-caption-bold"
                onClick={() => setShowAllDevices((value) => !value)}
                type="button"
              >
                {showAllDevices
                  ? t('sec.showLess')
                  : t('sec.showMore', { count: String(deviceGroups.length - 5) })}
              </button>
            )}
            {sessions && sessions.length === 0 && (
              <p className="font-caption text-caption text-on-surface-variant">{t('sec.noDevices')}</p>
            )}
          </section>

          <Link
            className="h-11 rounded-lg bg-surface-container-high text-on-surface font-label-md text-label-md flex items-center justify-center gap-2 lg:col-span-12 lg:w-fit lg:px-5"
            to="/account"
          >
            <span className="material-symbols-outlined text-[18px] flip-rtl">arrow_back</span>
            {t('sec.backToAccount')}
          </Link>
        </div>
      </main>
      <BottomNav />
    </AppShell>
  );
}
