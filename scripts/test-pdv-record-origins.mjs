import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createClient } from '@libsql/client';
import { becoartesInstallation, originSchema, originSources } from '../server/origins/schema.mjs';
import { createOriginWriter } from '../server/origins/writer.mjs';

import { commissionTarget } from '../server/origins/commission-target.mjs';

assert.equal(commissionTarget('http://becoartes-libsql:8080').href, 'http://becoartes-libsql:8080/');
assert.equal(commissionTarget('libsql://synthetic.invalid').hostname, 'synthetic.invalid');
for (const unsafe of ['http://other:8080/', 'http://becoartes-libsql:80/', 'http://becoartes-libsql:8080/other',
  'https://fixture.invalid/?query=1', 'https://u:p@fixture.invalid/', 'file:/tmp/unapproved']) {
  assert.throws(() => commissionTarget(unsafe));
}

const dir = await mkdtemp(join(tmpdir(), 'pdv-origin-test-')),
  file = join(dir, 'fixture.sqlite');
const config = { url: pathToFileURL(file).href };
const raw = createClient(config),
  other = createClient(config);
const binding = { installation: becoartesInstallation, empresaId: 'tenantA', slug: 'becoartes' };
const ids = async (table, db = raw) =>
  (
    await db.execute({
      sql: 'SELECT record_id FROM pdv_record_origins WHERE source_table=? ORDER BY record_id',
      args: [table],
    })
  ).rows.map((row) => row.record_id);
const count = async (sql, db = raw) => Number((await db.execute(sql)).rows[0].n);
try {
  await raw.execute('PRAGMA journal_mode=WAL');
  await raw.executeMultiple(`
    CREATE TABLE empresas(id TEXT PRIMARY KEY,slug TEXT,status TEXT);
    CREATE TABLE users(id TEXT PRIMARY KEY,empresa_id TEXT);
    CREATE TABLE estoque_produtos(id TEXT PRIMARY KEY,empresa_id TEXT);
    CREATE TABLE fichas_tecnicas(id TEXT PRIMARY KEY,empresa_id TEXT,pdv_product_id TEXT);
    CREATE TABLE menu(id TEXT PRIMARY KEY,name TEXT,remote_stock_id TEXT);
    CREATE TABLE orders(id TEXT PRIMARY KEY,created_by_id TEXT);
    CREATE TABLE order_items(id TEXT PRIMARY KEY,order_id TEXT,product_id TEXT);
    CREATE TABLE closed_bills(id TEXT PRIMARY KEY,seller_id TEXT);
    CREATE TABLE table_payments(id TEXT PRIMARY KEY,seller_id TEXT,applied_closed_bill_id TEXT);
    CREATE TABLE estoque_movimentacoes(empresa_id TEXT,produto_id TEXT,origem TEXT,closed_bill_id TEXT,order_id TEXT,order_item_id TEXT);
    INSERT INTO estoque_movimentacoes VALUES('tenantB','stockB','pdv','foreignBill','foreignOrder','foreignItem');
    INSERT INTO empresas VALUES ('tenantA','becoartes','ativo'),('tenantB','outra','ativo');
    INSERT INTO users VALUES ('alice','tenantA'),('bob','tenantB');
    INSERT INTO estoque_produtos VALUES ('stockA','tenantA'),('stockB','tenantB');
    INSERT INTO menu VALUES ('historic','old',NULL),('historicDelete','old',NULL);
    INSERT INTO orders VALUES ('legacyOrder',NULL);
  `);
  await raw.batch(originSchema, 'write');
  const scoped = createOriginWriter(raw, binding);
  await assert.rejects(scoped.activate(), /uncommissioned/);
  const invoke = (id) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        ['scripts/commission-pdv-origin-local.mjs', file, id, '--commission-local'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      ),
    );
  assert.throws(() => invoke('tenantB'), /failed/i);
  assert.equal(invoke('tenantA').commissioned, true);
  assert.equal(invoke('tenantA').commissioned, false);
  await assert.rejects(raw.execute("UPDATE pdv_origin_installations SET empresa_id='tenantB'"), /immutable/);
  await assert.rejects(
    raw.execute(
      "INSERT OR REPLACE INTO pdv_origin_installations VALUES('becoartes-operational','tenantB','2021-01-01')",
    ),
    /existing/,
  );
  await scoped.activate();
  const { db } = scoped;
  const wrong = createOriginWriter(other, { ...binding, empresaId: 'tenantB' });
  await assert.rejects(wrong.activate(), /company mismatch/);
  for (const table of originSources) assert.deepEqual(await ids(table), []);
  await other.execute("INSERT INTO menu VALUES('unbound','unbound','stockB')");
  await db.execute("UPDATE menu SET name='legitimate edit' WHERE id='historic'");
  await db.execute("INSERT OR REPLACE INTO menu VALUES ('historic','legacy replacement',NULL)");
  await db.execute("DELETE FROM menu WHERE id='historicDelete'");
  await assert.rejects(db.execute("INSERT INTO menu VALUES ('historicDelete','reuse',NULL)"), /retired/);
  await assert.rejects(
    db.execute("INSERT INTO menu VALUES('foreignStock','wrong','stockB')"),
    /contradictory/,
  );
  await db.execute("INSERT INTO menu VALUES('new','mine','stockA')");
  await db.transaction('write').then(async (tx) => {
    try {
      await tx.execute("INSERT INTO orders VALUES ('order','os:alice')");
      await tx.execute("INSERT INTO order_items VALUES ('item','order','new')");
      await tx.commit();
    } finally {
      tx.close();
    }
  });
  await assert.rejects(
    db.execute("INSERT INTO order_items VALUES('foreignProduct','order','unbound')"),
    /contradictory/,
  );
  await db.batch(
    [
      "INSERT INTO closed_bills VALUES ('bill','os:alice')",
      "INSERT INTO table_payments VALUES ('payment','os:alice','bill')",
    ],
    'write',
  );
  await assert.rejects(db.execute("INSERT INTO closed_bills VALUES ('foreignBill',NULL)"), /contradictory/);
  await assert.rejects(db.execute("INSERT INTO orders VALUES ('foreignOrder',NULL)"), /contradictory/);
  await assert.rejects(
    db.execute("INSERT INTO order_items VALUES ('foreignItem','order','new')"),
    /contradictory/,
  );
  await other.execute("INSERT INTO closed_bills VALUES ('unboundBill','bob')");
  await assert.rejects(
    db.execute("UPDATE table_payments SET applied_closed_bill_id='unboundBill' WHERE id='payment'"),
    /contradictory/,
  );
  const expected = {
    menu: ['new'],
    orders: ['order'],
    order_items: ['item'],
    closed_bills: ['bill'],
    table_payments: ['payment'],
  };
  for (const [table, rows] of Object.entries(expected)) assert.deepEqual(await ids(table), rows);
  await db.batch(
    [
      "INSERT OR IGNORE INTO orders VALUES ('order','os:alice')",
      "INSERT INTO closed_bills VALUES ('bill','os:alice') ON CONFLICT(id) DO UPDATE SET seller_id=excluded.seller_id",
    ],
    'write',
  );
  await db.execute("UPDATE menu SET name='renamed' WHERE id='new'");
  assert.deepEqual(await ids('menu'), ['new']);
  await assert.rejects(
    db.execute("UPDATE menu SET remote_stock_id='stockB' WHERE id='new'"),
    /contradictory/,
  );
  await assert.rejects(db.execute("INSERT INTO orders VALUES ('foreign','os:bob')"), /contradictory/);
  await assert.rejects(
    db.execute("INSERT INTO closed_bills VALUES ('foreign','os:missing')"),
    /contradictory/,
  );
  await assert.rejects(
    db.execute("INSERT INTO order_items VALUES('bad','legacyOrder','new')"),
    /contradictory/,
  );
  await assert.rejects(other.execute("UPDATE menu SET name='from other' WHERE id='new'"), /conflicting/);
  await assert.rejects(other.execute("DELETE FROM menu WHERE id='new'"), /conflicting/);
  await db.execute("INSERT INTO menu VALUES ('retire','mine',NULL)");
  await db.execute("DELETE FROM menu WHERE id='retire'");
  await assert.rejects(db.execute("INSERT INTO menu VALUES ('retire','reuse',NULL)"), /retired/);
  await assert.rejects(
    db.batch(
      ["INSERT INTO orders VALUES ('rollback',NULL)", "INSERT INTO orders VALUES ('wrong','os:bob')"],
      'write',
    ),
    /contradictory/,
  );
  assert.equal(await count("SELECT COUNT(*) n FROM orders WHERE id='rollback'"), 0);
  assert.deepEqual(await ids('orders'), ['order']);
  const tx = await db.transaction('write');
  try {
    await tx.execute("INSERT INTO orders VALUES ('notVisible',NULL)");
    assert.equal(await count('SELECT count(*) n FROM pdv_origin_write_context', other), 0);
    assert.equal(
      await count("SELECT count(*) n FROM pdv_record_origins WHERE record_id='notVisible'", other),
      0,
    );
    await tx.rollback();
  } finally {
    tx.close();
  }
  const unclosed = await raw.transaction('write');
  try {
    await unclosed.execute({
      sql: 'INSERT INTO pdv_origin_write_context(slot,empresa_id,installation) VALUES(1,?,?)',
      args: ['tenantA', becoartesInstallation],
    });
    await assert.rejects(unclosed.commit(), /foreign key/i);
  } finally {
    unclosed.close();
  }
  const again = createOriginWriter(other, binding);
  await again.activate();
  await again.db.execute("UPDATE menu SET name='after restart' WHERE id='new'");
  await other.execute("INSERT INTO table_payments VALUES('unboundPayment','os:bob',NULL)");
  assert.deepEqual(await ids('table_payments'), ['payment']);
  assert.equal(await count('SELECT COUNT(*) n FROM pdv_origin_write_context'), 0);
  assert.equal(
    await count(
      "SELECT COUNT(*) n FROM pdv_record_origins WHERE empresa_id<>'tenantA' OR installation<>'becoartes-operational'",
    ),
    0,
  );
  await raw.execute('DROP TRIGGER pdv_origin_menu_before_update');
  await raw.execute('CREATE TRIGGER pdv_origin_menu_before_update BEFORE UPDATE ON menu BEGIN SELECT 1; END');
  await assert.rejects(createOriginWriter(raw, binding).activate(), /guards missing or changed/);
  assert.throws(() => invoke('tenantA'), /failed/i);
  const bff = await readFile('server/bff.mjs', 'utf8');
  assert.match(bff, /const db = originWriter\.db/);
  assert.match(bff, /await runSchemaMigrations\(databaseClient\);\s*await originWriter.activate\(\);/);
  console.log(
    'OK: five PDV writers; two tenants, unbound client, writes/batches/transactions, commissioning, retry, rollback, restart and retired keys.',
  );
} finally {
  other.close();
  raw.close();
  await rm(dir, { recursive: true, force: true });
}
