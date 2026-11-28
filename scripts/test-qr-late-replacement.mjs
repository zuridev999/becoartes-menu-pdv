import assert from 'node:assert/strict';
import {createClient} from '@libsql/client';
import {createQrPaymentServices,qrPaymentSchema,qrPaymentActiveIndex} from '../server/payments/qr-payments.mjs';
import {discountSchema,discountAuditSchema,createSavedDiscountService} from '../server/tables/saved-discount.mjs';
import {qrDiscountGuards,assertNoPendingQrDiscount} from '../server/tables/qr-discount-guards.mjs';
const db=createClient({url:`file:/tmp/qr-discount-${process.pid}.db`});
await db.batch([qrPaymentSchema,qrPaymentActiveIndex,discountSchema,discountAuditSchema,
'CREATE TABLE tables(id TEXT PRIMARY KEY,number INTEGER,status TEXT,qr_session_revision INTEGER)',
'CREATE TABLE orders(id TEXT PRIMARY KEY,table_id TEXT,status TEXT)',
'CREATE TABLE order_items(id TEXT PRIMARY KEY,order_id TEXT,quantity INTEGER,price_at_time REAL,selected_modifiers TEXT)',
'CREATE TABLE app_settings(key TEXT PRIMARY KEY,value TEXT)',
'CREATE TABLE discount_close_guards(id TEXT PRIMARY KEY,valid INTEGER CHECK(valid=1))',
'CREATE TABLE table_payments(id TEXT PRIMARY KEY,table_id TEXT,table_number INTEGER,seller_id TEXT,seller_name TEXT,method TEXT,amount REAL,status TEXT,created_at TEXT)',
'CREATE TABLE customer_tabs(id TEXT PRIMARY KEY,status TEXT,paid_at TEXT)',
'CREATE TABLE audit_logs(id TEXT PRIMARY KEY,action TEXT,details TEXT,table_number TEXT,origin TEXT,author_name TEXT,timestamp TEXT)',
"INSERT INTO tables VALUES('14',14,'ordering',1)","INSERT INTO tables VALUES('15',15,'ordering',1)",
"INSERT INTO orders VALUES('o','14','pending')","INSERT INTO order_items VALUES('i','o',1,25.99,'[]')",
`INSERT INTO app_settings VALUES('settings','{"serviceTax":13}')`,"INSERT INTO customer_tabs VALUES('tab','open',NULL)"],'write');
const discounts=createSavedDiscountService({db,isOwner:()=>true,assertNoPendingQr:assertNoPendingQrDiscount});
await discounts.save({tableId:'14',sessionRevision:1,amountCents:599,reason:'test'}, {id:'owner'});
let mutation=null;
const canonical=async()=>{
 const items=(await db.execute('SELECT * FROM order_items')).rows;
 const d=await discounts.read('14');
 const session=(await db.execute("SELECT qr_session_revision n FROM tables WHERE id='14'")).rows[0].n;
 const paid=Math.round(Number((await db.execute("SELECT COALESCE(SUM(amount),0) n FROM table_payments WHERE status='active'")).rows[0].n)*100);
 const subtotal=items.reduce((s,i)=>s+Math.round(i.price_at_time*100)*i.quantity,0);
 const result={paymentItemSnapshot:items,settingsSnapshot:'{"serviceTax":13}',tableSessionRevision:session,discountRevision:Number(d?.revision||0),discountCents:Number(d?.amount_cents||0),paidCents:paid,subtotalCents:subtotal,serviceFeeCents:Math.round(subtotal*.13),balanceCents:Math.max(0,subtotal+Math.round(subtotal*.13)-Number(d?.amount_cents||0)-paid)};
 if(mutation){const m=mutation;mutation=null;await db.execute(m);}
 return result;
};
const service=createQrPaymentServices({db,authorize:async()=>({tableId:'14',tabId:'tab'}),getItems:async()=>(await db.execute('SELECT id,quantity,price_at_time price FROM order_items')).rows,getCanonicalBalance:canonical,snapshotGuards:qrDiscountGuards,provider:'simulator',localDatabase:true});
const input={method:'pix',expectedAmount:23.38,customer:{name:'Test',email:'test@example.com',taxId:'52998224725'}};
assert.equal((await service.summary({})).balance,23.38);
assert.equal((await service.summary({})).discount,5.99);
assert.equal(await discounts.read('15'),null);
mutation="UPDATE table_session_discounts SET revision=2,amount_cents=500 WHERE table_id='14'";
await assert.rejects(service.create(input),e=>e.statusCode===409);
assert.equal((await db.execute('SELECT count(*) n FROM qr_payment_intents')).rows[0].n,0);
await db.execute("UPDATE table_session_discounts SET revision=1,amount_cents=599 WHERE table_id='14'");
const a=await service.create(input);assert.equal(a.amount,23.38);assert.equal((await service.create(input)).id,a.id);
await assert.rejects(discounts.save({tableId:'14',sessionRevision:1,amountCents:500,expectedRevision:1,reason:'test'},{id:'owner'}),e=>e.statusCode===409);
await service.abandon({intentId:a.id});
await assert.rejects(discounts.save({tableId:'14',sessionRevision:1,amountCents:500,expectedRevision:1,reason:'test'},{id:'owner'}),e=>e.statusCode===409);
const b=await service.create(input);
await db.execute("UPDATE order_items SET price_at_time=1 WHERE id='i'");
assert.equal((await service.simulate({intentId:a.id,outcome:'paid'})).status,'review');
assert.equal((await service.simulate({intentId:a.id,outcome:'paid'})).status,'review');
const records=(await db.execute('SELECT id,status,review_reason FROM qr_payment_intents')).rows;
assert.equal(records.find(r=>r.id===a.id).status,'review_required');
assert.ok(records.find(r=>r.id===a.id).review_reason);
assert.equal(records.find(r=>r.id===b.id).status,'pending');
assert.equal((await db.execute('SELECT count(*) n FROM table_payments')).rows[0].n,0);
assert.equal((await db.execute("SELECT count(*) n FROM audit_logs WHERE action='qr_payment_review'")).rows[0].n,1);
const summary=await service.summary({});assert.equal(summary.intent.id,a.id);assert.equal(summary.intent.needsReview,true);assert.equal(summary.otherIntents[0].id,b.id);
assert.equal((await service.create(input)).id,a.id);
await assert.rejects(discounts.save({tableId:'14',sessionRevision:1,amountCents:0,expectedRevision:1,reason:'test'},{id:'owner'}),e=>e.statusCode===409);
console.log('PASS late captured A review, B preserved, audit idempotent, both surfaced, create+discount blocked');
db.close();
