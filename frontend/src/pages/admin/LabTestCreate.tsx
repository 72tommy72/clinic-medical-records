import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { GhostButton, PrimaryButton, Select } from '../../components/console';
import { errorText } from '../../lib/errors';

type PriceItem = { id: string; name: string; price: number; active?: boolean };

type CreatedTest = { id: string; name: string; type: string };

/**
 * The Add Test drawer, from admin_lab_tests_catalog: the name and modality, the code
 * and unit, the standard reference range, the critical panic limits and the price-list
 * item the order is billed from. It writes through POST /diagnostics/tests.
 */
export function LabTestCreateDrawer({
  priceItems,
  onClose,
  onCreated,
}: {
  priceItems: PriceItem[];
  onClose: () => void;
  onCreated: (message: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [type, setType] = useState<'lab' | 'imaging'>('lab');
  const [code, setCode] = useState('');
  const [unit, setUnit] = useState('');
  const [referenceLow, setReferenceLow] = useState('');
  const [referenceHigh, setReferenceHigh] = useState('');
  const [referenceText, setReferenceText] = useState('');
  const [criticalLow, setCriticalLow] = useState('');
  const [criticalHigh, setCriticalHigh] = useState('');
  const [billingServiceId, setBillingServiceId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const numeric = (value: string) => (/^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value.trim()) : null);

  const submit = async () => {
    if (name.trim().length < 2) {
      setError(t('adm.testNew.errName'));
      return;
    }
    for (const value of [referenceLow, referenceHigh, criticalLow, criticalHigh]) {
      if (value.trim() && numeric(value) === null) {
        setError(t('adm.testNew.errNumber'));
        return;
      }
    }
    if (type === 'lab' && numeric(referenceLow) !== null && numeric(referenceHigh) !== null && Number(referenceLow) >= Number(referenceHigh)) {
      setError(t('adm.testNew.errRange'));
      return;
    }
    if (numeric(criticalLow) !== null && numeric(criticalHigh) !== null && Number(criticalLow) >= Number(criticalHigh)) {
      setError(t('adm.testNew.errCritical'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await api.post<CreatedTest>('/diagnostics/tests', {
        name: name.trim(),
        type,
        code: code.trim() || undefined,
        unit: type === 'lab' && unit.trim() ? unit.trim() : undefined,
        referenceLow: type === 'lab' && numeric(referenceLow) !== null ? numeric(referenceLow) : undefined,
        referenceHigh: type === 'lab' && numeric(referenceHigh) !== null ? numeric(referenceHigh) : undefined,
        referenceText: referenceText.trim() || undefined,
        criticalLow: numeric(criticalLow) ?? undefined,
        criticalHigh: numeric(criticalHigh) ?? undefined,
        billingServiceId: billingServiceId || undefined,
      });
      onCreated(t('adm.testNew.created', { name: created.name }));
    } catch (err) {
      setError(errorText(t, err, t('adm.apptAct.failed')));
      setSaving(false);
    }
  };

  const label = 'font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant';
  const input =
    'mt-1 h-10 w-full rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-3 font-body-md text-body-md text-on-surface outline-none focus:border-primary/60';
  const optional = <span className="normal-case tracking-normal text-on-surface-variant/70">({t('adm.docNew.optional')})</span>;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button aria-label={t('adm.docNew.close')} className="absolute inset-0 bg-on-surface/35" onClick={onClose} type="button" />
      <aside className="relative flex h-full w-full max-w-[460px] flex-col border-s border-outline-variant/60 bg-surface-container-lowest shadow-[-8px_0_28px_rgba(19,27,46,0.16)]">
        <div className="flex items-start gap-3 border-b border-outline-variant/60 px-4 py-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-container/15">
            <span className="material-symbols-outlined text-[20px] text-primary">science</span>
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-title-md text-[16px] leading-6 font-semibold text-on-surface">{t('adm.testNew.title')}</p>
            <p className="font-caption text-[11px] text-on-surface-variant">{t('adm.testNew.subtitle')}</p>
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
                {t('adm.testNew.name')} <span className="text-error">*</span>
              </span>
              <span className="normal-case tracking-normal text-on-surface-variant/70">{t('adm.testNew.nameHint')}</span>
            </span>
            <input className={input} onChange={(event) => setName(event.target.value)} placeholder={t('adm.testNew.namePlaceholder')} value={name} />
          </label>

          <div>
            <span className={label}>
              {t('adm.testNew.modality')} <span className="text-error">*</span>
            </span>
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-xl bg-surface-container-low p-1">
              {(['lab', 'imaging'] as const).map((kind) => (
                <button
                  className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg font-caption-bold text-[11px] transition-colors ${
                    type === kind ? 'bg-surface-container-lowest text-on-surface shadow-[0_1px_2px_rgba(19,27,46,0.12)]' : 'text-on-surface-variant'
                  }`}
                  key={kind}
                  onClick={() => setType(kind)}
                  type="button"
                >
                  <span className="material-symbols-outlined text-[15px]">{kind === 'lab' ? 'science' : 'radiology'}</span>
                  {t(`adm.testType.${kind}` as never)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className={label}>
                {t('adm.testNew.code')} {optional}
              </span>
              <input className={`${input} ltr-value w-full`} dir="ltr" onChange={(event) => setCode(event.target.value)} placeholder="LAB-000-00" value={code} />
            </label>
            <label className="block">
              <span className={label}>
                {t('adm.testNew.unit')} {optional}
              </span>
              <input className={input} onChange={(event) => setUnit(event.target.value)} placeholder="mg/dL" value={unit} />
            </label>
          </div>

          {type === 'lab' && (
            <div className="rounded-xl border border-outline-variant/60 p-3">
              <div className="flex items-baseline justify-between">
                <span className={label}>{t('adm.testNew.reference')}</span>
                <span className="font-caption text-[11px] text-on-surface-variant">{t('adm.testNew.referenceHint')}</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-caption text-[11px] text-on-surface-variant">{t('adm.testNew.refLow')}</span>
                  <input
                    className={`${input} h-9 tabular-nums`}
                    dir="ltr"
                    inputMode="decimal"
                    onChange={(event) => setReferenceLow(event.target.value)}
                    value={referenceLow}
                  />
                </label>
                <label className="block">
                  <span className="font-caption text-[11px] text-on-surface-variant">{t('adm.testNew.refHigh')}</span>
                  <input
                    className={`${input} h-9 tabular-nums`}
                    dir="ltr"
                    inputMode="decimal"
                    onChange={(event) => setReferenceHigh(event.target.value)}
                    value={referenceHigh}
                  />
                </label>
              </div>
              <p className="mt-2 font-caption text-[11px] text-on-surface-variant">{t('adm.testNew.refRule')}</p>
            </div>
          )}

          {type === 'imaging' && (
            <label className="block">
              <span className={label}>
                {t('adm.testNew.referenceText')} {optional}
              </span>
              <input className={input} onChange={(event) => setReferenceText(event.target.value)} value={referenceText} />
            </label>
          )}

          <div className="rounded-xl bg-error-container/25 p-3">
            <div className="flex items-baseline justify-between">
              <span className={`${label} flex items-center gap-1 text-error`}>
                <span className="material-symbols-outlined text-[14px]">priority_high</span>
                {t('adm.testNew.critical')}
              </span>
              <span className="font-caption-bold text-[11px] text-error">{t('adm.testNew.criticalHint')}</span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="block">
                <span className="font-caption text-[11px] text-on-surface-variant">{t('adm.testNew.critLow')}</span>
                <input
                  className={`${input} h-9 tabular-nums`}
                  dir="ltr"
                  inputMode="decimal"
                  onChange={(event) => setCriticalLow(event.target.value)}
                  value={criticalLow}
                />
              </label>
              <label className="block">
                <span className="font-caption text-[11px] text-on-surface-variant">{t('adm.testNew.critHigh')}</span>
                <input
                  className={`${input} h-9 tabular-nums`}
                  dir="ltr"
                  inputMode="decimal"
                  onChange={(event) => setCriticalHigh(event.target.value)}
                  value={criticalHigh}
                />
              </label>
            </div>
            <p className="mt-2 font-caption text-[11px] text-on-surface-variant">{t('adm.testNew.criticalRule')}</p>
          </div>

          <div>
            <span className={label}>{t('adm.testNew.priceItem')}</span>
            <Select ariaLabel={t('adm.testNew.priceItem')} className="mt-1 w-full" onChange={setBillingServiceId} value={billingServiceId}>
              <option value="">{t('adm.testNew.noPrice')}</option>
              {priceItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
            <p className="mt-1 font-caption text-[11px] text-on-surface-variant">{t('adm.testNew.priceHint')}</p>
          </div>

          {error && <p className="rounded-lg bg-error-container px-3 py-2 font-caption text-caption text-on-error-container">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-outline-variant/60 px-4 py-3">
          <GhostButton icon="undo" onClick={onClose}>
            {t('adm.apptAct.cancel')}
          </GhostButton>
          <PrimaryButton disabled={saving} icon="save" onClick={() => void submit()}>
            {saving ? t('adm.apptAct.saving') : t('adm.testNew.submit')}
          </PrimaryButton>
        </div>
      </aside>
    </div>
  );
}
