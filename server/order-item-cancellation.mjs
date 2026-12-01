export const createWholeItemCancellation = ({
  db, assertSuperAdminItemCancellation, normalizeText, parseJsonArray, ensureTableAccess,
  resolveOSContext, osTimestamp, createId, bumpCatalogVersion, notifyOrderItemCancelled,
  dispatchCancellationAlerts, releaseEmptyTable,
}) => async ({ itemId, cancelContext }, session = null) => {
  await assertSuperAdminItemCancellation(session);
  const safeCancelContext = cancelContext && typeof cancelContext === 'object' && !Array.isArray(cancelContext)
    ? cancelContext
    : null;
  const reasonCode = normalizeText(safeCancelContext?.reasonCode);
  const reasonLabel = normalizeText(safeCancelContext?.reasonLabel);
  const reasonNotes = normalizeText(safeCancelContext?.reasonNotes);
  if (!reasonCode || !reasonLabel || reasonNotes.length < 3) {
    const error = new Error('Informe o motivo e uma justificativa para cancelar o item.');
    error.statusCode = 400;
    throw error;
  }

  const itemRes = await db.execute({
    sql: `
      SELECT oi.order_id, oi.product_id, oi.quantity, oi.selected_modifiers,
             o.table_id, o.status AS order_status, t.number AS table_number,
             m.name, m.remote_stock_id
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      LEFT JOIN tables t ON t.id = o.table_id
      LEFT JOIN menu m ON m.id = oi.product_id
      WHERE oi.id = ?
      LIMIT 1
    `,
    args: [itemId],
  });
  const itemRow = itemRes.rows[0] || null;
  if (!itemRow) {
    const existingReversal = await db.execute({
      sql: `
        SELECT em.order_id, o.table_id
        FROM estoque_movimentacoes em LEFT JOIN orders o ON o.id = em.order_id
        WHERE em.order_item_id = ? AND em.source_item_kind = 'cancel_reversal'
        ORDER BY em.created_at DESC
        LIMIT 1
      `,
      args: [itemId],
    });
    const tableId = existingReversal.rows[0]?.table_id || null;
    if (tableId) await ensureTableAccess(tableId, session);
    const tableReleased = await releaseEmptyTable({ db, tableId, session, createId });
    return {
      orderId: existingReversal.rows[0]?.order_id || null,
      tableId, tableReleased,
      inventoryReversalCount: 0,
      idempotent: Boolean(existingReversal.rows[0]),
    };
  }
  const orderId = itemRow?.order_id;
  const tableId = itemRow?.table_id;
  if (itemRow.order_status === 'closed') {
    const error = new Error('Não é possível cancelar um item de pedido fechado.');
    error.statusCode = 409;
    throw error;
  }
  if (tableId) {
    await ensureTableAccess(tableId, session);
  }

  const stockMovements = await db.execute({
    sql: `
      SELECT id, empresa_id, produto_id, quantidade, responsavel_id,
             custo_unitario_centavos, custo_total_centavos
      FROM estoque_movimentacoes
      WHERE origem = 'pdv'
        AND order_item_id = ?
        AND tipo_movimentacao = 'saida'
        AND COALESCE(source_item_kind, '') != 'cancel_reversal'
    `,
    args: [itemId],
  });
  const now = osTimestamp();
  let osUserId = null;
  if (stockMovements.rows.length > 0) {
    try {
      osUserId = (await resolveOSContext()).userId;
    } catch {
      osUserId = null;
    }
  }

  const cancellationBatch = [];
  for (const movement of stockMovements.rows) {
    const stockProduct = await db.execute({
      sql: "SELECT id FROM estoque_produtos WHERE id = ? AND empresa_id = ? LIMIT 1",
      args: [movement.produto_id, movement.empresa_id],
    });
    if (!stockProduct.rows[0]) {
      const error = new Error('Não foi possível estornar o item porque o produto vinculado não existe mais no estoque. Revise o vínculo antes de cancelar.');
      error.statusCode = 409;
      throw error;
    }
    const reversalId = `pdv_cancel_${movement.id}`;
    cancellationBatch.push(
      {
        sql: `
          INSERT OR IGNORE INTO estoque_movimentacoes
            (id, empresa_id, produto_id, tipo_movimentacao, quantidade,
             quantidade_anterior, quantidade_nova, custo_unitario_centavos, custo_total_centavos,
             metodo_custeio, custo_fonte, motivo, responsavel_id,
             created_at, order_id, order_item_id, origem, source_item_id, source_item_kind)
          SELECT ?, empresa_id, id, 'entrada', ?, quantidade_atual, quantidade_atual + ?, ?, ?,
                 'estorno_cmv_historico', 'estoque_movimentacoes', ?, ?, ?, ?, ?, 'pdv', ?, 'cancel_reversal'
          FROM estoque_produtos
          WHERE id = ? AND empresa_id = ?
        `,
        args: [
          reversalId,
          Number(movement.quantidade || 0),
          Number(movement.quantidade || 0),
          movement.custo_unitario_centavos == null ? null : Number(movement.custo_unitario_centavos),
          movement.custo_total_centavos == null ? null : Number(movement.custo_total_centavos),
          `Estorno automático por cancelamento do item ${itemId}: ${reasonLabel}`,
          osUserId || movement.responsavel_id,
          now,
          orderId,
          itemId,
          String(movement.id),
          movement.produto_id,
          movement.empresa_id,
        ],
      },
      {
        sql: `
          UPDATE estoque_produtos
          SET quantidade_atual = quantidade_atual + ?,
              status = CASE WHEN quantidade_atual + ? <= estoque_minimo THEN 'Crítico' ELSE 'Saudável' END,
              updated_at = ?
          WHERE id = ? AND empresa_id = ? AND changes() > 0
        `,
        args: [Number(movement.quantidade || 0), Number(movement.quantidade || 0), now, movement.produto_id, movement.empresa_id],
      },
    );
  }
  cancellationBatch.push({ sql: "DELETE FROM order_items WHERE id = ?", args: [itemId] });
  cancellationBatch.push({
    sql: `INSERT INTO audit_logs
      (id, action, details, table_number, origin, author_id, author_name, timestamp)
      SELECT ?, 'order_item_cancelled', ?, ?, 'pdv', ?, ?, ? WHERE changes() > 0`,
    args: [createId(), JSON.stringify({
      ownerAlertVersion: 1,
      itemId, orderId, itemName: itemRow.name || 'Item', quantity: Number(itemRow.quantity || 0),
      reasonCode, reasonLabel, reasonNotes,
      requesterPhone: String(safeCancelContext?.requesterPhone || ''),
      sourceMessageId: String(safeCancelContext?.sourceMessageId || ''),
    }), String(itemRow.table_number || ''), session?.id || null, session?.name || 'Superadmin',
    new Date().toISOString()],
  });
  const cancellationResults = await db.batch(cancellationBatch, 'write');
  if (Number(cancellationResults.at(-2)?.rowsAffected || 0) !== 1) {
    return { orderId: orderId || null, inventoryReversalCount: 0, idempotent: true };
  }
  if (stockMovements.rows.length > 0) await bumpCatalogVersion();

  if (orderId) {
    const remainingRes = await db.execute({
      sql: "SELECT quantity, price_at_time, selected_modifiers FROM order_items WHERE order_id = ?",
      args: [orderId],
    });

    const remainingItems = remainingRes.rows.map((row) => ({
      price: Number(row.price_at_time || 0),
      quantity: Number(row.quantity || 0),
      selectedModifiers: parseJsonArray(row.selected_modifiers),
    }));

    if (remainingItems.length === 0) {
      await db.execute({ sql: "UPDATE orders SET total = 0, status = 'closed' WHERE id = ?", args: [orderId] });
    } else {
      const total = remainingItems.reduce((acc, item) => {
        const modifiersTotal = item.selectedModifiers.reduce((sum, modifier) => sum + Number(modifier.price || 0), 0);
        return acc + (Number(item.price || 0) + modifiersTotal) * Number(item.quantity || 0);
      }, 0);

      await db.execute({
        sql: "UPDATE orders SET total = ? WHERE id = ?",
        args: [total, orderId],
      });
    }
  }

  const tableReleased = await releaseEmptyTable({ db, tableId, session, createId });
  void notifyOrderItemCancelled({
    tableNumber: Number(itemRow.table_number || 0),
    itemName: String(itemRow.name || 'Item'),
    quantity: Number(itemRow.quantity || 0),
    sellerName: String(session?.name || 'Superadmin'),
    sellerPermission: String(session?.permission || 'super_admin'),
    reasonLabel,
    reasonNotes,
  });
  void dispatchCancellationAlerts();

  return { orderId: orderId || null, inventoryReversalCount: stockMovements.rows.length, tableId, tableReleased };
};
