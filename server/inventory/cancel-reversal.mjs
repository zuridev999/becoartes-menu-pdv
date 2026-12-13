export function stockReversalStatements(movement, { itemId, orderId, reasonLabel, osUserId, now }) {
  const reversalId = `pdv_cancel_${movement.id}`;
  return [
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
  ];
}
