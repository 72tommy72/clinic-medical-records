import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { useI18n } from '../lib/i18n';
import { localizeText } from '../lib/clinical-i18n';
import type { Patient } from '../lib/types';

const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export default function MedicalProfile() {
  const { patient, reloadPatient } = useSession();
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const [bloodType, setBloodType] = useState<string | null>(null);
  const [allergies, setAllergies] = useState<string[]>([]);
  const [conditions, setConditions] = useState<string[]>([]);
  const [contact, setContact] = useState<Patient['emergencyContact']>(null);
  const [newAllergy, setNewAllergy] = useState('');
  const [newCondition, setNewCondition] = useState('');
  const [editingContact, setEditingContact] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!patient) return;
    setBloodType(patient.bloodType);
    setAllergies(patient.allergies ?? []);
    setConditions(patient.chronicDiseases ?? []);
    setContact(patient.emergencyContact ?? null);
    setLoading(false);
  }, [patient]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await api.patch<Patient>('/patients/me', {
        bloodType: bloodType ?? undefined,
        allergies,
        chronicDiseases: conditions,
        ...(contact ? { emergencyContact: contact } : {}),
      });
      await reloadPatient();
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('mprofile.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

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
            <h1 className="font-title-md text-title-md text-on-surface truncate">{t('mprofile.title')}</h1>
          </div>
          <Link className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shrink-0" to="/account">
            <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
          </Link>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        {loading ? (
          <Spinner label={t('mprofile.loading')} />
        ) : (
          <div className="flex w-full flex-col gap-space-md pb-6 pt-space-md lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
            <span className="inline-flex w-fit items-center gap-1 px-2.5 py-1 rounded-full bg-secondary-container/50 text-primary-container lg:col-span-12">
              <span className="material-symbols-outlined text-[15px]">verified_user</span>
              <span className="font-caption-bold text-caption-bold text-[11px]">{t('mprofile.badge')}</span>
            </span>
            <p className="font-body-md text-body-md text-on-surface-variant -mt-2 lg:col-span-12">
              {t('mprofile.subtitle')}
            </p>

            {error && (
            <div className="lg:col-span-12">
              <ErrorNote message={error} />
            </div>
          )}

            <section className="space-y-space-sm lg:col-span-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[20px]">water_drop</span>
                  <h2 className="font-title-md text-title-md text-on-surface">{t('mprofile.bloodType')}</h2>
                </div>
                <span className="font-caption text-caption text-on-surface-variant">{t('mprofile.tapToSwitch')}</span>
              </div>
              <div className="grid grid-cols-4 gap-space-sm">
                {BLOOD_TYPES.map((type) => (
                  <button
                    className={`h-11 rounded-lg font-label-md text-label-md flex items-center justify-center gap-1 transition-colors ${
                      bloodType === type
                        ? 'bg-primary-container text-on-primary shadow-sm'
                        : 'bg-surface-container-lowest text-on-surface hover:bg-surface-container-low'
                    }`}
                    key={type}
                    onClick={() => setBloodType(type)}
                    type="button"
                  >
                    {type}
                    {bloodType === type && <span className="material-symbols-outlined text-[16px]">check</span>}
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-space-sm pt-space-xs lg:col-span-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-error text-[20px]">warning</span>
                  <h2 className="font-title-md text-title-md text-on-surface">{t('mprofile.allergies')}</h2>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-error-container text-on-error-container font-caption-bold text-[11px]">
                  {t('mprofile.flagged', { count: allergies.length })}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-space-sm">
                {allergies.map((allergy) => (
                  <span
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-error-container text-on-error-container font-caption text-caption"
                    key={allergy}
                  >
                    <span className="material-symbols-outlined text-[15px]">coronavirus</span>
                    {localizeText(allergy, locale)}
                    <button
                      aria-label={t('mprofile.remove', { name: allergy })}
                      className="ml-0.5"
                      onClick={() => setAllergies((list) => list.filter((item) => item !== allergy))}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[14px]">close</span>
                    </button>
                  </span>
                ))}
                <form
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-surface-container-high text-primary-container"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const value = newAllergy.trim();
                    if (!value) return;
                    setAllergies((list) => (list.includes(value) ? list : [...list, value]));
                    setNewAllergy('');
                  }}
                >
                  <span className="material-symbols-outlined text-[14px]">add</span>
                  <input
                    className="bg-transparent font-caption text-caption outline-none w-24 placeholder:text-primary-container/70"
                    onChange={(event) => setNewAllergy(event.target.value)}
                    placeholder={t('mprofile.addAllergy')}
                    value={newAllergy}
                  />
                </form>
              </div>
            </section>

            <section className="space-y-space-sm pt-space-xs lg:col-span-6">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[20px]">monitor_heart</span>
                <h2 className="font-title-md text-title-md text-on-surface">{t('mprofile.chronic')}</h2>
              </div>
              <div className="flex flex-wrap items-center gap-space-sm">
                {conditions.map((condition) => (
                  <span
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-container-high text-on-surface font-caption text-caption"
                    key={condition}
                  >
                    <span className="material-symbols-outlined text-[15px] text-primary">air</span>
                    {localizeText(condition, locale)}
                    <button
                      aria-label={t('mprofile.remove', { name: condition })}
                      onClick={() => setConditions((list) => list.filter((item) => item !== condition))}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[14px]">close</span>
                    </button>
                  </span>
                ))}
                <form
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-surface-container-lowest text-primary-container shadow-sm"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const value = newCondition.trim();
                    if (!value) return;
                    setConditions((list) => (list.includes(value) ? list : [...list, value]));
                    setNewCondition('');
                  }}
                >
                  <span className="material-symbols-outlined text-[14px]">add</span>
                  <input
                    className="bg-transparent font-caption text-caption outline-none w-28 placeholder:text-primary-container/70"
                    onChange={(event) => setNewCondition(event.target.value)}
                    placeholder={t('mprofile.addCondition')}
                    value={newCondition}
                  />
                </form>
              </div>
            </section>

            <section className="space-y-space-sm pt-space-xs lg:col-span-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-tertiary text-[20px]">e911_emergency</span>
                  <h2 className="font-title-md text-title-md text-on-surface">{t('mprofile.emergency')}</h2>
                </div>
                <button
                  className="inline-flex items-center gap-1 font-caption-bold text-caption-bold text-primary-container"
                  onClick={() => {
                    setEditingContact((value) => !value);
                    if (!contact) setContact({ name: '', relation: '', phone: '' });
                  }}
                  type="button"
                >
                  {editingContact ? t('mprofile.done') : t('mprofile.editContact')}
                  <span className="material-symbols-outlined text-[16px]">edit</span>
                </button>
              </div>

              {contact ? (
                <div className="relative overflow-hidden rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-tertiary"></div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-full bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-[22px]">person</span>
                      </div>
                      <div className="min-w-0">
                        <p className="font-body-lg text-body-lg font-semibold text-on-surface truncate">
                          {contact.name || t('mprofile.newContact')}
                        </p>
                        <div className="flex items-center gap-2">
                          {contact.relation && (
                            <span className="px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-caption text-[11px]">
                              {localizeText(contact.relation, locale)}
                            </span>
                          )}
                          <span className="font-caption text-caption text-on-surface-variant">{t('mprofile.primaryResponder')}</span>
                        </div>
                      </div>
                    </div>
                    <a
                      aria-label={t('mprofile.callEmergency')}
                      className="w-10 h-10 rounded-full bg-secondary-fixed text-primary flex items-center justify-center shrink-0"
                      href={`tel:${contact.phone}`}
                    >
                      <span className="material-symbols-outlined text-[20px]">call</span>
                    </a>
                  </div>

                  {editingContact ? (
                    <div className="mt-space-sm grid grid-cols-1 gap-2">
                      <input
                        className="h-10 px-3 rounded-lg bg-surface-container-low font-body-md text-body-md outline-none"
                        onChange={(event) => setContact({ ...contact, name: event.target.value })}
                        placeholder={t('mprofile.name')}
                        value={contact.name}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          className="h-10 px-3 rounded-lg bg-surface-container-low font-body-md text-body-md outline-none"
                          onChange={(event) => setContact({ ...contact, relation: event.target.value })}
                          placeholder={t('mprofile.relation')}
                          value={contact.relation}
                        />
                        <input
                          className="h-10 px-3 rounded-lg bg-surface-container-low font-body-md text-body-md outline-none"
                          onChange={(event) => setContact({ ...contact, phone: event.target.value })}
                          placeholder={t('mprofile.phoneExample')}
                          value={contact.phone}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="mt-space-sm flex items-center gap-2 rounded-lg bg-surface-container-low/70 px-3 py-2">
                      <span className="material-symbols-outlined text-on-surface-variant text-[18px]">phone_iphone</span>
                      <span className="font-body-md text-body-md text-on-surface ltr-value">{contact.phone}</span>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  className="w-full rounded-xl border border-dashed border-outline-variant/70 bg-surface-container-lowest p-space-md text-left"
                  onClick={() => {
                    setContact({ name: '', relation: '', phone: '' });
                    setEditingContact(true);
                  }}
                  type="button"
                >
                  <p className="font-body-md text-body-md text-on-surface">{t('mprofile.noContact')}</p>
                  <p className="font-caption text-caption text-on-surface-variant">{t('mprofile.tapToAdd')}</p>
                </button>
              )}
            </section>

            <button
              className="h-12 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md font-semibold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 lg:col-span-6"
              disabled={saving}
              onClick={save}
              type="button"
            >
              <span className="material-symbols-outlined text-[18px]">{saved ? 'check' : 'save'}</span>
              {saving ? t('mprofile.saving') : saved ? t('mprofile.saved') : t('mprofile.save')}
            </button>
            <p className="flex items-center justify-center gap-1.5 font-caption text-caption text-on-surface-variant/70 lg:col-span-6 lg:justify-start">
              <span className="material-symbols-outlined text-[14px]">lock</span>
              {t('mprofile.privacy')}
            </p>
          </div>
        )}
      </main>
      <BottomNav />
    </AppShell>
  );
}
