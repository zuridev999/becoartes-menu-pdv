import { useState } from 'react';
import { UserRound, CheckCircle2, Search, ChevronRight } from 'lucide-react';
import type { Table, ServiceRequest } from '../../types';
import { formatCurrency } from '../../lib/format';
import { getOrderItemsTotal } from '../../lib/totals';
import { getOnlinePaymentLabel, isOnlinePaidAwaitingConference } from '../../lib/online-payment';
import './pdv-table-map.css';

export function PdvTableMap({ tables, requests, serviceTax, onlyActive, onOnlyActive, onOpen, isPreparing, statusClass, modeAction }: {
  tables: Table[]; requests: ServiceRequest[]; serviceTax: number; onlyActive: boolean; onOnlyActive: (value: boolean) => void;
  onOpen: (table: Table) => void; isPreparing: (table: Table) => boolean;
  statusClass: (table: Table) => string; modeAction?: React.ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [paidOnly, setPaidOnly] = useState(false);
  const paid = tables.filter(table => isOnlinePaidAwaitingConference(table, serviceTax));
  const occupied = tables.filter(table => table.status !== 'available' || table.customerTab);
  const tableIds = new Set(tables.map(table => table.id));
  const alerts = new Map<string, { count: number; readyOnly: boolean }>();
  for (const request of requests) {
    if (request.status === 'resolved') continue;
    const tableId = request.sourceTableId && tableIds.has(request.sourceTableId) ? request.sourceTableId : request.tableId;
    const prior = alerts.get(tableId);
    alerts.set(tableId, { count: (prior?.count || 0) + 1, readyOnly: (prior?.readyOnly ?? true) && request.type === 'order_ready' });
  }
  const filteringPaid = paidOnly && paid.length > 0;
  const visible = tables.filter(table => (filteringPaid ? paid.includes(table) : !onlyActive || occupied.includes(table)) &&
    `${table.number} ${table.nickname || ''} ${table.guestName || ''} ${table.customerTab?.customerName || ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className="pdv-table-map" aria-label="Mesas e conferência">
    <div className="pdv-map-heading"><div><h2>Mesas</h2><p>{occupied.length} em atendimento · {tables.length - occupied.length} livres</p></div>{modeAction}</div>
    {paid.length > 0 && <button className="pdv-paid-summary" onClick={() => setPaidOnly(value => !value)} aria-pressed={paidOnly}><CheckCircle2 size={25}/><span><strong>{paid.length} {paid.length === 1 ? 'mesa paga pelo cliente' : 'mesas pagas pelos clientes'}</strong><small>Conferir recebimento e dar baixa</small></span><ChevronRight size={22}/></button>}
    <div className="pdv-map-tools">
      <label><Search size={17}/><input aria-label="Buscar mesa ou cliente" placeholder="Mesa ou cliente" value={query} onChange={e => setQuery(e.target.value)}/></label>
      <div role="group" aria-label="Quais mesas mostrar" className="pdv-map-filter">
        <button type="button" aria-pressed={onlyActive && !filteringPaid} onClick={() => { setPaidOnly(false); onOnlyActive(true); }}>Só em atendimento</button>
        <button type="button" aria-pressed={!onlyActive && !filteringPaid} onClick={() => { setPaidOnly(false); onOnlyActive(false); }}>Todas as mesas</button>
      </div>
      {filteringPaid && <button onClick={() => setPaidOnly(false)}>Limpar filtro de pagas</button>}
    </div>
    <div className="pdv-tables-grid">
      {visible.map(table => {
        const online = paid.includes(table);
        const alert = alerts.get(table.id);
        const bill = requests.find(request => request.type === 'bill' && request.status === 'pending' && (request.tableId === table.id || request.sourceTableId === table.id));
        const free = table.status === 'available' && !table.customerTab;
        const status = online ? 'Pago · conferir' : bill ? (bill.message?.includes('maquininha') ? 'Maquininha solicitada' : 'Conta solicitada') : free ? 'Livre' : table.status === 'bill_requested' ? 'Conta solicitada' : table.customerTab?.status === 'paid' ? 'Comanda paga' : isPreparing(table) ? 'Em preparo' : 'Em atendimento';
        return <button key={table.id} data-alert={alert ? (alert.readyOnly ? 'ready' : 'pending') : undefined} data-state={online ? 'paid' : free ? 'free' : bill || table.status === 'bill_requested' ? 'bill' : isPreparing(table) ? 'prep' : 'open'} onClick={() => onOpen(table)} className={`pdv-table-tile ${statusClass(table)} ${free ? 'is-free' : ''} ${bill && !online ? 'pdv-bill-attention' : ''}`} aria-label={`Mesa ${table.number}, ${online ? 'paga pelo cliente, aguardando conferência' : status}${alert ? ', ' + alert.count + (alert.count === 1 ? ' pendência' : ' pendências') : ''}${table.nickname ? ', apelido ' + table.nickname : ''}${table.guestName ? ', cliente ' + table.guestName : ''}`}>
          <span className="pdv-table-number"><small>Mesa</small> <strong>{table.number}</strong></span>
          <span className="pdv-table-detail"><strong>{free ? 'Iniciar pedido' : formatCurrency(online ? (table.payments || []).filter(payment => payment.status === 'active').reduce((sum,payment) => sum + payment.amount, 0) : getOrderItemsTotal(table.orders))}</strong><span>{status}</span>{online && <small>{getOnlinePaymentLabel(table)} · confirmado</small>}{table.nickname && <small className="pdv-table-nickname">{table.nickname}</small>}{table.guestName && <small className="pdv-guest" title={'Cliente · ' + table.guestName}><UserRound aria-hidden size={14}/><bdi>{table.guestName}</bdi></small>}{table.customerTab?.customerName && <small>{table.customerTab.customerName}</small>}</span>
          {alert && <span className="pdv-attention-count" aria-hidden="true">{alert.count}</span>}
          {online ? <CheckCircle2 size={23}/> : <ChevronRight size={18}/>}
        </button>;
      })}
    </div>
    {!visible.length && <p className="pdv-map-empty">Nenhuma mesa neste filtro.</p>}
  </section>;
}
