import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Check, UserRound, X } from 'lucide-react';
import { OperationalApi, type NameOffer } from '../../lib/api';
import { usePublicI18n } from '../../lib/public-i18n';
import './order-sent.css';

export function OrderSent({ tableId, number, origin, offer, finish, dismiss }: {
  tableId: string; number: number; origin: 'qr' | 'tablet'; offer?: NameOffer; finish: () => void; dismiss: () => void;
}) {
  const { t } = usePublicI18n();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const done = useRef(finish);
  useEffect(() => { done.current = finish; }, [finish]);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    if (offer) return;
    const timer = window.setTimeout(() => done.current(), 1800);
    return () => window.clearTimeout(timer);
  }, [offer]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!offer || busy || !name.trim()) return;
    setBusy(true);
    try {
      const result = await OperationalApi.saveGuestName(tableId, origin, offer, name.trim());
      if (result.saved) finish();
      else setFailed(true);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  };
  return <section className="order-sent">
    <button type="button" className="sent-close" aria-label={t('close')} onClick={dismiss}><X size={21}/></button>
    <div className="sent-badge"><Check size={32} strokeWidth={2.7}/></div>
    <h2 tabIndex={-1} ref={title}>{offer ? t('orderConfirmed') : t('orderWasSent')}</h2>
    <p className="sent-table">{t('table')} {number}</p>
    {offer ? <form onSubmit={submit}>
      <label htmlFor="guest-first-name">{t('guestQuestion')}</label>
      <p id="guest-help">{t('guestHint')}</p>
      <div className="sent-field">
        <UserRound size={19}/>
        <input id="guest-first-name" autoComplete="given-name" autoCapitalize="words" enterKeyHint="done"
          placeholder={t('guestPlaceholder')} aria-describedby="guest-help" maxLength={60} disabled={busy}
          value={name} onChange={e => {setName(e.target.value); setFailed(false);}} />
      </div>
      {failed && <p role="alert">{t('guestFailure')}</p>}
      <button className="sent-save" disabled={busy || !name.trim()}>{busy ? t('guestSaving') : t('guestSave')} <ArrowRight size={18}/></button>
    </form> : <button type="button" className="sent-view" onClick={finish}>{t('guestViewBill')}</button>}
  </section>;
}
