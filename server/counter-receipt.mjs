import { createHash } from 'node:crypto';

export function counterIdentity(data, sellerId) {
  const reference = data.payments[0]?.id;
  if (typeof reference !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(reference)
      || data.orderId !== `counter_${reference}`) {
    throw Object.assign(new Error('Referência do recebimento inválida. Atualize o PDV antes de finalizar.'), { statusCode: 400 });
  }
  const { orderId, items, payments, subtotal, total } = data;
  const integrationId = `pdv_counter_${orderId}`;
  const fingerprint = createHash('sha256').update(JSON.stringify({ sellerId, orderId, items, payments, subtotal, total })).digest('hex');
  return { orderId, integrationId, sellerId, fingerprint, auditId: `receipt_${integrationId}` };
}

// Only a committed receipt joined to the original order and audit can settle a retry.
export async function counterReceipt(db, { orderId, integrationId, sellerId, fingerprint, auditId }) {
  const { rows: [row] } = await db.execute({
    sql: `SELECT e.status, b.id, b.table_id, b.table_number, b.seller_id, b.seller_name,
                 b.subtotal, b.service_fee, b.total, b.payments, b.closed_at, a.details, o.id AS order_id
          FROM integration_events e
          LEFT JOIN closed_bills b ON b.id=e.id AND b.table_id=e.table_id
          LEFT JOIN audit_logs a ON a.id=? AND a.action='counter_sale_closed' AND a.author_id=b.seller_id
          LEFT JOIN orders o ON o.id=? AND o.origin='counter' AND o.status='closed' AND o.total=b.total
          WHERE e.id=?`,
    args: [auditId, orderId, integrationId],
  });
  if (!row) return null;
  const audit = JSON.parse(row.details || 'null');
  if (row.id !== integrationId || row.seller_id !== sellerId || row.order_id !== orderId ||
      row.table_id !== `counter:${orderId}` || !row.closed_at || audit?.eventId !== integrationId ||
      audit.fingerprint !== fingerprint || audit.subtotal !== row.subtotal || audit.serviceFee !== row.service_fee ||
      Math.round(row.subtotal * 100) + Math.round(row.service_fee * 100) !== Math.round(row.total * 100) ||
      audit.total !== row.total || JSON.stringify(audit.payments) !== row.payments) {
    throw Object.assign(new Error('Recebimento sem comprovante correspondente. Confira o histórico antes de continuar.'), { statusCode: 409 });
  }
  return {
    skipped: true, integrationId, inventorySync: null, inventoryStatus: row.status,
    closedBill: {
      id: row.id, tableId: row.table_id, tableNumber: row.table_number, sellerId: row.seller_id,
      sellerName: row.seller_name, subtotal: row.subtotal, total: row.total, serviceFee: row.service_fee,
      discount: 0, discountReason: null, couponCode: null, couponBenefit: null, couponAmount: 0, payments: audit.payments, closedAt: row.closed_at,
    },
  };
}
