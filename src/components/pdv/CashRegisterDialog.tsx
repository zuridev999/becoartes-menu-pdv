import { useEffect, useId, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, LockKeyhole, Minus, Plus, X } from 'lucide-react';
import type { CashState } from '../../lib/api';
import { CASH_DENOMINATIONS, cashCountTotalCents, type CashCount } from '../../lib/cash-count';
import './cash-register-dialog.css';

const formatCurrency = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const formatMoneyInput = (value: string) => {
  const digits = value.replace(/\D/g, '');
  return digits ? formatCurrency(Number(digits) / 100) : '';
};

type Props = {
  mode: 'open' | 'close' | null;
  cashState: CashState | null;
  cashValue: string;
  setCashValue: (value: string) => void;
  cashCount: CashCount;
  setCashCount: (count: CashCount) => void;
  confirmationPin: string;
  setConfirmationPin: (value: string) => void;
  notes: string;
  setNotes: (value: string) => void;
  error: string;
  submitting: boolean;
  onClose: () => void;
  onSubmit: () => void;
};
type Denomination = (typeof CASH_DENOMINATIONS)[number];

function CountRow({ denomination, cashCount, onChange, disabled }: {
  denomination: Denomination; cashCount: CashCount;
  onChange: (key: Denomination['key'], count: number) => void; disabled: boolean;
}) {
  const count = cashCount[denomination.key];
  const note = denomination.kind === 'note';
  const label = `${note ? 'notas' : 'moedas'} de ${denomination.label}`;
  const asset = denomination.key === 'coin_50' ? 'coin_50_current' : denomination.key;
  return <div className={`cash-count-row cash-count-row--${denomination.kind}`}>
    <div className="cash-denomination">
      <span className={`cash-currency-image cash-currency-image--${denomination.kind}`} aria-hidden="true">
        <img src={`${import.meta.env.BASE_URL}assets/currency/${asset}.jpg`} alt="" draggable={false} />
      </span>
      <span>{denomination.label}</span>
    </div>
    <div className="cash-stepper">
      <button type="button" aria-label={`Diminuir ${label}`} disabled={disabled || count <= 0} onClick={() => onChange(denomination.key, count - 1)}><Minus size={16}/></button>
      <input type="number" min={0} max={10000} step={1} inputMode="numeric" value={count || ''} placeholder="0"
        disabled={disabled} aria-label={`Quantidade de ${label}`}
        onChange={event => {
          const raw = event.target.value;
          if (raw && !/^\d{1,5}$/.test(raw)) return;
          const quantity = raw ? Number(raw) : 0;
          if (quantity <= 10000) onChange(denomination.key, quantity);
        }}/>
      <button type="button" aria-label={`Aumentar ${label}`} disabled={disabled || count >= 10000} onClick={() => onChange(denomination.key, count + 1)}><Plus size={16}/></button>
    </div>
    <strong className={count ? 'cash-subtotal cash-subtotal--filled' : 'cash-subtotal'}>{formatCurrency(count * denomination.cents / 100)}</strong>
  </div>;
}

function CountSection({ kind, cashCount, onChange, disabled }: {
  kind: 'note' | 'coin'; cashCount: CashCount;
  onChange: (key: Denomination['key'], count: number) => void; disabled: boolean;
}) {
  return <section className={`cash-count-section cash-count-section--${kind}`} aria-label={kind === 'note' ? 'Cédulas' : 'Moedas'}>
    <h4>{kind === 'note' ? 'Notas' : 'Moedas'}</h4>
    <div className={`cash-count-head cash-count-row--${kind}`} aria-hidden="true"><span>Valor</span><span>Quantidade</span><span>Subtotal</span></div>
    {CASH_DENOMINATIONS.filter(item => item.kind === kind).map(item => <CountRow key={item.key} denomination={item} cashCount={cashCount} onChange={onChange} disabled={disabled}/>)}
  </section>;
}

export function CashRegisterDialog({ mode, cashState, cashValue, setCashValue, cashCount, setCashCount, confirmationPin, setConfirmationPin, notes, setNotes, error, submitting, onClose, onSubmit }: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const prefix = useId();
  const titleId = `${prefix}-title`;
  const pinId = `${prefix}-pin`;
  const errorId = `${prefix}-error`;
  useEffect(() => {
    if (!mode) return;
    const previous = document.activeElement as HTMLElement | null;
    const root = dialog.current;
    root?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) { event.preventDefault(); closeRef.current(); }
      if (event.key !== 'Tab' || !root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]')).filter(item => item.getClientRects().length);
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === root)) { event.preventDefault(); first.focus(); }
    };
    root?.addEventListener('keydown', onKeyDown);
    return () => { root?.removeEventListener('keydown', onKeyDown); previous?.focus(); };
  }, [mode, submitting]);

  const updateCount = (key: Denomination['key'], quantity: number) => setCashCount({ ...cashCount, [key]: quantity });
  const total = formatCurrency(cashCountTotalCents(cashCount) / 100);
  const closing = mode === 'close';
  return <AnimatePresence>{mode && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="cash-dialog-overlay">
    <motion.div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-busy={submitting}
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
      className={`cash-dialog ${closing ? 'cash-dialog--close' : 'cash-dialog--open'}`}>
      <header className="cash-dialog-header">
        <div><p className="cash-eyebrow">Becoartes · PDV</p><h3 id={titleId}>{closing ? 'Fechar caixa' : 'Abrir caixa'}</h3>
          <p className="cash-dialog-intro">{closing ? 'Confira o dinheiro e confirme com seu PIN pessoal.' : 'Confira o fundo inicial para liberar o PDV.'}</p></div>
        <button type="button" className="cash-icon-button" aria-label="Fechar janela do caixa" onClick={onClose} disabled={submitting}><X size={22}/></button>
      </header>
      <div className={closing ? 'cash-dialog-body' : 'cash-opening-body'}>
        <div className="cash-counting">
          {closing ? <>
            <div className="cash-section-title"><h4>Contagem em espécie</h4><p>Informe a quantidade de cada nota e moeda.</p></div>
            <div className="cash-denomination-tables">
              <CountSection kind="note" cashCount={cashCount} onChange={updateCount} disabled={submitting}/>
              <CountSection kind="coin" cashCount={cashCount} onChange={updateCount} disabled={submitting}/>
            </div>
          </> : <>
            <label className="cash-field-label" htmlFor={`${prefix}-opening`}>Valor inicial na gaveta</label>
            <input id={`${prefix}-opening`} className="cash-opening-value" value={cashValue} onChange={event => setCashValue(formatMoneyInput(event.target.value))} readOnly={Boolean(cashState?.mustInheritLastClosing)} disabled={submitting} placeholder="R$ 0,00" inputMode="numeric"/>
            <div className="cash-last-closing"><p>Último fechamento</p><strong>{formatCurrency(cashState?.lastClosingBalance || 0)}</strong><p>{cashState?.mustInheritLastClosing ? 'A abertura herda o valor físico do fechamento de hoje ou de ontem.' : cashState?.hasPreviousClosing ? 'Como passou mais de um dia, confira a gaveta e informe o valor físico atual.' : 'Primeiro caixa: informe o fundo inicial para começar o histórico.'}</p></div>
          </>}
          <div className="cash-notes"><label className="cash-field-label" htmlFor={`${prefix}-notes`}>Observação <span>(opcional)</span></label>
            <textarea id={`${prefix}-notes`} value={notes} onChange={event => setNotes(event.target.value)} disabled={submitting} placeholder={closing ? 'Adicione uma observação sobre o fechamento' : 'Adicione uma observação sobre a abertura'}/></div>
        </div>
        <aside className="cash-confirmation" aria-label="Conferência e confirmação">
          {closing && <>
            <div className="cash-total"><p>Total contado</p><output aria-label="Total contado" aria-live="polite">{total}</output><span>Dinheiro físico conferido.</span></div>
            <div className="cash-next-opening"><h4>Para a próxima abertura</h4><strong>{total}</strong><p>Valor a manter na gaveta.</p></div>
          </>}
          <div className="cash-pin"><label htmlFor={pinId}>PIN pessoal</label><p>Use o PIN de quem está {closing ? 'fechando' : 'abrindo'} o caixa.</p>
            <input id={pinId} value={confirmationPin} onChange={event => setConfirmationPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
              type="password" inputMode="numeric" maxLength={4} autoComplete="off" placeholder="••••" disabled={submitting}
              aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}/>
            {error && <div id={errorId} className="cash-error" role="alert"><AlertCircle size={17}/><span>{error}</span></div>}
            {error && closing && <p className="cash-count-preserved">Sua contagem foi mantida. Confira os dados e tente novamente.</p>}
            <p className="cash-pin-help">{closing ? 'Se houver diferença, o sistema poderá solicitar o PIN do superadministrador.' : 'A abertura será registrada no histórico do caixa.'}</p>
          </div>
        </aside>
      </div>
      <footer className="cash-dialog-footer"><p><LockKeyhole size={17}/>{closing ? 'O fechamento encerra este caixa.' : 'A abertura libera o uso do PDV.'}</p>
        <div><button type="button" className="cash-button cash-button--secondary" onClick={onClose} disabled={submitting}>Voltar</button>
          <button type="button" className="cash-button cash-button--primary" onClick={onSubmit} disabled={submitting || confirmationPin.length !== 4}>{submitting ? 'Processando…' : closing ? 'Confirmar fechamento' : 'Abrir caixa e liberar PDV'}</button></div>
      </footer>
    </motion.div>
  </motion.div>}</AnimatePresence>;
}
