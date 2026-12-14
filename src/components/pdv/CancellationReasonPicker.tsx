import { Check, Plus } from 'lucide-react';
import { CANCEL_REASONS } from '../../lib/order-cancel-reasons';

type Props = {
  code: string;
  notes: string;
  onCode: (code: string) => void;
  onNotes: (notes: string) => void;
  notesRequired?: boolean;
};

export function CancellationReasonPicker({ code, notes, onCode, onNotes, notesRequired = false }: Props) {
  const label = notesRequired ? 'Justificativa obrigatória' : 'Observação opcional';
  const field = <textarea rows={2} aria-label={label} placeholder={label} value={notes} maxLength={300}
    onChange={event => onNotes(event.target.value)} />;
  return <div className="pdv-reasons">
    <fieldset>
      <legend className="mb-2 text-xs font-bold text-zinc-300">Escolha o motivo</legend>
      <div className="grid grid-cols-2 gap-2">
        {CANCEL_REASONS.map(reason => (
          <button key={reason.code} type="button" aria-pressed={code === reason.code} onClick={() => onCode(reason.code)}
            className={`min-h-11 rounded-xl border px-3 py-2 text-left text-xs font-bold ${code === reason.code
              ? 'border-rose-400 bg-rose-500/20 text-white'
              : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/25'}`}>
            {reason.label}{code === reason.code && <Check size={16} aria-hidden="true"/>}
          </button>
        ))}
      </div>
    </fieldset>
    {notesRequired ? field : <details>
      <summary><Plus size={16}/> Adicionar observação <span>(opcional)</span></summary>
      {field}
    </details>}
  </div>;
}
