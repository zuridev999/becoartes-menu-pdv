import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createClient } from '@libsql/client';
import { originSchema, becoartesInstallation } from '../server/origins/schema.mjs';
import { createOriginWriter, commissionOrigin } from '../server/origins/writer.mjs';
import {
  assertGrantActive,
  setJaxPdvGrant,
  jaxPdvGrantSchema,
  jaxPermissions,
} from '../server/jax/grants.mjs';
import { createJaxPdvCancellationService, jaxPdvReceiptSchema } from '../server/jax/cancellations.mjs';

const dir = await mkdtemp(join(tmpdir(), 'jax-pdv-cancel-'));
const url = 'file:' + join(dir, 'fixture.db');
const raw = createClient({ url }),
  other = createClient({ url });
const grant = {
  tenant: 'a',
  installation: becoartesInstallation,
  actorId: 'jax',
  ownerId: 'owner',
  credentialId: 'a'.repeat(64),
  grantId: randomUUID(),
  expectedGrantId: null,
  permissions: [...jaxPermissions],
  enabled: true,
};
const binding = { installation: grant.installation, empresaId: 'a', slug: 'becoartes' };
const reason = {
  reasonCode: 'correcao_administrativa',
  reasonLabel: 'Correção administrativa',
  reasonNotes: 'Teste sintético',
};
const principal = () => ({
  actorId: 'jax',
  empresaId: 'a',
  installation: grant.installation,
  credentialId: grant.credentialId,
  grantId: grant.grantId,
  grantVersion: grant.grantId,
  permissions: [...jaxPermissions],
  proofJti: randomUUID(),
  proofExpires: Date.now() + 20000,
  proofDigest: '3'.repeat(64),
});
const query = async (sql, args = []) => (await raw.execute({ sql, args })).rows[0];
const cmd = (operation, idempotencyKey, input) => ({
  operation,
  idempotencyKey,
  input: { ...reason, ...input },
});
const setGrant = async (props) => {
  const tx = await raw.transaction('write');
  try {
    await setJaxPdvGrant(tx, props);
    await tx.commit();
  } finally {
    tx.close();
  }
};
try {
  await raw.execute('PRAGMA journal_mode=WAL');
  await raw.executeMultiple(`
    CREATE TABLE empresas(id TEXT PRIMARY KEY,slug TEXT,status TEXT);
    CREATE TABLE users(id TEXT PRIMARY KEY,empresa_id TEXT,role TEXT,ativo INTEGER);
    CREATE TABLE estoque_produtos(id TEXT PRIMARY KEY,empresa_id TEXT,quantidade_atual REAL,estoque_minimo REAL,status TEXT,updated_at INTEGER);
    CREATE TABLE estoque_movimentacoes(id TEXT PRIMARY KEY,empresa_id TEXT,produto_id TEXT,tipo_movimentacao TEXT,quantidade REAL,quantidade_anterior REAL,
      quantidade_nova REAL,custo_unitario_centavos INTEGER,custo_total_centavos INTEGER,metodo_custeio TEXT,custo_fonte TEXT,motivo TEXT,responsavel_id TEXT,
      created_at INTEGER,closed_bill_id TEXT,order_id TEXT,order_item_id TEXT,origem TEXT,source_item_id TEXT,source_item_kind TEXT);
    CREATE TABLE fichas_tecnicas(id TEXT PRIMARY KEY,empresa_id TEXT,pdv_product_id TEXT);
    CREATE TABLE menu(id TEXT PRIMARY KEY,name TEXT,remote_stock_id TEXT,category_id TEXT,visible INTEGER,price REAL);
    CREATE TABLE orders(id TEXT PRIMARY KEY,created_by_id TEXT,table_id TEXT,status TEXT,total REAL);
    CREATE TABLE order_items(id TEXT PRIMARY KEY,order_id TEXT,product_id TEXT,quantity REAL,price_at_time REAL,selected_modifiers TEXT,notes TEXT);
    CREATE TABLE closed_bills(id TEXT PRIMARY KEY,seller_id TEXT);
    CREATE TABLE table_payments(id TEXT PRIMARY KEY,seller_id TEXT,applied_closed_bill_id TEXT,table_id TEXT,table_number INTEGER,status TEXT,
      cancelled_at TEXT,method TEXT,amount REAL);
    CREATE TABLE tables(id TEXT PRIMARY KEY,current_seller_id TEXT,status TEXT,number TEXT,nickname TEXT,qr_flow_override TEXT,qr_session_revision INTEGER);
    CREATE TABLE customer_tabs(id TEXT,table_id TEXT,status TEXT);
    CREATE TABLE service_requests(id TEXT,table_id TEXT,status TEXT);
    CREATE TABLE lio_intents(id TEXT,table_id TEXT,status TEXT);
    CREATE TABLE audit_logs(id TEXT PRIMARY KEY,action TEXT,details TEXT,table_number TEXT,origin TEXT,author_id TEXT,author_name TEXT,timestamp TEXT);
    CREATE TABLE app_settings(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT);
    INSERT INTO empresas VALUES ('a','becoartes','ativo'),('b','another','ativo');
    INSERT INTO users VALUES('jax','a','service_jax',1),('owner','a','super_admin',1),('operator','a','operator',1),('foreign','b','operator',1);
    INSERT INTO estoque_produtos VALUES('stock','a',90,1,NULL,NULL),('addon','a',90,0,NULL,NULL),('outside','b',85,1,NULL,NULL);
    INSERT INTO menu VALUES('good','Item','stock','cat',1,12),('addonSku','Adicional','addon','cat',1,2),('ambiguous','Ambíguo',NULL,'cat',1,10);
    INSERT INTO tables VALUES('T','os:operator','occupied','1','','',1);
  `);
  await raw.batch([...originSchema, ...jaxPdvReceiptSchema, ...jaxPdvGrantSchema], 'write');
  const commission = await raw.transaction('write');
  try {
    await commissionOrigin(commission, binding);
    await commission.commit();
  } finally {
    commission.close();
  }
  const writer = createOriginWriter(raw, binding);
  await writer.activate();
  await setGrant(grant);
  const db = writer.db;
  const modifier = JSON.stringify([
    { id: 'modifier', name: 'Adicional', linkedProductId: 'addonSku', price: 2 },
  ]);
  for (const id of ['whole', 'modify', 'split', 'ambiguous', 'rollback', 'cross', 'race']) {
    await db.batch(
      [
        { sql: "INSERT INTO orders VALUES(?,NULL,'T','pending',14)", args: [id] },
        {
          sql: 'INSERT INTO order_items VALUES(?,?,?,1,12,?,NULL)',
          args: ['i' + id, id, id === 'ambiguous' ? 'ambiguous' : 'good', modifier],
        },
      ],
      'write',
    );
  }
  const move = async (id, item, stock, kind, description, empresa = 'a') =>
    raw.execute({
      sql: `INSERT INTO estoque_movimentacoes
    (id,empresa_id,produto_id,order_id,order_item_id,origem,tipo_movimentacao,quantidade,custo_unitario_centavos,custo_total_centavos,
     source_item_kind,source_item_id,motivo,responsavel_id) VALUES(?,?,?,?,?,'pdv','saida',1,250,250,?,?,?,'operator')`,
      args: [
        id,
        empresa,
        stock,
        item,
        'i' + item,
        kind,
        kind === 'modifier' ? 'addonSku' : 'good',
        description,
      ],
    });
  for (const item of ['whole', 'modify', 'split', 'rollback', 'race']) {
    await move('sale' + item, item, 'stock', 'product', 'Item');
    await move('add' + item, item, 'addon', 'modifier', 'Item | Opcional Adicional');
  }
  await move('cross-movement', 'cross', 'outside', 'product', 'Item', 'b');
  for (const id of ['partial', 'qr_qrpay_a', 'pagbank_a', 'lio_ref', 'locked']) {
    await db.execute({
      sql: "INSERT INTO table_payments VALUES(?,'operator',NULL,'T',1,'active',NULL,'credit',10)",
      args: [id],
    });
  }
  await raw.execute("INSERT INTO lio_intents VALUES('lio_ref','T','done')");
  let afterCommit = 0;
  const service = createJaxPdvCancellationService({
    db,
    assertGrantActive,
    dispatchCancellationAlerts: () => {
      afterCommit++;
    },
  });
  const execute = (command, overrides = {}) => service.execute({ ...principal(), ...overrides }, command);
  const whole = cmd('cancel_order_item', 'w', { itemId: 'iwhole' });
  const payment = cmd('cancel_partial_payment', 'p', { paymentId: 'partial' });
  for (const id of ['qr_qrpay_a', 'pagbank_a', 'lio_ref'])
    await assert.rejects(execute(cmd('cancel_partial_payment', id, { paymentId: id })), {
      code: 'pdv_acquirer_required',
    });
  await raw.execute("INSERT INTO lio_intents VALUES('blocked','T','pending')");
  await assert.rejects(execute(payment), { code: 'pdv_terminal_payment_pending' });
  await raw.execute("DELETE FROM lio_intents WHERE id='blocked'");
  const paid = await execute(payment);
  assert.equal(paid.result.paymentId, 'partial');
  assert.equal(
    (await query('SELECT action FROM audit_logs WHERE id=?', [paid.result.nativeAuditIds[0]])).action,
    'partial_payment_cancelled',
  );
  assert.equal((await query("SELECT status FROM table_payments WHERE id='partial'")).status, 'cancelled');
  assert.equal((await execute(payment)).receiptId, paid.receiptId);
  await assert.rejects(execute(cmd('cancel_partial_payment', 'p', { paymentId: 'locked' })), {
    code: 'pdv_idempotency_conflict',
  });
  await assert.rejects(execute(cmd('cancel_order_item', 'bad', { itemId: 'iambiguous' })), {
    code: 'pdv_target_unavailable',
  });
  await raw.execute("INSERT INTO fichas_tecnicas VALUES('bad','b','good')");
  await assert.rejects(execute(whole), { code: 'pdv_target_unavailable' });
  await raw.execute("DELETE FROM fichas_tecnicas WHERE id='bad'");
  await assert.rejects(execute(cmd('cancel_order_item', 'bad2', { itemId: 'icross' })), {
    code: 'pdv_inventory_company_conflict',
  });
  await assert.rejects(execute(whole, { permissions: ['cancelTableItem'] }), { statusCode: 403 });
  await assert.rejects(execute(whole, { empresaId: 'b' }), { statusCode: 403 });
  const removed = await execute(whole);
  assert.equal(removed.result.itemId, 'iwhole');
  assert.equal(
    (await query('SELECT author_id FROM audit_logs WHERE id=?', [removed.result.nativeAuditIds[0]]))
      .author_id,
    'jax',
  );
  assert.equal(removed.result.inventoryReversalCount, 2);
  assert.equal((await execute(whole)).replayed, true);
  assert.equal((await query("SELECT count(*) n FROM order_items WHERE id='iwhole'")).n, 0);
  assert.equal(
    (
      await query(
        "SELECT count(*) n FROM estoque_movimentacoes WHERE source_item_kind='cancel_reversal' AND responsavel_id='jax' AND custo_unitario_centavos=250",
      )
    ).n,
    2,
  );
  assert.equal((await query("SELECT total FROM orders WHERE id='whole'")).total, 0);
  assert.equal(afterCommit, 1);
  const mod = await execute(cmd('cancel_item_modifier', 'm', { itemId: 'imodify', modifierId: 'modifier' }));
  assert.equal(mod.result.inventoryReversalCount, 1);
  assert.equal(
    (await query("SELECT selected_modifiers FROM order_items WHERE id='imodify'")).selected_modifiers,
    '[]',
  );
  assert.equal((await query("SELECT total FROM orders WHERE id='modify'")).total, 12);
  const split = await execute(
    cmd('cancel_item_product', 's', { itemId: 'isplit', keepModifierId: 'modifier' }),
  );
  assert.equal(split.result.inventoryReversalCount, 1);
  assert.equal(split.result.item.productId, 'addonSku');
  assert.equal(split.result.item.price, 2);
  assert.equal(
    (await query("SELECT order_item_id FROM estoque_movimentacoes WHERE id='addsplit'")).order_item_id,
    split.result.item.id,
  );
  await raw.execute(
    "CREATE TRIGGER injected_failure BEFORE INSERT ON pdv_jax_cancellation_receipts WHEN NEW.idempotency_key='rollback' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
  );
  await assert.rejects(execute(cmd('cancel_order_item', 'rollback', { itemId: 'irollback' })));
  assert.equal((await query("SELECT count(*) n FROM order_items WHERE id='irollback'")).n, 1);
  assert.equal(
    (await query("SELECT count(*) n FROM estoque_movimentacoes WHERE id='pdv_cancel_salerollback'")).n,
    0,
  );
  assert.equal((await query("SELECT count(*) n FROM audit_logs WHERE details LIKE '%irollback%'")).n, 0);
  assert.equal(afterCommit, 3);
  // Force the signed proof to expire after grant verification but before the transaction commits.
  const shortProof = { ...principal(), proofExpires: Date.now() + 100 };
  const slow = createJaxPdvCancellationService({
    db,
    assertGrantActive: async (tx, p, op) => {
      await assertGrantActive(tx, p, op);
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, p.proofExpires - Date.now() + 5)));
    },
  });
  await assert.rejects(
    slow.execute(shortProof, cmd('cancel_order_item', 'expired', { itemId: 'irollback' })),
    { code: 'pdv_proof_expired' },
  );
  assert.equal((await query("SELECT count(*) n FROM order_items WHERE id='irollback'")).n, 1);
  assert.equal(
    (await query("SELECT count(*) n FROM estoque_movimentacoes WHERE id='pdv_cancel_salerollback'")).n,
    0,
  );
  let started, release;
  const entered = new Promise((resolve) => (started = resolve)),
    proceed = new Promise((resolve) => (release = resolve));
  const racing = createJaxPdvCancellationService({
    db,
    assertGrantActive: async (tx, p, op) => {
      await assertGrantActive(tx, p, op);
      started();
      await proceed;
    },
  });
  const inFlight = racing.execute(principal(), cmd('cancel_order_item', 'r', { itemId: 'irace' }));
  await entered;
  await assert.rejects(other.execute('UPDATE pdv_jax_grants SET enabled=0'), /locked|busy/i);
  release();
  await inFlight;
  await setGrant({ ...grant, enabled: false, expectedGrantId: grant.grantId });
  await assert.rejects(execute(whole), { statusCode: 403 });
  assert.equal((await query('SELECT count(*) n FROM pdv_jax_cancellation_receipts')).n, 5);
  assert.equal(
    (await query("SELECT quantidade_atual FROM estoque_produtos WHERE empresa_id='b'")).quantidade_atual,
    85,
  );
  assert.equal((await query("SELECT COUNT(*) n FROM audit_logs WHERE author_id IS NOT 'jax'")).n, 0);
  console.log(
    'OK: four native PDV commands, linked historical menu, permissions, grant/write lock, cross-company refusal, acquirers, receipts and atomic stock reversals.',
  );
} finally {
  raw.close();
  other.close();
  await rm(dir, { recursive: true, force: true });
}
