import { timingSafeEqual } from 'node:crypto';

const signInput = (tableId, orderId, source, revision, expires) =>
  JSON.stringify(['order-guest-name', tableId, orderId, source, revision, expires]);

export function issueNameOffer(sign, row, orderId, tableId, source) {
  if (!row || row.guest_name || !['qr', 'tablet'].includes(source)) return undefined;
  const expires = Date.now() + 15 * 60 * 1000;
  const revision = Number(row.qr_session_revision || 1);
  return { orderId, expires, revision, proof: sign(signInput(tableId, orderId, source, revision, expires)) };
}

export async function acceptGuestName(db, sign, { tableId, origin, offer, name, customerTabId }) {
  const deny = (statusCode) => {
    throw Object.assign(new Error('Não foi possível salvar o nome deste atendimento.'), { statusCode });
  };
  if (!['qr','tablet'].includes(origin) || customerTabId || !tableId || !offer || typeof offer.proof !== 'string'
    || typeof offer.orderId !== 'string' || !Number.isSafeInteger(offer.revision)
    || !Number.isSafeInteger(offer.expires) || offer.expires <= Date.now()) deny(403);
  const expected = Buffer.from(sign(signInput(tableId, offer.orderId, origin, offer.revision, offer.expires)));
  const provided = Buffer.from(offer.proof);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) deny(403);
  if (typeof name !== 'string' || name.length > 60 || !name.trim() || /[\p{Cc}\p{Cf}]/u.test(name)) deny(400);
  // Never replace the first guest's name or apply an old receipt after the table has been reused.
  const result = await db.execute({
    sql: `UPDATE tables SET guest_name = ?
      WHERE id = ? AND status <> 'available' AND COALESCE(guest_name, '') = ''
        AND COALESCE(qr_session_revision, 1) = ?
        AND EXISTS (SELECT 1 FROM orders o WHERE o.id = ? AND o.table_id = tables.id
          AND o.origin = ? AND o.customer_tab_id IS NULL AND o.status IN ('pending','preparing','ready','closed'))`,
    args: [name.trim().replace(/\s+/g, ' '), tableId, offer.revision, offer.orderId, origin],
  });
  if (!result.rowsAffected) deny(409);
  return { saved: true };
}
