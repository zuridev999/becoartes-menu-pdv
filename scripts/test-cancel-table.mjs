import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
import { createCancelTable } from '../server/tables/cancel-table.mjs';

const dir = await mkdtemp(join(tmpdir(), 'pdv-cancel-table-'));
const db = createClient({url: 'file:' + join(dir, 'fixture.sqlite')});
let invalidations = 0;
const cancel = createCancelTable({ db, companyId: 'company', ensureTableAccess: async () => {},
  onCatalogChanged: () => invalidations++, dispatchCancellationAlerts: () => {} });
const owner = { id: 'os:owner', osRole: 'super_admin', name: 'Teste' };
const body = { tableId: 't', sessionRevision: 4, itemIds: ['i', 'j'], reasonCode: 'item_duplicado' };
const fails = status => err => err.statusCode === status;
const value = async sql => (await db.execute(sql)).rows[0][0];
try {
  await db.executeMultiple(`
    CREATE TABLE users(id,empresa_id,ativo,role);
    CREATE TABLE tables(id,number,status,current_seller_id,nickname,qr_flow_override,qr_session_revision);
    CREATE TABLE orders(id,table_id,status,total);
    CREATE TABLE order_items(id,order_id,product_id,quantity,price_at_time,selected_modifiers);
    CREATE TABLE customer_tabs(id,table_id,status,closed_at,closed_by_id,closed_by_name);
    CREATE TABLE table_payments(id,table_id,status);
    CREATE TABLE qr_payment_intents(id,table_id,status,applied_at,expires_at);
    CREATE TABLE lio_intents(id,table_id,status);
    CREATE TABLE menu(id,name);
    CREATE TABLE audit_logs(id PRIMARY KEY,action,details,table_number,origin,author_id,author_name,timestamp);
    CREATE TABLE service_requests(table_id,status);
    CREATE TABLE app_settings(key PRIMARY KEY,value,updated_at);
    CREATE TABLE estoque_produtos(id,empresa_id,quantidade_atual,estoque_minimo,status,updated_at);
    CREATE TABLE estoque_movimentacoes(id PRIMARY KEY,empresa_id,produto_id,tipo_movimentacao,quantidade,
      quantidade_anterior,quantidade_nova,custo_unitario_centavos,custo_total_centavos,metodo_custeio,
      custo_fonte,motivo,responsavel_id,created_at,order_id,order_item_id,origem,source_item_id,source_item_kind);
    INSERT INTO users VALUES ('owner','company',1,'super_admin');
    INSERT INTO tables VALUES ('t',1,'ordering','owner','teste',NULL,4);
    INSERT INTO orders VALUES ('o','t','waiting',12),('p','t','ready',12),('old','t','closed',30),('other','z','waiting',12);
    INSERT INTO order_items VALUES ('i','o','sku',1,12,'[]'),('j','p','sku',1,12,'[]'),('old','old','sku',1,30,'[]'),('other','other','sku',1,12,'[]');
    INSERT INTO menu VALUES ('sku','Produto');
    INSERT INTO customer_tabs(id,table_id,status) VALUES ('tab','t','open');
    INSERT INTO service_requests VALUES ('t','pending');
    INSERT INTO estoque_produtos VALUES ('stock','company',10,1,NULL,NULL);
    INSERT INTO estoque_movimentacoes(id,empresa_id,produto_id,tipo_movimentacao,quantidade,order_id,order_item_id,origem)
      VALUES ('m1','company','stock','saida',1,'o','i','pdv'),('m2','company','stock','saida',2,'p','j','pdv');
  `);
  await assert.rejects(cancel(body, {...owner, osRole:'admin'}), fails(403));
  await assert.rejects(cancel(body, {...owner, id:'unknown'}), fails(403));
  await assert.rejects(cancel({...body, reasonCode:''}, owner), fails(400));
  await assert.rejects(cancel({...body, sessionRevision:3}, owner), fails(409));
  await assert.rejects(cancel({...body, itemIds:['i']}, owner), fails(409));
  for (const [table, status] of [['table_payments','active'], ['qr_payment_intents','pending'], ['lio_intents','verified']]) {
    await db.execute({sql:`INSERT INTO ${table}(id,table_id,status) VALUES ('pay','t',?)`,args:[status]});
    await assert.rejects(cancel(body,owner),fails(409));
    await db.execute(`DELETE FROM ${table}`);
  }
  await db.execute("CREATE TRIGGER fail_release BEFORE UPDATE ON tables BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
  await assert.rejects(cancel(body,owner), /fixture failure/);
  assert.equal(await value('SELECT quantidade_atual FROM estoque_produtos'),10);
  assert.equal(await value('SELECT COUNT(*) FROM order_items'),4);
  assert.equal(await value('SELECT COUNT(*) FROM audit_logs'),0);
  await db.execute('DROP TRIGGER fail_release');
  await cancel(body,owner);
  await assert.rejects(cancel(body,owner),fails(409));
  assert.equal(await value('SELECT quantidade_atual FROM estoque_produtos'),13);
  assert.equal(await value("SELECT COUNT(*) FROM estoque_movimentacoes WHERE source_item_kind='cancel_reversal'"),2);
  assert.equal(await value('SELECT COUNT(*) FROM order_items'),2);
  assert.equal(await value("SELECT total FROM orders WHERE id='old'"),30);
  assert.equal(await value("SELECT status FROM orders WHERE id='other'"),'waiting');
  assert.equal(await value('SELECT status FROM tables'),'available');
  assert.equal(await value('SELECT qr_session_revision FROM tables'),5);
  assert.equal(await value('SELECT status FROM customer_tabs'),'closed');
  assert.equal(await value('SELECT status FROM service_requests'),'resolved');
  assert.equal(await value("SELECT count(*) FROM audit_logs WHERE action='order_item_cancelled' AND json_extract(details,'$.reasonCode')='item_duplicado' AND json_extract(details,'$.reasonNotes')=''"),2);
  assert.equal(invalidations,1);
  console.log('Cancelamento integral: permissões, motivos, pagamentos, rollback, estoque e repetição OK.');
} finally {
  db.close();
  await rm(dir, {recursive:true,force:true});
}
