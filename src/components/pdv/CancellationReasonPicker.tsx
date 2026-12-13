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
  return <div className="space-y-3">
    <fieldset>
      <legend className="mb-2 text-xs font-bold text-zinc-300">Motivo do cancelamento</legend>
      <div className="grid grid-cols-2 gap-2">
        {CANCEL_REASONS.map(reason => (
          <button key={reason.code} type="button" aria-pressed={code === reason.code} onClick={() => onCode(reason.code)}
            className={`min-h-11 rounded-xl border px-3 py-2 text-left text-xs font-bold ${code === reason.code
              ? 'border-rose-400 bg-rose-500/20 text-white'
              : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/25'}`}>
            {reason.label}
          </button>
        ))}
      </div>
    </fieldset>
    <textarea aria-label={label} placeholder={label} value={notes} maxLength={300}
      onChange={event => onNotes(event.target.value)}
      className="w-full glass rounded-2xl border-white/10 p-3 text-sm outline-none focus:border-rose-400/50" />
  </div>;
}
