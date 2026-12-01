export const createPartialPaymentCancellation = ({
  db, assertPermission, requireString, ensureTableAccess, createId,
}) => async (data, session) => {
  await assertPermission(session);
  const id = requireString(data.id, 'id');
  const paymentRes = await db.execute({ sql: "SELECT * FROM table_payments WHERE id = ? LIMIT 1", args: [id] });
  const payment = paymentRes.rows[0];
  if (!payment) throw new Error('Pagamento não encontrado.');
  if (payment.status !== 'active') throw new Error('Este pagamento já foi aplicado ou cancelado.');
  if (String(payment.id).startsWith('qr_qrpay_')) throw new Error('Pagamento online confirmado. Confira o estorno no PagBank antes de ajustar o recebimento.');
  await ensureTableAccess(payment.table_id, session);

  const cancelledAt = new Date().toISOString();
  const cancelContext = data.cancelContext && typeof data.cancelContext === 'object' && !Array.isArray(data.cancelContext)
    ? data.cancelContext
    : {};
  const [updated] = await db.batch([
    { sql: "UPDATE table_payments SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status='active'", args: [cancelledAt, id] },
    {
      sql: "INSERT INTO audit_logs (id, action, details, table_number, origin, author_id, author_name, timestamp) SELECT ?, 'partial_payment_cancelled', ?, ?, 'pdv', ?, ?, ? WHERE changes()>0",
      args: [
        createId(),
        JSON.stringify({
          paymentId: id,
          method: payment.method,
          amount: Number(payment.amount || 0),
          tableId: payment.table_id,
          sellerId: session?.id || '',
          reasonCode: cancelContext.reasonCode || '',
          reasonLabel: cancelContext.reasonLabel || '',
          reasonNotes: cancelContext.reasonNotes || '',
        }),
        String(payment.table_number || ''),
        session?.id || null,
        session?.name || 'Sistema',
        cancelledAt,
      ],
    },
  ], 'write');
  if (Number(updated.rowsAffected) !== 1) {
    throw Object.assign(new Error('Este pagamento já foi aplicado ou cancelado.'), {statusCode: 409});
  }
  return { cancelled: true };
};
