import {paymentSnapshotGuards} from './payment-snapshot-guards.mjs';
export function qrDiscountGuards({key,tableId,totals}) {
 const snap=totals.canonical;
 if(!snap) throw new Error('Snapshot canônico QR ausente');
 const guards=paymentSnapshotGuards({key,tableId,items:snap.paymentItemSnapshot,settingsSnapshot:snap.settingsSnapshot});
 guards.checks.push({sql:`INSERT INTO discount_close_guards(id,valid) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM tables WHERE id=? AND status!='available' AND COALESCE(qr_session_revision,1)=?) AND COALESCE((SELECT revision FROM table_session_discounts WHERE table_id=? AND session_revision=?),0)=? AND COALESCE((SELECT amount_cents FROM table_session_discounts WHERE table_id=? AND session_revision=?),0)=? AND ROUND(COALESCE((SELECT SUM(amount) FROM table_payments WHERE table_id=? AND status='active'),0)*100)=? THEN 1 ELSE 0 END`,args:[key+':session',tableId,snap.tableSessionRevision,tableId,snap.tableSessionRevision,snap.discountRevision,tableId,snap.tableSessionRevision,snap.discountCents,tableId,snap.paidCents]});
 guards.cleanup.push({sql:'DELETE FROM discount_close_guards WHERE id=?',args:[key+':session']});
 return guards;
}
export async function assertNoPendingQrDiscount(tx,tableId,message='Existe pagamento online pendente. Confira sua resolução antes de alterar o desconto.') {
 const r=await tx.execute({sql:`SELECT id FROM qr_payment_intents WHERE table_id=? AND applied_at IS NULL AND (status IN ('creating','pending','unknown','review','review_required') OR (status='abandoned' AND expires_at>?)) LIMIT 1`,args:[String(tableId),new Date().toISOString()]});
 if(r.rows.length) throw Object.assign(new Error(message),{statusCode:409});
}
