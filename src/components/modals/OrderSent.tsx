import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Check, UserRound, X } from 'lucide-react';
import { OperationalApi, type NameOffer } from '../../lib/api';
import { usePublicI18n } from '../../lib/public-i18n';
import './order-sent.css';

const messages: Record<string, string[]> = {
  'pt-BR': ['Pedido enviado!', 'Como você se chama?', 'Seu nome ajuda a equipe a identificar a mesa.', 'Seu primeiro nome', 'Opcional', 'Salvar nome', 'Pular', 'Salvando…', 'Seu pedido já foi enviado. Não foi possível salvar o nome.', 'Ver minha conta'],
  'en-US': ['Order sent!', 'What’s your name?', 'Your name helps our team identify your table.', 'First name', 'Optional', 'Save name', 'Skip', 'Saving…', 'Your order was sent. We couldn’t save your name.', 'View my bill'],
  'es-ES': ['¡Pedido enviado!', '¿Cómo te llamas?', 'Tu nombre ayuda al equipo a identificar tu mesa.', 'Tu nombre', 'Opcional', 'Guardar nombre', 'Omitir', 'Guardando…', 'Tu pedido ya se envió. No pudimos guardar tu nombre.', 'Ver mi cuenta'],
  'fr-FR': ['Commande envoyée !', 'Comment vous appelez-vous ?', 'Votre prénom nous aide à identifier votre table.', 'Votre prénom', 'Facultatif', 'Enregistrer', 'Passer', 'Enregistrement…', 'Votre commande a été envoyée. Impossible d’enregistrer votre prénom.', 'Voir mon addition'],
};

export function OrderSent({ tableId, number, origin, offer, finish }: {
  tableId: string; number: number; origin: 'qr' | 'tablet'; offer?: NameOffer; finish: () => void;
}) {
  const { locale, t } = usePublicI18n();
  const [sent, question, help, placeholder, optional, save, skip, saving, failure, view] = messages[locale] || messages['pt-BR'];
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
    <button type="button" className="sent-close" aria-label={t('close')} onClick={finish}><X size={21}/></button>
    <div className="sent-badge"><Check size={32} strokeWidth={2.7}/></div>
    <h2 tabIndex={-1} ref={title}>{offer ? sent : t('orderWasSent')}</h2>
    <p className="sent-table">{t('table')} {number}</p>
    {offer ? <form onSubmit={submit}>
      <label htmlFor="guest-first-name">{question}</label>
      <p id="guest-help">{help}</p>
      <div className="sent-field">
        <UserRound size={19}/>
        <input id="guest-first-name" autoComplete="given-name" autoCapitalize="words" enterKeyHint="done"
          placeholder={placeholder} aria-describedby="guest-help guest-optional" maxLength={60} disabled={busy}
          value={name} onChange={e => {setName(e.target.value); setFailed(false);}} />
        <span id="guest-optional">{optional}</span>
      </div>
      {failed && <p role="alert">{failure}</p>}
      <button className="sent-save" disabled={busy || !name.trim()}>{busy ? saving : save} <ArrowRight size={18}/></button>
      <button type="button" className="sent-skip" onClick={finish}>{skip}</button>
    </form> : <button type="button" className="sent-skip" onClick={finish}>{view}</button>}
  </section>;
}
