import { useCallback, useEffect, useState } from 'react';
import { ErrorNote, PersonAvatar, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { AdminShell } from './AdminShell';
import { PageHeader, PrimaryButton } from '../../components/console';
import { errorText } from '../../lib/errors';

type Mode = 'same_booking' | 'rebook' | 'priority_new_booking';
type DoctorMode = 'inherit' | Mode;

type ClinicIdentity = {
  licenseNumber: string | null;
  taxRegistrationNumber: string | null;
  complianceStatementEn: string | null;
  complianceStatementAr: string | null;
};

type Settings = {
  clinicDefault: Mode;
  doctors: { id: string; name: string; specialization: string; mode: DoctorMode; effective: Mode }[];
};

const MODES: Mode[] = ['same_booking', 'rebook', 'priority_new_booking'];

/** The clinic's reschedule policy: one default, with a per-doctor override. */
export default function RescheduleSettings() {
  const { t } = useI18n();
  const { tr } = useClinical();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [identity, setIdentity] = useState<ClinicIdentity | null>(null);
  const [identitySaving, setIdentitySaving] = useState(false);
  const [identityNote, setIdentityNote] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [next, clinicIdentity] = await Promise.all([
        api.get<Settings>('/admin/reschedule-settings'),
        api.get<ClinicIdentity>('/admin/clinic-identity'),
      ]);
      setSettings(next);
      setIdentity(clinicIdentity);
      setError(null);
    } catch (err) {
      setError(errorText(t, err, t('adm.loadError')));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setClinicDefault(mode: Mode) {
    setSaving('clinic');
    setNote(null);
    try {
      setSettings(await api.patch<Settings>('/admin/reschedule-settings', { mode }));
      setNote(t('adm.saved'));
    } catch (err) {
      setError(errorText(t, err, t('adm.saveError')));
    } finally {
      setSaving(null);
    }
  }

  async function saveIdentity() {
    if (!identity) return;
    setIdentitySaving(true);
    setIdentityNote(null);
    try {
      setIdentity(
        await api.patch<ClinicIdentity>('/admin/clinic-identity', {
          licenseNumber: identity.licenseNumber ?? '',
          taxRegistrationNumber: identity.taxRegistrationNumber ?? '',
          complianceStatementEn: identity.complianceStatementEn ?? '',
          complianceStatementAr: identity.complianceStatementAr ?? '',
        }),
      );
      setIdentityNote(t('adm.clinicIdentitySaved'));
    } catch (err) {
      setError(errorText(t, err, t('adm.clinicIdentityError')));
    } finally {
      setIdentitySaving(false);
    }
  }

  async function setDoctorMode(doctorId: string, mode: DoctorMode) {
    setSaving(doctorId);
    setNote(null);
    try {
      await api.patch(`/admin/doctors/${doctorId}/reschedule`, { mode });
      await load();
      setNote(t('adm.saved'));
    } catch (err) {
      setError(errorText(t, err, t('adm.saveError')));
    } finally {
      setSaving(null);
    }
  }

  return (
    <AdminShell>
      <PageHeader overline={t('adm.overline.settings')} subtitle={t('adm.rescheduleSubtitle')} title={t('adm.rescheduleTitle')} />
      <div className="px-4 py-4 lg:px-8 lg:py-6">
      {!settings && !error && <Spinner label={t('adm.loading')} />}
      {error && (
        <div className="mb-4">
          <ErrorNote message={error} />
        </div>
      )}

      {settings && (
        <div className="space-y-4 max-w-[1100px]">
          <section className="rounded-xl bg-surface-container-lowest border border-outline-variant/50 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-title-md text-title-md text-on-surface">{t('adm.clinicDefault')}</h2>
                <p className="font-caption text-caption text-on-surface-variant">{t('adm.clinicDefaultNote')}</p>
              </div>
              {saving === 'clinic' && (
                <span className="font-caption text-[11px] text-on-surface-variant">{t('adm.saving')}</span>
              )}
            </div>
            <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
              {MODES.map((mode, index) => {
                const active = settings.clinicDefault === mode;
                return (
                  <button
                    className={`text-start rounded-xl border p-3 transition-colors ${
                      active
                        ? 'border-primary bg-secondary-container/30'
                        : 'border-outline-variant/60 bg-surface-container-lowest hover:bg-surface-container-low'
                    }`}
                    disabled={saving !== null}
                    key={mode}
                    onClick={() => void setClinicDefault(mode)}
                    type="button"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-body-md text-body-md font-semibold text-on-surface">
                        {t(`adm.mode.${mode}.name`)}
                      </span>
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          active ? 'border-primary bg-primary text-on-primary' : 'border-outline-variant'
                        }`}
                      >
                        {active && <span className="material-symbols-outlined text-[13px]">check</span>}
                      </span>
                    </div>
                    <p className="mt-1 font-caption text-caption text-on-surface-variant leading-relaxed">
                      {t(`adm.mode.${mode}.note`)}
                    </p>
                    {index === 0 && (
                      <p className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container-high font-caption text-[10px] text-on-surface-variant">
                        <span className="material-symbols-outlined text-[12px]">star</span>
                        {t('adm.demoDefault')}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
            {note && <p className="mt-3 font-caption text-caption text-primary">{note}</p>}
          </section>

          <section className="rounded-xl bg-surface-container-lowest border border-outline-variant/50 overflow-hidden">
            <div className="p-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-title-md text-title-md text-on-surface">{t('adm.perDoctor')}</h2>
                <p className="font-caption text-caption text-on-surface-variant">{t('adm.perDoctorNote')}</p>
              </div>
              <span className="font-caption text-[11px] text-on-surface-variant shrink-0">
                {t('adm.doctorCount', { count: settings.doctors.length })}
              </span>
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[720px] border-t border-outline-variant/50">
                <thead>
                  <tr className="bg-surface-container-low text-start">
                    <th className="text-start px-4 py-2 font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                      {t('adm.colDoctor')}
                    </th>
                    <th className="text-start px-4 py-2 font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                      {t('adm.colSpecialty')}
                    </th>
                    <th className="text-start px-4 py-2 font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                      {t('adm.colSetting')}
                    </th>
                    <th className="text-start px-4 py-2 font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                      {t('adm.colOutcome')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {settings.doctors.map((doctor) => (
                    <tr className="border-t border-outline-variant/40" key={doctor.id}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <PersonAvatar person={{ name: doctor.name }} size={32} />
                          <span className="font-body-md text-body-md text-on-surface">{tr(doctor.name)}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-caption text-caption text-on-surface-variant">
                        {tr(doctor.specialization)}
                      </td>
                      <td className="px-4 py-2.5">
                        <select
                          className="h-9 rounded-lg bg-surface-container-low border border-outline-variant/60 px-2 font-caption text-caption text-on-surface"
                          disabled={saving !== null}
                          onChange={(event) => void setDoctorMode(doctor.id, event.target.value as DoctorMode)}
                          value={doctor.mode}
                        >
                          <option value="inherit">{t('adm.mode.inherit.name')}</option>
                          {MODES.map((mode) => (
                            <option key={mode} value={mode}>
                              {t(`adm.mode.${mode}.name`)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-caption text-[11px] ${
                            doctor.mode === 'inherit'
                              ? 'bg-surface-container-high text-on-surface-variant'
                              : 'bg-secondary-container/50 text-primary-container'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[12px]">
                            {doctor.mode === 'inherit' ? 'link' : 'person'}
                          </span>
                          {t(`adm.mode.${doctor.effective}.name`)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Phones: the same rows as cards, so nothing scrolls out of reach. */}
            <div className="md:hidden border-t border-outline-variant/50 divide-y divide-outline-variant/40">
              {settings.doctors.map((doctor) => (
                <div className="p-3 space-y-2" key={doctor.id}>
                  <div className="flex items-center gap-2">
                    <PersonAvatar person={{ name: doctor.name }} size={36} />
                    <div className="min-w-0">
                      <p className="font-body-md text-body-md text-on-surface truncate">{tr(doctor.name)}</p>
                      <p className="font-caption text-[11px] text-on-surface-variant">{tr(doctor.specialization)}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <select
                      className="h-9 flex-1 min-w-0 rounded-lg bg-surface-container-low border border-outline-variant/60 px-2 font-caption text-caption text-on-surface"
                      disabled={saving !== null}
                      onChange={(event) => void setDoctorMode(doctor.id, event.target.value as DoctorMode)}
                      value={doctor.mode}
                    >
                      <option value="inherit">{t('adm.mode.inherit.name')}</option>
                      {MODES.map((mode) => (
                        <option key={mode} value={mode}>
                          {t(`adm.mode.${mode}.name`)}
                        </option>
                      ))}
                    </select>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-caption text-[11px] shrink-0 ${
                        doctor.mode === 'inherit'
                          ? 'bg-surface-container-high text-on-surface-variant'
                          : 'bg-secondary-container/50 text-primary-container'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[12px]">
                        {doctor.mode === 'inherit' ? 'link' : 'person'}
                      </span>
                      {t(`adm.mode.${doctor.effective}.name`)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {identity && (
            <section className="rounded-xl bg-surface-container-lowest border border-outline-variant/50 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-title-md text-title-md text-on-surface">{t('adm.clinicIdentity')}</h2>
                  <p className="font-caption text-caption text-on-surface-variant">{t('adm.clinicIdentitySub')}</p>
                </div>
                {identityNote && (
                  <span className="font-caption text-[11px] text-primary">{identityNote}</span>
                )}
              </div>
              <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                {(
                  [
                    ['licenseNumber', t('adm.clinicLicence'), 'MOH-EG-99420'],
                    ['taxRegistrationNumber', t('adm.clinicTax'), '713-290-481'],
                    ['complianceStatementEn', t('adm.complianceEn'), 'HIPAA-compliant medical record · ISO 27799 certified'],
                    ['complianceStatementAr', t('adm.complianceAr'), 'سجل طبي متوافق مع HIPAA · معتمد وفق ISO 27799'],
                  ] as const
                ).map(([field, label, placeholder]) => (
                  <label className="block" key={field}>
                    <span className="font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant">
                      {label}
                    </span>
                    <input
                      className={`mt-1 h-10 w-full rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-3 font-body-md text-body-md text-on-surface outline-none focus:border-primary/60 ${
                        field === 'complianceStatementEn' || field === 'complianceStatementAr' ? '' : 'ltr-value'
                      }`}
                      dir={field === 'complianceStatementAr' ? 'rtl' : field === 'complianceStatementEn' ? 'ltr' : 'ltr'}
                      onChange={(event) =>
                        setIdentity((current) =>
                          current ? { ...current, [field]: event.target.value } : current,
                        )
                      }
                      value={identity[field] ?? ''}
                      placeholder={placeholder}
                    />
                  </label>
                ))}
              </div>
              <div className="mt-3 flex justify-end">
                <PrimaryButton icon="save" onClick={() => void saveIdentity()} disabled={identitySaving}>
                  {t('common.save')}
                </PrimaryButton>
              </div>
            </section>
          )}
        </div>
      )}
      </div>
    </AdminShell>
  );
}
