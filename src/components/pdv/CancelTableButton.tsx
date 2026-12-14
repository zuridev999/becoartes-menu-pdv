import { Ban } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type Table } from '../../store';
import { OpsApi } from '../../lib/api';
import { getOrderItemsTotal } from '../../lib/totals';
import { CancellationReasonPicker } from './CancellationReasonPicker';
import { ActionDialog } from '../common/ActionDialog';

export function CancelTableButton({ table, onCancelled }: { table: Table; onCancelled: () => void }) {
  const [target, setTarget] = useState<Table | null>(null);
  const [code, setCode] = useState('');
  const [notes, setNotes] = useState('');
  const addNotification = useStore(state => state.addNotification);
  const syncData = useStore(state => state.syncData);
  const confirm = async () => {
    if (!target) return;
    try {
      await OpsApi.cancelTable(target, code, notes.trim());
      useStore.setState(state => ({
        tables: state.tables.map(row => row.id === target.id && row.qrSessionRevision === target.qrSessionRevision
          ? { ...row, status: 'available', orders: [], cart: [], payments: [], nickname: '', currentSellerId: '', customerTab: null }
          : row),
      }));
      onCancelled();
      addNotification(`Mesa ${target.number} cancelada e liberada.`, 'info');
    } catch (error) {
      addNotification(error instanceof Error ? error.message : 'Não foi possível cancelar a mesa.', 'error');
    }
    void syncData({ includeCatalog: true });
  };

  return <>
    <button type="button" onClick={() => { setCode(''); setNotes(''); setTarget(table); }}
      className="pdv-cancel-table w-full rounded-2xl border border-rose-500/30 bg-rose-500/10 py-3 text-xs font-black uppercase text-rose-400 hover:bg-rose-500/20 sm:col-span-2">
      <Ban size={15}/> Cancelar toda a mesa
    </button>
    {target && createPortal(
      <ActionDialog isOpen tone="danger" title={`Cancelar toda a Mesa ${target.number}?`}
        description={`Todos os pedidos desta mesa, no total de ${getOrderItemsTotal(target.orders).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}, serão cancelados e a mesa ficará livre.`}
        confirmLabel="Confirmar cancelamento" cancelLabel="Manter mesa aberta"
        confirmDisabled={!code} onClose={() => setTarget(null)} onConfirm={confirm}>
        <CancellationReasonPicker code={code} notes={notes} onCode={setCode} onNotes={setNotes} />
      </ActionDialog>,
      document.body,
    )}
  </>;
}
