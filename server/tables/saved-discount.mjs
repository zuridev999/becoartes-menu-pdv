export const formatSavedDiscount = (discount) => discount ? {
 amount_cents: Number(discount.amount_cents),
 revision: Number(discount.revision),
} : null;
export const discountSchema = `CREATE TABLE IF NOT EXISTS table_session_discounts (
 table_id TEXT NOT NULL, session_revision INTEGER NOT NULL,
 amount_cents INTEGER NOT NULL CHECK(amount_cents>=0), revision INTEGER NOT NULL,
 authorized_by TEXT NOT NULL, reason TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(table_id,session_revision));`;
export const discountAuditSchema = `CREATE TABLE IF NOT EXISTS table_discount_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, table_id TEXT NOT NULL, session_revision INTEGER NOT NULL,
 before_cents INTEGER NOT NULL, after_cents INTEGER NOT NULL, actor_id TEXT NOT NULL,
 reason TEXT NOT NULL, created_at TEXT NOT NULL);`;
const writeQueues = new WeakMap();
const fail=(message,statusCode)=>Object.assign(new Error(message),{statusCode});
export function createSavedDiscountService({db,isOwner,assertNoPendingQr=async()=>{},now=()=>new Date().toISOString()}) {
 return {
  async read(tableId) {
   const r=await db.execute({sql:`SELECT d.* FROM table_session_discounts d JOIN tables t ON t.id=d.table_id AND COALESCE(t.qr_session_revision,1)=d.session_revision WHERE t.id=? AND t.status!='available'`,args:[String(tableId)]});
   return r.rows[0] || null;
  },
  save(input,session) {
   const previous=writeQueues.get(db)||Promise.resolve();
   const result=previous.then(()=>this._save(input,session));
   writeQueues.set(db,result.catch(()=>{}));
   return result;
  },
  async _save({tableId,sessionRevision,amountCents,expectedRevision=0,reason},session) {
   if(!await isOwner(session)) throw fail('Apenas o proprietário pode autorizar desconto.',403);
   if(!session?.id) throw fail('Responsável inválido.',403);
   if(!tableId || !Number.isSafeInteger(sessionRevision) || sessionRevision<1 || !Number.isSafeInteger(amountCents) || amountCents<0 || !String(reason||'').trim()) throw fail('Desconto inválido.',400);
   const tx=await db.transaction('write');
   try {
    const r=await tx.execute({sql:'SELECT id,status,qr_session_revision FROM tables WHERE id=?',args:[String(tableId)]});
    const table=r.rows[0];
    if(!table || table.status==='available' || Number(table.qr_session_revision||1)!==sessionRevision) throw fail('A sessão da mesa mudou. Atualize antes de salvar.',409);
    await assertNoPendingQr(tx,String(tableId));
    const old=(await tx.execute({sql:'SELECT * FROM table_session_discounts WHERE table_id=? AND session_revision=?',args:[String(tableId),sessionRevision]})).rows[0];
    if(Number(old?.revision||0)!==expectedRevision) throw fail('Desconto alterado por outra sessão. Atualize.',409);
    // Amounts bounded to item base subtotal; modifiers deliberately cannot enlarge the grant.
    const sum=(await tx.execute({sql:`SELECT COALESCE(SUM(i.quantity*i.price_at_time),0) subtotal FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.table_id=? AND o.status IN ('pending','preparing','ready','delivered')`,args:[String(tableId)]})).rows[0];
    const paid=(await tx.execute({sql:"SELECT COALESCE(SUM(amount),0) total FROM table_payments WHERE table_id=? AND status='active'",args:[String(tableId)]})).rows[0];
    if(amountCents>Math.max(0,Math.round((Number(sum.subtotal)-Number(paid.total))*100))) throw fail('Desconto excede o saldo disponível dos itens. Confira pagamentos existentes.',400);
    const timestamp=now();
    await tx.execute({sql:`INSERT INTO table_session_discounts VALUES (?,?,?,?,?,?,?) ON CONFLICT(table_id,session_revision) DO UPDATE SET amount_cents=excluded.amount_cents,revision=excluded.revision,authorized_by=excluded.authorized_by,reason=excluded.reason,updated_at=excluded.updated_at`,args:[String(tableId),sessionRevision,amountCents,expectedRevision+1,String(session.id),String(reason).trim(),timestamp]});
    await tx.execute({sql:`INSERT INTO table_discount_audit(table_id,session_revision,before_cents,after_cents,actor_id,reason,created_at) VALUES(?,?,?,?,?,?,?)`,args:[String(tableId),sessionRevision,Number(old?.amount_cents||0),amountCents,String(session.id),String(reason).trim(),timestamp]});
    await tx.commit(); return this.read(tableId);
   } catch(error) {await tx.rollback();throw error;} finally {tx.close();}
  }
 };
}
