import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { GhostButton, PrimaryButton, Select } from '../../components/console';
import { errorText } from '../../lib/errors';

type Branch = { id: string; name: string; address: string; active: boolean };

type Window = { branchId: string; dayOfWeek: number; start: string; end: string };

type CreatedDoctor = { id: string; userId: string; name: string; email: string; specialization: string; inviteSent: boolean };

const DAY_INDEX = [0, 1, 2, 3, 4, 5, 6];

/** "HH:mm", 24-hour: the console shows every other time this way, in both languages. */
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Long weekday names for the clinic week, in the language on screen. */
function weekdayNames(locale: string): string[] {
  const format = new Intl.DateTimeFormat(locale, { weekday: 'long', numberingSystem: 'latn' });
  // 2026-01-04 is a Sunday, so dayOfWeek 0 maps to the first name.
  return DAY_INDEX.map((day) => format.format(new Date(Date.UTC(2026, 0, 4 + day))));
}

/**
 * The Add New Doctor drawer, from admin_doctor_directory_v2_2: identity, credential,
 * fee, and the weekly hours with the branch each window belongs to. It creates the
 * account and the invite through the API, then applies the hours to the new record.
 */
export function DoctorCreateDrawer({
  branches,
  specialities,
  canStoreLicence,
  canStoreSyndicate,
  onClose,
  onCreated,
}: {
  branches: Branch[];
  specialities: string[];
  /** True when the API this build talks to stores a licence number. */
  canStoreLicence: boolean;
  /** True when it stores a syndicate registration as well. */
  canStoreSyndicate: boolean;
  onClose: () => void;
  onCreated: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const f = useFormatters();
  const { tr } = useClinical();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [syndicateNumber, setSyndicateNumber] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [bio, setBio] = useState('');
  const [fee, setFee] = useState('');
  const [windows, setWindows] = useState<Window[]>([
    { branchId: branches[0]?.id ?? '', dayOfWeek: 0, start: '09:00', end: '17:00' },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const days = useMemo(() => weekdayNames(locale), [locale]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setWindow = (index: number, patch: Partial<Window>) =>
    setWindows((rows) => rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));

  const validate = (): string | null => {
    if (name.trim().length < 2) return t('adm.docNew.errName');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return t('adm.docNew.errEmail');
    if (!specialization) return t('adm.docNew.errSpecialty');
    if (fee.trim() && !/^\d+(\.\d{1,2})?$/.test(fee.trim())) return t('adm.docNew.errFee');
    for (const row of windows) {
      if (!TIME.test(row.start) || !TIME.test(row.end)) return t('adm.docNew.errTime');
      if (row.end <= row.start) return t('adm.docNew.errHours');
    }
    return null;
  };

  const submit = async () => {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await api.post<CreatedDoctor>('/admin/doctors', {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        specialization,
        bio: bio.trim() || undefined,
        licenseNumber: canStoreLicence && licenseNumber.trim() ? licenseNumber.trim() : undefined,
        syndicateNumber:
          canStoreSyndicate && syndicateNumber.trim() ? syndicateNumber.trim() : undefined,
        consultationFee: fee.trim() ? Math.round(Number(fee.trim()) * 100) : undefined,
      });
      // Hours are a second call: the create endpoint takes identity and fee, the doctor
      // record takes the weekly schedule.
      const schedule = windows
        .filter((row) => row.branchId)
        .map((row) => ({ dayOfWeek: row.dayOfWeek, start: row.start, end: row.end, branchId: row.branchId }));
      if (schedule.length > 0) {
        try {
          await api.patch(`/doctors/${created.id}`, { schedule });
        } catch (err) {
          onCreated(t('adm.docNew.createdHoursFailed'));
          setSaving(false);
          return;
        }
      }
      onCreated(created.inviteSent ? t('adm.docNew.created') : t('adm.docNew.createdNoInvite'));
    } catch (err) {
      setError(errorText(t, err, t('adm.apptAct.failed')));
      setSaving(false);
    }
  };

  const label = 'font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant';
  const input =
    'mt-1 h-10 w-full rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-3 font-body-md text-body-md text-on-surface outline-none focus:border-primary/60';

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button aria-label={t('adm.docNew.close')} className="absolute inset-0 bg-on-surface/35" onClick={onClose} type="button" />
      <aside className="relative flex h-full w-full max-w-[480px] flex-col border-s border-outline-variant/60 bg-surface-container-lowest shadow-[-8px_0_28px_rgba(19,27,46,0.16)]">
        <div className="flex items-start justify-between gap-3 border-b border-outline-variant/60 px-4 py-3.5">
          <div className="min-w-0">
            <p className="font-caption-bold text-[10px] uppercase tracking-[0.12em] text-on-surface-variant">{t('adm.docNew.overline')}</p>
            <p className="mt-0.5 font-title-md text-[16px] leading-6 font-semibold text-on-surface">{t('adm.docNew.title')}</p>
            <p className="mt-0.5 font-caption text-[11px] text-on-surface-variant">{t('adm.docNew.subtitle')}</p>
          </div>
          <button
            aria-label={t('adm.docNew.close')}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low"
            onClick={onClose}
            type="button"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
          <div className="flex items-start gap-2 rounded-xl bg-surface-container-low px-3 py-2.5">
            <span className="material-symbols-outlined text-[16px] text-primary">schedule</span>
            <p className="font-caption text-[11px] text-on-surface-variant">{t('adm.docNew.inviteNote')}</p>
          </div>

          <label className="block">
            <span className={label}>
              {t('adm.docNew.fullName')} <span className="text-error">*</span>
            </span>
            <input className={input} onChange={(event) => setName(event.target.value)} value={name} />
          </label>

          <label className="block">
            <span className={label}>
              {t('adm.docNew.email')} <span className="text-error">*</span>
            </span>
            <input className={`${input} ltr-value`} dir="ltr" onChange={(event) => setEmail(event.target.value)} type="email" value={email} />
          </label>

          <label className="block">
            <span className={label}>
              {t('adm.docNew.phone')} <span className="normal-case tracking-normal text-on-surface-variant/70">({t('adm.docNew.optional')})</span>
            </span>
            <input className={`${input} ltr-value`} dir="ltr" onChange={(event) => setPhone(event.target.value)} placeholder="+20 1XX XXXX XXXX" value={phone} />
          </label>

          {canStoreLicence && (
            <label className="block">
              <span className={label}>
                {t('adm.docNew.license')} <span className="normal-case tracking-normal text-on-surface-variant/70">({t('adm.docNew.optional')})</span>
              </span>
              <input
                className={`${input} ltr-value`}
                dir="ltr"
                onChange={(event) => setLicenseNumber(event.target.value)}
                placeholder="MRN-EG-00000"
                value={licenseNumber}
              />
            </label>
          )}

          {canStoreSyndicate && (
            <label className="block">
              <span className={label}>
                {t('adm.docSyndicate')}{' '}
                <span className="normal-case tracking-normal text-on-surface-variant/70">({t('adm.docNew.optional')})</span>
              </span>
              <input
                className={`${input} ltr-value`}
                dir="ltr"
                onChange={(event) => setSyndicateNumber(event.target.value)}
                placeholder="EG-000000"
                value={syndicateNumber}
              />
            </label>
          )}

          <label className="block">
            <span className={label}>
              {t('adm.docNew.specialty')} <span className="text-error">*</span>
            </span>
            <Select ariaLabel={t('adm.docNew.specialty')} className="mt-1 w-full" onChange={setSpecialization} value={specialization}>
              <option value="">{t('adm.docNew.specialtyPlaceholder')}</option>
              {specialities.map((item) => (
                <option key={item} value={item}>
                  {tr(item)}
                </option>
              ))}
            </Select>
          </label>

          <label className="block">
            <span className={label}>
              {t('adm.docNew.bio')} <span className="normal-case tracking-normal text-on-surface-variant/70">({t('adm.docNew.optional')})</span>
            </span>
            <textarea
              className="mt-1 h-20 w-full resize-none rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-3 py-2 font-body-md text-body-md text-on-surface outline-none focus:border-primary/60"
              maxLength={1000}
              onChange={(event) => setBio(event.target.value)}
              placeholder={t('adm.docNew.bioPlaceholder')}
              value={bio}
            />
          </label>

          <label className="block">
            <span className={label}>
              {t('adm.docNew.fee')} <span className="normal-case tracking-normal text-on-surface-variant/70">({t('adm.docNew.optional')})</span>
            </span>
            <div className="relative">
              <input
                className={`${input} pe-14 tabular-nums`}
                inputMode="decimal"
                onChange={(event) => setFee(event.target.value)}
                placeholder={f.number(500)}
                value={fee}
              />
              <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 font-caption-bold text-[11px] text-on-surface-variant">
                {t('adm.docNew.currency')}
              </span>
            </div>
            <p className="mt-1 font-caption text-[11px] text-on-surface-variant">{t('adm.docNew.feeHint')}</p>
          </label>

          <div className="rounded-xl border border-outline-variant/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className={label}>{t('adm.docNew.hours')}</span>
              <button
                className="inline-flex h-7 items-center gap-1 rounded-lg px-2 font-caption-bold text-[11px] text-primary hover:bg-surface-container-high"
                onClick={() => setWindows((rows) => [...rows, { ...rows[rows.length - 1], dayOfWeek: Math.min(6, rows[rows.length - 1].dayOfWeek + 1) }])}
                type="button"
              >
                <span className="material-symbols-outlined text-[15px]">add</span>
                {t('adm.docNew.addWindow')}
              </button>
            </div>

            <div className="mt-2 space-y-2">
              {windows.map((row, index) => (
                <div className="rounded-lg bg-surface-container-low p-2" key={index}>
                  <div className="flex items-center gap-2">
                    <Select ariaLabel={t('adm.docNew.branch')} className="flex-1" onChange={(value) => setWindow(index, { branchId: value })} value={row.branchId}>
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {tr(branch.name)}
                        </option>
                      ))}
                    </Select>
                    <Select ariaLabel={t('adm.docNew.day')} className="flex-1" onChange={(value) => setWindow(index, { dayOfWeek: Number(value) })} value={String(row.dayOfWeek)}>
                      {days.map((day, at) => (
                        <option key={day} value={at}>
                          {day}
                        </option>
                      ))}
                    </Select>
                    {windows.length > 1 && (
                      <button
                        aria-label={t('adm.docNew.removeWindow')}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-error-container hover:text-on-error-container"
                        onClick={() => setWindows((rows) => rows.filter((_, at) => at !== index))}
                        title={t('adm.docNew.removeWindow')}
                        type="button"
                      >
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </button>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className={label}>{t('adm.docNew.start')}</span>
                      <input
                        className={`${input} h-9 tabular-nums`}
                        dir="ltr"
                        inputMode="numeric"
                        maxLength={5}
                        onChange={(event) => setWindow(index, { start: event.target.value })}
                        placeholder="09:00"
                        value={row.start}
                      />
                    </label>
                    <label className="block">
                      <span className={label}>{t('adm.docNew.end')}</span>
                      <input
                        className={`${input} h-9 tabular-nums`}
                        dir="ltr"
                        inputMode="numeric"
                        maxLength={5}
                        onChange={(event) => setWindow(index, { end: event.target.value })}
                        placeholder="17:00"
                        value={row.end}
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-2 font-caption text-[11px] text-on-surface-variant">{t('adm.docNew.hoursHint')}</p>
          </div>

          {error && <p className="rounded-lg bg-error-container px-3 py-2 font-caption text-caption text-on-error-container">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-outline-variant/60 px-4 py-3">
          <GhostButton icon="undo" onClick={onClose}>
            {t('adm.apptAct.cancel')}
          </GhostButton>
          <PrimaryButton disabled={saving} icon="person_add" onClick={() => void submit()}>
            {saving ? t('adm.apptAct.saving') : t('adm.docNew.submit')}
          </PrimaryButton>
        </div>
      </aside>
    </div>
  );
}
