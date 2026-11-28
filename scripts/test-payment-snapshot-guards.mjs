import assert from 'node:assert/strict';import {createClient} from '@libsql/client';import {paymentSnapshotGuards} from '../server/tables/payment-snapshot-guards.mjs';
const db=createClient({url:'file::memory:'});
try{
 await db.batch(['CREATE TABLE discount_close_guards(id TEXT PRIMARY KEY,valid INTEGER NOT NULL CHECK(valid=1))','CREATE TABLE app_settings(key TEXT PRIMARY KEY,value TEXT)','CREATE TABLE orders(id TEXT PRIMARY KEY,table_id TEXT,status TEXT)','CREATE TABLE order_items(id TEXT PRIMARY KEY,order_id TEXT,quantity INTEGER,price_at_time REAL,selected_modifiers TEXT)','CREATE TABLE payments(id TEXT PRIMARY KEY,amount INTEGER)',"INSERT INTO app_settings VALUES('settings','{\"serviceTax\":13}')","INSERT INTO orders VALUES('o','14','pending')","INSERT INTO order_items VALUES('i','o',1,25.99,'[]')"]);
 const snapshot=(await db.execute('SELECT * FROM order_items')).rows;const settingsSnapshot='{"serviceTax":13}';
 const write=async()=>{const g=paymentSnapshotGuards({key:'p',tableId:'14',items:snapshot,settingsSnapshot});return db.batch([...g.checks,{sql:"INSERT INTO payments VALUES('p',1999)",args:[]},...g.cleanup],'write');};
 const cases=[
 ['removal',"DELETE FROM order_items WHERE id='i'","INSERT INTO order_items VALUES('i','o',1,25.99,'[]')"],
 ['quantity',"UPDATE order_items SET quantity=2 WHERE id='i'","UPDATE order_items SET quantity=1 WHERE id='i'"],
 ['price',"UPDATE order_items SET price_at_time=10 WHERE id='i'","UPDATE order_items SET price_at_time=25.99 WHERE id='i'"],
 ['modifiers',`UPDATE order_items SET selected_modifiers='[{"price":5}]' WHERE id='i'`,"UPDATE order_items SET selected_modifiers='[]' WHERE id='i'"],
 ['add item',"INSERT INTO order_items VALUES('j','o',1,1,'[]')","DELETE FROM order_items WHERE id='j'"],
 ['order closed',"UPDATE orders SET status='closed' WHERE id='o'","UPDATE orders SET status='pending' WHERE id='o'"],
 ['transfer',"UPDATE orders SET table_id='15' WHERE id='o'","UPDATE orders SET table_id='14' WHERE id='o'"],
 ['tax change',`UPDATE app_settings SET value='{"serviceTax":0}' WHERE key='settings'`,`UPDATE app_settings SET value='${settingsSnapshot}' WHERE key='settings'`]
 ];
 for(const [name,change,restore] of cases){await db.execute(change);await assert.rejects(write());assert.equal((await db.execute('SELECT count(*) n FROM payments')).rows[0].n,0);assert.equal((await db.execute('SELECT count(*) n FROM discount_close_guards')).rows[0].n,0);await db.execute(restore);console.log('PASS atomic refusal',name);}
 await write();assert.equal((await db.execute('SELECT amount FROM payments')).rows[0].amount,1999);console.log('PASS unchanged snapshot allows payment');
}finally{db.close();}
