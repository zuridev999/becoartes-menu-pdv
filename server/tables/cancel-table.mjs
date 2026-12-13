import reasons from '../jax/cancellation-reasons.json' with { type: 'json' };
import { randomUUID } from 'node:crypto';
import { stockReversalStatements } from '../inventory/cancel-reversal.mjs';
import { assertNoPendingQrDiscount } from './qr-discount-guards.mjs';
import { releaseEmptyTableInTransaction } from './release-empty-table.mjs';

function reject(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode });
}

const activeOrders = "SELECT id FROM orders WHERE table_id = ? AND status != 'closed'";
const cancellationReasons = [...reasons.item, ...reasons.pdvAdditionalItem];
const paymentMessage = 'Confira os pagamentos desta mesa antes de cancelar o atendimento.';

export function createCancelTable({ db, companyId, ensureTableAccess, onCatalogChanged, dispatchCancellationAlerts }) {
  return async ({ tableId, sessionRevision, itemIds, reasonCode, reasonNotes = '' }, session) => {
    if (session?.osRole !== 'super_admin') reject(403, 'Apenas o super admin pode cancelar toda a mesa.');
    const reasonLabel = cancellationReasons.find(reason => reason.code === reasonCode)?.label;
    if (!tableId || !Number.isSafeInteger(sessionRevision) || !Array.isArray(itemIds)
        || !reasonLabel || typeof reasonNotes !== 'string' || reasonNotes.length > 300) {
      reject(400, 'Confira a mesa e informe o motivo do cancelamento.');
    }
    await ensureTableAccess(tableId, session);
    const userId = session.id.replace(/^os:/, '');
    const tx = await db.transaction('write');
    let stockChanged = false;
    try {
      const rows = async (sql, args = [tableId]) => (await tx.execute({ sql, args })).rows;
      const [owner] = await rows("SELECT id FROM users WHERE id=? AND empresa_id=? AND ativo=1 AND role='super_admin'", [userId, companyId]);
      if (!owner) reject(403, 'Apenas o super admin pode cancelar toda a mesa.');
      const [table] = await rows('SELECT number, status, COALESCE(qr_session_revision,1) AS revision FROM tables WHERE id=?');
      if (!table || table.status === 'available' || table.revision !== sessionRevision) {
        reject(409, 'O atendimento mudou. Abra a mesa novamente.');
      }
      if ((await rows("SELECT 1 FROM table_payments WHERE table_id=? AND status='active' UNION ALL SELECT 1 FROM customer_tabs WHERE table_id=? AND status='paid' LIMIT 1", [tableId, tableId])).length) {
        reject(409, paymentMessage);
      }
      await assertNoPendingQrDiscount(tx, tableId, paymentMessage);
      if ((await rows("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='lio_intents'", [])).length
          && (await rows("SELECT 1 FROM lio_intents WHERE table_id=? AND status IN ('pending','verified','recorded') LIMIT 1")).length) {
        reject(409, paymentMessage);
      }

      const items = await rows(`SELECT i.*, m.name FROM order_items i LEFT JOIN menu m ON m.id=i.product_id WHERE i.order_id IN (${activeOrders})`);
      const expected = new Set(itemIds);
      if (items.length !== itemIds.length || items.some(item => !expected.has(item.id))) {
        reject(409, 'Os pedidos da mesa mudaram. Confira os itens e confirme novamente.');
      }
      const movements = await rows(`SELECT m.*, p.id AS stock_id FROM estoque_movimentacoes m
        JOIN order_items i ON i.id=m.order_item_id
        LEFT JOIN estoque_produtos p ON p.id=m.produto_id AND p.empresa_id=m.empresa_id
        WHERE i.order_id IN (${activeOrders}) AND m.origem='pdv' AND m.tipo_movimentacao='saida'
        AND NOT EXISTS (SELECT 1 FROM estoque_movimentacoes r WHERE r.id='pdv_cancel_'||m.id AND r.source_item_kind='cancel_reversal')`);
      const now = new Date();
      const batch = [];
      for (const movement of movements) {
        if (!movement.stock_id || movement.empresa_id !== companyId) reject(409, 'Revise o vínculo de estoque antes de cancelar a mesa.');
        batch.push(...stockReversalStatements(movement, {
          itemId: movement.order_item_id, orderId: movement.order_id, reasonLabel, osUserId: userId,
          now: Math.floor(now.getTime() / 1000),
        }));
      }
      stockChanged = movements.length > 0;
      if (stockChanged) batch.push({
        sql: "INSERT OR REPLACE INTO app_settings(key,value,updated_at) VALUES('catalog_version',?,CURRENT_TIMESTAMP)",
        args: [String(now.getTime())],
      });
      for (const item of items) {
        batch.push({
          sql: "INSERT INTO audit_logs(id,action,details,table_number,origin,author_id,author_name,timestamp) VALUES(?,'order_item_cancelled',?,?,'pdv',?,?,?)",
          args: [randomUUID(), JSON.stringify({ownerAlertVersion: 1, itemId: item.id, orderId: item.order_id, itemName: item.name,
            quantity: item.quantity, price: item.price_at_time, selectedModifiers: item.selected_modifiers,
            scope: 'whole_table', reasonCode, reasonLabel, reasonNotes: reasonNotes.trim()}), String(table.number), session.id, session.name, now.toISOString()],
        });
      }
      batch.push(
        { sql: `DELETE FROM order_items WHERE order_id IN (${activeOrders})`, args: [tableId] },
        { sql: "UPDATE orders SET status='closed', total=0 WHERE table_id=? AND status!='closed'", args: [tableId] },
        { sql: "UPDATE customer_tabs SET status='closed',closed_at=?,closed_by_id=?,closed_by_name=? WHERE table_id=? AND status='open'",
          args: [now.toISOString(), session.id, session.name, tableId] },
      );
      await tx.batch(batch);
      if (!await releaseEmptyTableInTransaction({ tx, tableId, session, createId: randomUUID, reason: [reasonLabel, reasonNotes.trim()].filter(Boolean).join(' — ') })) {
        reject(409, 'Não foi possível liberar a mesa. Confira o atendimento.');
      }
      await tx.commit();
    } catch (error) {
      if (!tx.closed) await tx.rollback();
      throw error;
    } finally {
      tx.close();
    }
    if (stockChanged) onCatalogChanged();
    void dispatchCancellationAlerts();
    return { tableId, status: 'available' };
  };
}
