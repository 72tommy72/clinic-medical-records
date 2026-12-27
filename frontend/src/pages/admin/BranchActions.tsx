import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { GhostButton, IconChip, PrimaryButton } from '../../components/console';
import { blockingNames, errorText } from '../../lib/errors';

type Branch = { id: string; name: string; address: string; phone: string | null; mapUrl: string | null; active: boolean };

/** Edit a branch's name, address, phone and map link. */
export function BranchEditDrawer({ branch, onClose, onSaved }: { branch: Branch; onClose: () => void; onSaved: (message: string) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(branch.name);
  const [address, setAddress] = useState(branch.address);
  const [phone, setPhone] = useState(branch.phone ?? '');
  const [mapUrl, setMapUrl] = useState(branch.mapUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async () => {
    if (name.trim().length < 2 || address.trim().length < 5) {
      setError(t('adm.branchAct.errRequired'));
      return;
    }
    if (mapUrl.trim() && !/^https:\/\//.test(mapUrl.trim())) {
      setError(t('adm.branchAct.errMap'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.patch<Branch>(`/branches/${branch.id}`, {
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim() || undefined,
        mapUrl: mapUrl.trim() || undefined,
      });
      onSaved(t('adm.branchAct.saved'));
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
      <aside className="relative flex h-full w-full max-w-[440px] flex-col border-s border-outline-variant/60 bg-surface-container-lowest shadow-[-8px_0_28px_rgba(19,27,46,0.16)]">
        <div className="flex items-start justify-between gap-3 border-b border-outline-variant/60 px-4 py-3.5">
          <div className="min-w-0">
            <p className="font-caption-bold text-[10px] uppercase tracking-[0.12em] text-on-surface-variant">{t('adm.branchAct.editOverline')}</p>
            <p className="mt-0.5 font-title-md text-[16px] leading-6 font-semibold text-on-surface">{t('adm.branchAct.editTitle')}</p>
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
          <label className="block">
            <span className={label}>{t('adm.branchAct.name')}</span>
            <input className={input} onChange={(event) => setName(event.target.value)} value={name} />
          </label>
          <label className="block">
            <span className={label}>{t('adm.branchAct.address')}</span>
            <input className={input} dir="auto" onChange={(event) => setAddress(event.target.value)} value={address} />
          </label>
          <label className="block">
            <span className={label}>{t('adm.branchAct.phone')}</span>
            <input className={`${input} ltr-value w-full`} dir="ltr" onChange={(event) => setPhone(event.target.value)} value={phone} />
          </label>
          <label className="block">
            <span className={label}>{t('adm.branchAct.map')}</span>
            <input
              className={`${input} ltr-value w-full`}
              dir="ltr"
              onChange={(event) => setMapUrl(event.target.value)}
              placeholder="https://maps.example.com/…"
              value={mapUrl}
            />
          </label>
          {error && <p className="rounded-lg bg-error-container px-3 py-2 font-caption text-caption text-on-error-container">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-outline-variant/60 px-4 py-3">
          <GhostButton icon="undo" onClick={onClose}>
            {t('adm.apptAct.cancel')}
          </GhostButton>
          <PrimaryButton disabled={saving} icon="save" onClick={() => void submit()}>
            {saving ? t('adm.apptAct.saving') : t('adm.branchAct.save')}
          </PrimaryButton>
        </div>
      </aside>
    </div>
  );
}

/** Close a branch, or open it again. The API refuses a close that would strand doctors' hours. */
export function BranchStatusDialog({ branch, onClose, onDone }: { branch: Branch; onClose: () => void; onDone: (message: string) => void }) {
  const { t } = useI18n();
  const { tr } = useClinical();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closing = branch.active;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.patch<Branch>(`/branches/${branch.id}`, { active: !branch.active });
      onDone(closing ? t('adm.branchAct.closed') : t('adm.branchAct.reopened'));
    } catch (err) {
      const doctors = blockingNames(err, 'doctors');
      setError(
        doctors && doctors.length > 0
          ? doctors.length === 1
            ? t('adm.branchAct.errHasDoctorsOne')
            : t('adm.branchAct.errHasDoctors', { count: doctors.length })
          : errorText(t, err, t('adm.apptAct.failed')),
      );
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <button aria-label={t('adm.docNew.close')} className="absolute inset-0 bg-on-surface/35" onClick={onClose} type="button" />
      <div aria-modal="true" className="relative w-full max-w-[460px] overflow-hidden rounded-t-2xl border border-outline-variant/60 bg-surface-container-lowest shadow-[0_18px_50px_rgba(19,27,46,0.22)] sm:rounded-2xl" role="dialog">
        <div className="flex items-start justify-between gap-3 border-b border-outline-variant/60 px-4 py-3.5">
          <div className="min-w-0">
            <p className="font-title-md text-[16px] leading-6 font-semibold text-on-surface">
              {closing ? t('adm.branchAct.closeTitle') : t('adm.branchAct.reopenTitle')}
            </p>
            <p className="mt-0.5 font-caption text-[11px] text-on-surface-variant">
              {closing ? t('adm.branchAct.closeSub') : t('adm.branchAct.reopenSub')}
            </p>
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

        <div className="px-4 py-3.5">
          <div className="flex items-start gap-2.5 rounded-xl bg-surface-container-low px-3 py-2.5">
            <IconChip icon="apartment" size={30} tone={closing ? 'red' : 'teal'} />
            <div className="min-w-0">
              <p className="truncate font-body-md text-body-md font-semibold text-on-surface">{tr(branch.name)}</p>
              <p className="font-caption text-[11px] text-on-surface-variant" dir="auto">
                {tr(branch.address)}
              </p>
            </div>
          </div>
          {error && <p className="mt-2 rounded-lg bg-error-container px-3 py-2 font-caption text-caption text-on-error-container">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-outline-variant/60 px-4 py-3">
          <GhostButton icon="undo" onClick={onClose}>
            {t('adm.apptAct.cancel')}
          </GhostButton>
          <PrimaryButton disabled={saving} icon={closing ? 'lock' : 'lock_open'} onClick={() => void save()} tone={closing ? 'danger' : 'primary'}>
            {saving ? t('adm.apptAct.saving') : closing ? t('adm.branchAct.close') : t('adm.branchAct.reopen')}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}
