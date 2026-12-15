import { clearGuest } from '../order-guest-name.mjs';
// Called only after an authorized cancellation. Never cancels payments or tabs.
export async function releaseEmptyTable({ db, tableId, session, createId, reason = 'last_item_cancelled' }) {
  if (!tableId) return false;
  const tx = await db.transaction('write');
  try {
    const released = await releaseEmptyTableInTransaction({tx, tableId, session, createId, reason});
    await tx.commit();
    return released;
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

export async function releaseEmptyTableInTransaction({tx, tableId, session, createId, reason='last_item_cancelled', beforeResolveRequests}) {
  if (!tableId) return false;
  const result = await tx.execute({
    sql: `UPDATE tables SET status = 'available', current_seller_id = NULL, nickname = '',
      qr_flow_override = CASE WHEN qr_flow_override = 'mesa' THEN 'mesa' ELSE NULL END,
      qr_session_revision = COALESCE(qr_session_revision, 1) + 1
      WHERE id = ? AND status != 'available'
      AND NOT EXISTS (SELECT 1 FROM orders WHERE table_id = tables.id AND status != 'closed')
      AND NOT EXISTS (SELECT 1 FROM table_payments WHERE table_id = tables.id AND status = 'active')
      AND NOT EXISTS (SELECT 1 FROM customer_tabs WHERE table_id = tables.id AND status IN ('open', 'paid'))`,
    args: [tableId],
  });
  const released = Number(result.rowsAffected) === 1;
  if (released) {
    await tx.execute(clearGuest(tableId));
    if (beforeResolveRequests) await beforeResolveRequests(tableId);
    await tx.execute({
      sql: "UPDATE service_requests SET status = 'resolved' WHERE table_id = ? AND status != 'resolved'",
      args: [tableId],
    });
    await tx.execute({
      sql: `INSERT INTO audit_logs (id, action, details, table_number, origin, author_id, author_name, timestamp)
        SELECT ?, 'empty_table_released', ?, number, 'pdv', ?, ?, ? FROM tables WHERE id = ?`,
      args: [createId(), JSON.stringify({ tableId, reason }),
        session?.id || null, session?.name || 'Superadmin', new Date().toISOString(), tableId],
    });
  }
  return released;
}
