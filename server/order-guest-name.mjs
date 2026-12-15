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
    sql: `INSERT INTO app_settings(key, value)
      SELECT 'pdv_guest:' || t.id, json_object('revision', ?, 'name', ?)
      FROM tables t WHERE t.id = ? AND t.status <> 'available'
        AND COALESCE(t.qr_session_revision, 1) = ?
        AND EXISTS (SELECT 1 FROM orders o WHERE o.id = ? AND o.table_id = t.id
          AND o.origin = ? AND o.customer_tab_id IS NULL AND o.status IN ('pending','preparing','ready','closed'))
      ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP
        WHERE json_extract(app_settings.value,'$.revision') <> ?`,
    args: [offer.revision, name.trim().replace(/\s+/g, ' '), tableId, offer.revision, offer.orderId, origin, offer.revision],
  });
  if (!result.rowsAffected) deny(409);
  return { saved: true };
}

// One transient entry per table, never included in public settings. A revision change
// also invalidates the entry when the table was released by a previous app version.
export const guestNameSql = `COALESCE((SELECT json_extract(g.value,'$.name')
  FROM app_settings g WHERE g.key='pdv_guest:' || tables.id AND tables.status <> 'available'
  AND json_extract(g.value,'$.revision')=COALESCE(tables.qr_session_revision,1)), '') AS guest_name`;

export const clearGuest = id => ({ sql: "DELETE FROM app_settings WHERE key='pdv_guest:' || ?", args:[id] });

export const transferGuest = (from, to) => ({
  sql: `INSERT INTO app_settings(key, value)
    SELECT 'pdv_guest:' || dest.id, json_set(g.value,'$.revision',COALESCE(dest.qr_session_revision,1))
    FROM tables src JOIN app_settings g ON g.key='pdv_guest:' || src.id CROSS JOIN tables dest
    WHERE src.id=? AND dest.id=? AND src.status <> 'available'
      AND json_extract(g.value,'$.revision')=COALESCE(src.qr_session_revision,1)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP
    WHERE json_extract(app_settings.value,'$.revision') <> json_extract(excluded.value,'$.revision')`,
  args:[from,to],
});
