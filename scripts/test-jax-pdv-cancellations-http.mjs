import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { commissionOrigin, createOriginWriter } from '../server/origins/writer.mjs';
import { setJaxPdvGrant } from '../server/jax/grants.mjs';

const script = fileURLToPath(new URL('../server/bff.mjs', import.meta.url));
const dir = await mkdtemp(join(tmpdir(), 'jax-pdv-http-'));
const url = pathToFileURL(join(dir, 'synthetic.sqlite')).href;
const db = createClient({ url });
const tenant = 'empresa_a', actorId = 'technical_a', ownerId = 'owner_a';
const installation = 'becoartes-operational';
const permissions = ['cancelPayment', 'cancelTableItem', 'cancelTableItemAsOwner', 'viewOtherOperatorTables'];
const grantId = randomUUID();
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const credentialId = hash(publicKey.export({ type: 'spki', format: 'der' }));
const publicKeyFile = join(dir, 'synthetic-public.pem');
const reason = {reasonCode:'correcao_administrativa', reasonLabel:'Correção administrativa', reasonNotes:'Correção de lançamento sintético.'};
const path = '/api/jax/pdv/cancellations';
let child;
let baseUrl;
let port;

function hash(data) {
  return createHash('sha256').update(data).digest('hex');
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

function token(body, overrides = {}) {
  const header = { alg:'EdDSA', typ:'jax-pdv-command+jwt' };
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss:'jax-dot', sub:'jax-dot', aud:'urn:becoartes:pdv:cancellations:v1', tenant,
    installation, scope:'pdv.cancellations', grantId, grantVersion:grantId, credentialId,
    actorId, operation:body.operation, permissions:body.operation === 'cancel_partial_payment'
      ? ['cancelPayment'] : ['cancelTableItem','cancelTableItemAsOwner'], digest:hash(JSON.stringify(canonical(body))),
    jti:randomUUID(), iat:now, exp:now + 55, ...overrides };
  const payload = [header,claims].map(obj => Buffer.from(JSON.stringify(obj)).toString('base64url')).join('.');
  return payload + '.' + sign(null, Buffer.from(payload), privateKey).toString('base64url');
}

function command(operation, ids, key = randomUUID()) {
  return {operation, idempotencyKey:key, input:{...reason, ...ids}};
}

async function post(body, proof = token(body)) {
  const response = await fetch(baseUrl + path, {
    method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer ' + proof},
    body:JSON.stringify(body), signal:AbortSignal.timeout(8000),
  });
  return {status:response.status, data:await response.json()};
}

async function success(body) {
  const reply = await post(body);
  assert.equal(reply.status, 200, JSON.stringify(reply));
  return reply.data;
}

async function rejection(body, statuses, proof) {
  const reply = await post(body, proof);
  assert.ok(statuses.includes(reply.status), JSON.stringify(reply));
  return reply.data;
}

const query = async (sql, ...args) => (await db.execute({sql,args})).rows;
const scalar = async (sql, ...args) => Object.values((await query(sql,...args))[0])[0];
const stock = id => scalar('SELECT quantidade_atual FROM estoque_produtos WHERE id=?', id);
const total = order => scalar('SELECT total FROM orders WHERE id=?', order);
const receipts = () => scalar('SELECT count(*) FROM pdv_jax_cancellation_receipts');
const write = (sql, ...args) => ({sql,args});

async function freePort() {
  const socket = createServer();
  await new Promise((resolve,reject) => socket.once('error',reject).listen(0,'127.0.0.1',resolve));
  const address = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return address.port;
}

async function boot(commissioned) {
  const env = {
    PATH:process.env.PATH, BFF_LISTEN_HOST:'127.0.0.1', PORT:String(port), TURSO_DATABASE_URL:url,
    OS_EMPRESA_ID:tenant, OS_TENANT_SLUG:'becoartes', OS_SYSTEM_USER_ID:actorId,
    DEFAULT_MANAGER_PIN:'100001', DEFAULT_OPERATOR_PIN:'100002', TABLET_SETUP_PIN:'100003',
    COMANDA_ACCESS_PIN:'100004', BFF_SESSION_SECRET:'synthetic-only-http-fixture',
    CASH_SANDBOX_MODE:'1', QR_PAYMENTS_PROVIDER:'disabled', INVENTORY_RECONCILIATION_DISABLED:'1',
    DELIVERY_OS_CRM_SYNC:'disabled', OS_CHECKLIST_ALERTS_URL:baseUrl + '/fixture/no-checklists',
    BFF_DATABASE_BOOTSTRAP:commissioned ? 'validate' : '',
    PDV_ORIGIN_INSTALLATION:commissioned ? installation : '',
    JAX_PDV_CANCELLATIONS_ENABLED:commissioned ? 'true' : 'false',
    JAX_PDV_PUBLIC_KEY_FILE:publicKeyFile, JAX_PDV_PUBLIC_KEY_SHA256:credentialId,
  };
  child = spawn(process.execPath,[script],{cwd:dir,env,stdio:['ignore','pipe','pipe']});
  let diagnostics = '';
  for (const stream of [child.stdout,child.stderr]) {
    stream.on('data',chunk => { diagnostics = (diagnostics + chunk).slice(-4000); });
  }
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline && child.exitCode === null && child.signalCode === null) {
    try {
      const response = await fetch(baseUrl + '/api/health', {signal:AbortSignal.timeout(1000)});
      if (response.ok && (await response.json()).status === 'healthy') return;
    } catch { /* BFF opens the socket after initializing local services. */ }
    await delay(80);
  }
  throw new Error('Synthetic BFF startup failed. ' + diagnostics);
}

async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const ended = new Promise(resolve => child.once('exit',resolve));
    child.kill('SIGTERM');
    await ended;
  }
}

async function inWriteTransaction(work) {
  const tx = await db.transaction('write');
  try { await work(tx); await tx.commit(); }
  catch (error) { await tx.rollback(); throw error; }
  finally { tx.close(); }
}

async function seed() {
  const binding = {installation, empresaId:tenant, slug:'becoartes'};
  await db.execute('CREATE TABLE IF NOT EXISTS empresas(id TEXT PRIMARY KEY,slug TEXT,status TEXT)');
  await db.batch([
    write("INSERT INTO empresas VALUES(?, 'becoartes','ativo'),('empresa_b','outra','ativo')",tenant),
    write("INSERT INTO users(id,empresa_id,nome,role,ativo) VALUES(?,?,'Titular','super_admin',1),(?,?,'Jax','service_jax',1),('person_b','empresa_b','Pessoa B','operator',1)",ownerId,tenant,actorId,tenant),
    write("INSERT INTO categories(id,name) VALUES('cat','Synthetic')"),
    write("INSERT INTO tables(id,number,status) VALUES('table_a','91','occupied'),('table_b','92','occupied')"),
    write("INSERT INTO estoque_produtos(id,empresa_id,nome,quantidade_atual,estoque_minimo) VALUES('base',?,'Base',10,0),('extra',?,'Adicional',7,0),('stock_b','empresa_b','B',41,0)",tenant,tenant),
    write("INSERT INTO table_payments(id,table_id,table_number,seller_id,method,amount) VALUES('foreign_payment','table_b',92,'os:person_b','Dinheiro',39)"),
    write("INSERT INTO orders(id,table_id,total,status,created_by_id) VALUES('foreign_order','table_b',23,'open','os:person_b')"),
    write("INSERT INTO menu(id,name,price,category_id,remote_stock_id) VALUES('foreign_sku','B',23,'cat','stock_b')"),
    write("INSERT INTO order_items(id,order_id,product_id,quantity,price_at_time,selected_modifiers) VALUES('foreign_item','foreign_order','foreign_sku',1,23,'[]')"),
  ], 'write');
  await inWriteTransaction(tx => commissionOrigin(tx,binding));
  const writer = createOriginWriter(db,binding);
  await writer.activate();
  const scoped = writer.db;
  await scoped.batch([
    write("INSERT INTO menu(id,name,price,category_id,visible,remote_stock_id) VALUES('base_sku','Base',15,'cat',1,'base'),('extra_sku','Adicional',4,'cat',1,'extra')"),
    write("INSERT INTO table_payments(id,table_id,table_number,seller_id,method,amount,status) VALUES('local_payment','table_a',91,?,'Dinheiro',21,'active'),('qr_qrpay_online','table_a',91,'pagbank','PIX',7,'active')",'os:'+ownerId),
  ],'write');

  const priorStock = {base:15,extra:9};
  const modifier = {id:'add_1',name:'Adicional',price:4,linkedProductId:'extra_sku'};
  for (const [id, quantity, modifiers] of [['whole',2,[]],['minus_extra',1,[modifier]],['keep_extra',1,[modifier]],['rollback',1,[]]]) {
    const sum = quantity * (15 + (modifiers.length ? 4 : 0));
    await scoped.batch([
      write("INSERT INTO orders(id,table_id,total,status,created_by_id) VALUES(?, 'table_a',?, 'open',?)",'order_'+id,sum,'os:'+ownerId),
      write('INSERT INTO order_items(id,order_id,product_id,quantity,price_at_time,selected_modifiers) VALUES(?,?,?, ?,15,?)',id,'order_'+id,'base_sku',quantity,JSON.stringify(modifiers)),
    ],'write');
    for (const [source,qty,kind,description] of [
      ['base',quantity,'product','Saída sintética'], ...(modifiers.length ? [['extra',quantity,'modifier','Saída sintética | Opcional Adicional']] : []),
    ]) {
      await db.execute(write("INSERT INTO estoque_movimentacoes(id,empresa_id,produto_id,tipo_movimentacao,quantidade,quantidade_anterior,quantidade_nova,custo_unitario_centavos,custo_total_centavos,motivo,responsavel_id,created_at,order_id,order_item_id,origem,source_item_id,source_item_kind) VALUES(?,?,?,'saida',?,?,?,120,?,?,?,1,?,?,'pdv',?,?)",
        id+'_'+source,tenant,source,qty,priorStock[source],priorStock[source]-qty,120*qty,description,ownerId,'order_'+id,id,source+'_sku',kind));
      priorStock[source] -= qty;
    }
  }
  await inWriteTransaction(tx => setJaxPdvGrant(tx,{tenant,installation,actorId,credentialId,grantId,permissions,
    enabled:true,expectedGrantId:null,ownerId}));
}

async function assertSqlEffectOnce(body, expectedReversals) {
  const before = await receipts();
  const initial = await success(body);
  const after = await query('SELECT * FROM pdv_jax_cancellation_receipts');
  assert.equal(after.length, before + 1);
  const stored = after.find(row => row.idempotency_key === body.idempotencyKey);
  assert.ok(stored?.receipt_id);
  assert.equal(stored.empresa_id,tenant);
  assert.equal(stored.actor_id,actorId);
  assert.equal(stored.grant_id,grantId);
  assert.equal(stored.credential_id,credentialId);
  assert.equal(stored.operation,body.operation);
  assert.equal(initial.receiptId,stored.receipt_id);
  assert.equal(initial.replayed,false);
  const auditBeforeReplay = await scalar('SELECT count(*) FROM audit_logs');
  const snapshot = await stocksAndBalances();
  const replay = await success(body);
  assert.equal(replay.receiptId,stored.receipt_id);
  assert.equal(replay.replayed,true);
  assert.deepEqual(replay.result,initial.result);
  assert.equal(await receipts(),before + 1);
  assert.deepEqual(await stocksAndBalances(),snapshot);
  assert.equal(await scalar('SELECT count(*) FROM audit_logs'),auditBeforeReplay);
  const reversals = await query("SELECT id,produto_id,quantidade,responsavel_id FROM estoque_movimentacoes WHERE source_item_kind='cancel_reversal' ORDER BY id");
  assert.deepEqual(reversals.map(row => row.id),expectedReversals.toSorted());
  assert.ok(reversals.every(row => row.responsavel_id === actorId),'A reversão precisa identificar o autor técnico.');
  return stored.receipt_id;
}

async function stocksAndBalances() {
  return {
    stocks:await query('SELECT id,quantidade_atual FROM estoque_produtos ORDER BY id'),
    movements:await query('SELECT id,quantidade,order_item_id FROM estoque_movimentacoes ORDER BY id'),
    payments:await query('SELECT id,status,cancelled_at FROM table_payments ORDER BY id'),
    orders:await query('SELECT id,status,total FROM orders ORDER BY id'),
    items:await query('SELECT id,product_id,selected_modifiers FROM order_items ORDER BY id'),
  };
}

try {
  await writeFile(publicKeyFile, publicKey.export({format:'pem',type:'spki'}),{mode:0o600});
  await db.execute('PRAGMA journal_mode=WAL');
  port = await freePort();
  baseUrl = 'http://127.0.0.1:' + port;
  await boot(false);
  await stop();
  await seed();
  await boot(true);

  const pay = command('cancel_partial_payment',{paymentId:'local_payment'});
  const before = await stocksAndBalances();
  const online = command('cancel_partial_payment',{paymentId:'qr_qrpay_online'});
  assert.equal((await rejection(online,[409])).error,'pdv_acquirer_required');
  const foreign = command('cancel_partial_payment',{paymentId:'foreign_payment'});
  assert.equal((await rejection(foreign,[404])).error,'pdv_target_unavailable');
  assert.equal((await rejection(command('cancel_order_item',{itemId:'foreign_item'}),[404])).error,'pdv_target_unavailable');
  await rejection(pay,[401,403],token(pay,{tenant:'empresa_b'}));
  await rejection(pay,[401,403],token(pay,{permissions:['cancelTableItem']}));
  assert.deepEqual(await stocksAndBalances(),before);
  assert.equal(await receipts(),0);

  // An unassigned historical row in the same order must block mutation of that order.
  await db.execute(write("INSERT INTO order_items(id,order_id,product_id,quantity,price_at_time,selected_modifiers) VALUES('legacy','order_minus_extra','base_sku',1,15,'[]')"));
  const mixed = command('cancel_item_modifier',{itemId:'minus_extra',modifierId:'add_1'});
  const beforeMixed = await stocksAndBalances();
  assert.equal((await rejection(mixed,[409])).error,'pdv_order_company_conflict');
  assert.deepEqual(await stocksAndBalances(),beforeMixed);
  assert.equal(await receipts(),0);
  await db.execute("DELETE FROM order_items WHERE id='legacy'");

  const due = () => scalar(`SELECT (SELECT SUM(total) FROM orders WHERE table_id='table_a')
    - (SELECT SUM(amount) FROM table_payments WHERE table_id='table_a' AND status='active')`);
  const startDue = await due();
  const paymentReceipt = await assertSqlEffectOnce(pay,[]);
  assert.equal(await due(),startDue + 21);
  assert.equal(await scalar("SELECT status FROM table_payments WHERE id='qr_qrpay_online'"),'active');
  assert.equal(await scalar("SELECT status FROM table_payments WHERE id='local_payment'"),'cancelled');
  await rejection({...pay,input:{...pay.input,reasonNotes:'Outro ajuste sintético.'}},[409]);

  const whole = command('cancel_order_item',{itemId:'whole'});
  const wholeReceipt = await assertSqlEffectOnce(whole,['pdv_cancel_whole_base']);
  assert.equal(await scalar("SELECT count(*) FROM order_items WHERE id='whole'"),0);
  assert.equal(await total('order_whole'),0);
  assert.equal(await stock('base'),12);

  const modifier = command('cancel_item_modifier',{itemId:'minus_extra',modifierId:'add_1'});
  const modifierReceipt = await assertSqlEffectOnce(modifier,['pdv_cancel_whole_base','pdv_cancel_minus_extra_extra']);
  assert.equal(await stock('extra'),8);
  assert.equal(await stock('base'),12);
  assert.equal(await total('order_minus_extra'),15);
  assert.deepEqual(JSON.parse(await scalar("SELECT selected_modifiers FROM order_items WHERE id='minus_extra'")),[]);

  const product = command('cancel_item_product',{itemId:'keep_extra',keepModifierId:'add_1'});
  const productReceipt = await assertSqlEffectOnce(product,['pdv_cancel_whole_base','pdv_cancel_minus_extra_extra','pdv_cancel_keep_extra_base']);
  const splitId = 'split:keep_extra:add_1';
  assert.equal(await stock('base'),13);
  assert.equal(await stock('extra'),8);
  assert.equal(await total('order_keep_extra'),4);
  const [split] = await query('SELECT product_id,quantity,price_at_time FROM order_items WHERE id=?',splitId);
  assert.deepEqual([split.product_id,split.quantity,split.price_at_time],['extra_sku',1,4]);
  assert.equal(await scalar("SELECT order_item_id FROM estoque_movimentacoes WHERE id='keep_extra_extra'"),splitId);
  assert.equal(await scalar("SELECT empresa_id FROM pdv_record_origins WHERE record_id=? AND source_table='order_items'",splitId),tenant);
  assert.equal(new Set([paymentReceipt,wholeReceipt,modifierReceipt,productReceipt]).size,4);

  const operations = ['partial_payment_cancelled','order_item_cancelled','order_modifier_cancelled','order_item_product_cancelled_modifier_kept'];
  const auditRows = await query("SELECT action,details,author_id FROM audit_logs WHERE action IN (?,?,?,?)", ...operations);
  assert.deepEqual(auditRows.map(row => row.action).toSorted(),operations.toSorted());
  for (const row of auditRows) {
    assert.equal(row.author_id, actorId);
    assert.equal(JSON.parse(row.details).reasonCode, reason.reasonCode);
  }
  await stop();
  await boot(true);
  const replayAfterRestart = await success(product);
  assert.equal(replayAfterRestart.replayed,true);
  assert.equal(replayAfterRestart.receiptId,productReceipt);
  assert.equal(await receipts(),4);

  // Abort a statement inside the cancellation so a partial stock reversal cannot survive.
  const failing = command('cancel_order_item',{itemId:'rollback'});
  const saved = await stocksAndBalances();
  const logs = await scalar('SELECT count(*) FROM audit_logs');
  await db.execute("CREATE TRIGGER synthetic_abort BEFORE DELETE ON order_items WHEN OLD.id='rollback' BEGIN SELECT RAISE(ABORT,'fixture abort'); END");
  await rejection(failing,[409,500,503]);
  assert.deepEqual(await stocksAndBalances(),saved);
  assert.equal(await scalar('SELECT count(*) FROM audit_logs'),logs);
  assert.equal(await receipts(),4);
  await db.execute('DROP TRIGGER synthetic_abort');
  const sameProof = token(failing);
  const completed = await post(failing,sameProof);
  assert.equal(completed.status,200,JSON.stringify(completed));
  assert.equal(await stock('base'),14);
  assert.equal(await receipts(),5);
  await rejection(failing,[409],sameProof);
  assert.equal(await receipts(),5);
  assert.equal(await stock('stock_b'),41);
  assert.equal(await total('foreign_order'),23);
  assert.equal(await scalar("SELECT status FROM table_payments WHERE id='foreign_payment'"),'active');

  await inWriteTransaction(tx => setJaxPdvGrant(tx,{tenant,installation,actorId,credentialId,permissions,
    grantId:randomUUID(),enabled:false,expectedGrantId:grantId,ownerId}));
  await rejection(pay,[401,403]);
  assert.equal(await receipts(),5);
  console.log('OK: quatro cancelamentos por HTTP no BFF local, duas empresas, saldo/estoque, estorno online recusado, recibos únicos, repetição, rollback e revogação.');
} finally {
  await stop();
  db.close();
  await rm(dir,{recursive:true,force:true});
}
