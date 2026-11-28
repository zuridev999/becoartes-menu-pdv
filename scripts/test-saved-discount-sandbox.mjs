import assert from 'node:assert/strict';
import {createClient} from '@libsql/client';
import {discountSchema,discountAuditSchema,createSavedDiscountService} from '../server/tables/saved-discount.mjs';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'discount-isolated-'));const url=`file:${join(dir,'test.db')}`;
let db=createClient({url}); let passes=0;const test=async(name,fn)=>{await fn();console.log('PASS',name);passes++;};
try {
 await db.batch(['CREATE TABLE tables(id TEXT PRIMARY KEY,status TEXT,qr_session_revision INTEGER)','CREATE TABLE table_payments(table_id TEXT,status TEXT,amount REAL)', 'CREATE TABLE orders(id TEXT PRIMARY KEY,table_id TEXT,status TEXT)','CREATE TABLE order_items(id TEXT PRIMARY KEY,order_id TEXT,quantity INTEGER,price_at_time REAL)',discountSchema,discountAuditSchema,"INSERT INTO tables VALUES('14','ordering',5),('15','ordering',2)","INSERT INTO orders VALUES('a','14','pending'),('b','15','pending')","INSERT INTO order_items VALUES('vodka','a',1,25.99),('other','b',1,25.99)"]);
 const owner={id:'owner',owner:true}; let svc=createSavedDiscountService({db,isOwner:s=>s?.owner===true});const input={tableId:'14',sessionRevision:5,amountCents:599,reason:'Ajuste solicitado pelo proprietário'};
 await test('owner saves 599 cents only table14',async()=>{assert.equal((await svc.save(input,owner)).amount_cents,599);assert.equal(await svc.read('15'),null);});
 await test('operator cannot add or remove',async()=>{for(const amountCents of [0,499]) await assert.rejects(svc.save({...input,amountCents,expectedRevision:1},{id:'operator'}),{statusCode:403});});
 await test('close/reopen service & DB preserves discount',async()=>{db.close();db=createClient({url});svc=createSavedDiscountService({db,isOwner:s=>s?.owner===true});assert.equal((await svc.read('14')).amount_cents,599);});
 await test('stale/repeated requests cannot overwrite',async()=>{await assert.rejects(svc.save(input,owner),{statusCode:409});});
 await test('negative, decimal and over-subtotal rejected',async()=>{for(const amountCents of [-1,5.99,9999])await assert.rejects(svc.save({...input,amountCents,expectedRevision:1},owner),{statusCode:400});});
 await test('server audit attributes owner, no extra rows from rejected writes',async()=>{const r=await db.execute('SELECT * FROM table_discount_audit');assert.equal(r.rows.length,1);assert.equal(r.rows[0].actor_id,'owner');});
 await test('new physical session cannot inherit old discount',async()=>{await db.execute("UPDATE tables SET qr_session_revision=6 WHERE id='14'");assert.equal(await svc.read('14'),null);await assert.rejects(svc.save({...input,expectedRevision:1},owner),{statusCode:409});});
 await test('available table rejects mutation',async()=>{await db.execute("UPDATE tables SET status='available' WHERE id='14'");await assert.rejects(svc.save({...input,sessionRevision:6},owner),{statusCode:409});});
 console.log(`${passes} tests passed. Synthetic fixture; no production access.`);
}finally{db.close();rmSync(dir,{recursive:true,force:true});}
