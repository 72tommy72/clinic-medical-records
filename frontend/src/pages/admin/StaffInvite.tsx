import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { GhostButton, PrimaryButton, Select } from '../../components/console';
import { errorText } from '../../lib/errors';

type Branch = { id: string; name: string };

type CreatedStaff = { id: string; name: string; email: string; role: string; inviteSent: boolean };

/**
 * The invite-receptionist drawer, from admin_staff_directory_invite_drawer: identity,
 * the language their invitation and portal arrive in, and the branch they work at.
 * It creates the account through the API, which emails the set-password code.
 */
export function StaffInviteDrawer({
  branches,
  onClose,
  onCreated,
}: {
  branches: Branch[];
  onClose: () => void;
  onCreated: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const { tr } = useClinical();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [language, setLanguage] = useState<'en' | 'ar'>(locale === 'ar' ? 'ar' : 'en');
  const [branchId, setBranchId] = useState('');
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
    if (name.trim().length < 2) {
      setError(t('adm.staffInvite.errName'));
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setError(t('adm.docNew.errEmail'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await api.post<CreatedStaff>('/admin/receptionists', {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        language,
        branchId: branchId || undefined,
      });
      onCreated(created.inviteSent ? t('adm.staffInvite.created') : t('adm.staffInvite.createdNoInvite'));
    } catch (err) {
      setError(errorText(t, err, t('adm.apptAct.failed')));
      setSaving(false);
    }
  };

  const label = 'font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant';
  const input =
    'mt-1 h-10 w-full rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-3 font-body-md text-body-md text-on-surface outline-none focus:border-primary/60';
  const required = <span className="normal-case tracking-normal text-on-surface-variant/70">({t('adm.staffInvite.required')})</span>;
  const optional = <span className="normal-case tracking-normal text-on-surface-variant/70">({t('adm.docNew.optional')})</span>;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button aria-label={t('adm.docNew.close')} className="absolute inset-0 bg-on-surface/35" onClick={onClose} type="button" />
      <aside className="relative flex h-full w-full max-w-[460px] flex-col border-s border-outline-variant/60 bg-surface-container-lowest shadow-[-8px_0_28px_rgba(19,27,46,0.16)]">
        <div className="flex items-start gap-3 border-b border-outline-variant/60 px-4 py-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-container/15">
            <span className="material-symbols-outlined text-[20px] text-primary">person_add</span>
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-title-md text-[16px] leading-6 font-semibold text-on-surface">{t('adm.staffInvite.title')}</p>
            <p className="font-caption text-[11px] text-on-surface-variant">{t('adm.staffInvite.subtitle')}</p>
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
            <span className={`${label} flex items-baseline justify-between`}>
              <span>
                {t('adm.staffInvite.fullName')} <span className="text-error">*</span>
              </span>
              {required}
            </span>
            <input className={input} onChange={(event) => setName(event.target.value)} placeholder={t('adm.staffInvite.namePlaceholder')} value={name} />
          </label>

          <label className="block">
            <span className={`${label} flex items-baseline justify-between`}>
              <span>
                {t('adm.staffInvite.email')} <span className="text-error">*</span>
              </span>
              {required}
            </span>
            <input
              className={`${input} ltr-value w-full`}
              dir="ltr"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@medrecords.eg"
              type="email"
              value={email}
            />
            <p className="mt-1 font-caption text-[11px] text-on-surface-variant">{t('adm.staffInvite.emailHint')}</p>
          </label>

          <label className="block">
            <span className={`${label} flex items-baseline justify-between`}>
              <span>{t('adm.docNew.phone')}</span>
              {optional}
            </span>
            <input
              className={`${input} ltr-value w-full`}
              dir="ltr"
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+20 10X XXX XXXX"
              value={phone}
            />
          </label>

          <div>
            <span className={label}>{t('adm.staffInvite.language')}</span>
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-xl bg-surface-container-low p-1">
              {(['en', 'ar'] as const).map((code) => (
                <button
                  className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg font-caption-bold text-[11px] transition-colors ${
                    language === code ? 'bg-surface-container-lowest text-on-surface shadow-[0_1px_2px_rgba(19,27,46,0.12)]' : 'text-on-surface-variant'
                  }`}
                  key={code}
                  onClick={() => setLanguage(code)}
                  type="button"
                >
                  <span className="material-symbols-outlined text-[15px]">translate</span>
                  {code === 'en' ? t('common.english') : t('common.arabic')}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className={`${label} flex items-baseline justify-between`}>
              <span>{t('adm.staffInvite.branch')}</span>
              {optional}
            </span>
            <Select ariaLabel={t('adm.staffInvite.branch')} className="mt-1 w-full" onChange={setBranchId} value={branchId}>
              <option value="">{t('adm.staffInvite.allBranches')}</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {tr(branch.name)}
                </option>
              ))}
            </Select>
            <p className="mt-1 font-caption text-[11px] text-on-surface-variant">{t('adm.staffInvite.branchHint')}</p>
          </div>

          <div className="rounded-xl bg-primary-container/10 px-3 py-2.5">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-primary">info</span>
              <p className="font-caption-bold text-[11px] text-on-surface">{t('adm.staffInvite.scopeTitle')}</p>
            </div>
            <p className="mt-1 font-caption text-[11px] leading-4 text-on-surface-variant">{t('adm.staffInvite.scopeBody')}</p>
          </div>

          {error && <p className="rounded-lg bg-error-container px-3 py-2 font-caption text-caption text-on-error-container">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-outline-variant/60 px-4 py-3">
          <GhostButton icon="undo" onClick={onClose}>
            {t('adm.apptAct.cancel')}
          </GhostButton>
          <PrimaryButton disabled={saving} icon="send" onClick={() => void submit()}>
            {saving ? t('adm.apptAct.saving') : t('adm.staffInvite.submit')}
          </PrimaryButton>
        </div>
      </aside>
    </div>
  );
}
