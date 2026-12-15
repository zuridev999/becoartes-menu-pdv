import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { releaseEmptyTable } from '../server/tables/release-empty-table.mjs';
import { createClearTableService } from '../server/tables/clear-table-service.mjs';
const directory = mkdtempSync(join(tmpdir(), 'pdv-empty-table-'));
const db = createClient({ url: `file:${join(directory, 'test.db')}` });
await db.batch([
  "CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP)",
  "INSERT INTO app_settings VALUES ('pdv_guest:7','{}',CURRENT_TIMESTAMP)",
  "CREATE TABLE tables (id TEXT PRIMARY KEY, number INTEGER, status TEXT, current_seller_id TEXT, nickname TEXT NOT NULL DEFAULT '', qr_flow_override TEXT, qr_session_revision INTEGER)",
  'CREATE TABLE orders (id TEXT PRIMARY KEY, table_id TEXT, status TEXT)',
  'CREATE TABLE table_payments (id TEXT, table_id TEXT, status TEXT)',
  'CREATE TABLE customer_tabs (id TEXT, table_id TEXT, status TEXT)',
  'CREATE TABLE service_requests (table_id TEXT, status TEXT)',
  'CREATE TABLE audit_logs (id TEXT, action TEXT, details TEXT, table_number TEXT, origin TEXT, author_id TEXT, author_name TEXT, timestamp TEXT)',
], 'write');
let sequence = 0;
const release = () => releaseEmptyTable({ db, tableId: '7', session: { id: 'tester', name: 'Test' }, createId: () => String(++sequence) });
await db.execute("INSERT INTO tables VALUES ('7', 7, 'ordering', 'seller', 'old name', NULL, 1)");
await db.execute("INSERT INTO service_requests VALUES ('7', 'pending')");
await db.execute("INSERT INTO orders VALUES ('remaining', '7', 'waiting')");
const clear = createClearTableService({ db, createId: () => String(++sequence), isSuperAdminSession: async session => session?.role === 'superadmin', getCustomerTabTotalsByTable: async () => { throw new Error('Safe release must not use the force-clear path'); } });
await assert.rejects(clear({ tableId: '7', onlyIfEmpty: true }, { role: 'standard' }), error => error.statusCode === 403);
await assert.rejects(clear({ tableId: '7', onlyIfEmpty: true }, { role: 'superadmin' }), error => error.statusCode === 409);
assert.equal(await release(), false, 'another order keeps the table occupied');
await db.execute("UPDATE orders SET status = 'closed'");
await db.execute("INSERT INTO table_payments VALUES ('payment', '7', 'active')");
assert.equal(await release(), false, 'payment must not be discarded');
await db.execute("UPDATE table_payments SET status = 'applied'");
for (const status of ['open', 'paid']) {
  await db.execute({ sql: "INSERT INTO customer_tabs VALUES (?, '7', ?)", args: [status, status] });
  assert.equal(await release(), false, 'active customer tab requires its own closing flow');
  await db.execute("UPDATE customer_tabs SET status = 'closed'");
}
assert.equal((await clear({ tableId: '7', onlyIfEmpty: true }, { id: 'tester', name: 'Test', role: 'superadmin' })).status, 'available');
assert.equal(await release(), false, 'retry must not duplicate release');
const table = (await db.execute("SELECT * FROM tables WHERE id = '7'")).rows[0];
assert.equal((await db.execute("SELECT key FROM app_settings WHERE key='pdv_guest:7'")).rows.length,0);
assert.equal(table.status, 'available');
assert.equal(table.current_seller_id, null);
assert.equal(table.qr_session_revision, 2);
assert.equal((await db.execute('SELECT * FROM audit_logs')).rows.length, 1);
assert.equal((await db.execute('SELECT status FROM service_requests')).rows[0].status, 'resolved');
db.close();
rmSync(directory, { recursive: true, force: true });
console.log('Empty table release: remaining orders, payments, tabs, QR revision, audit and retries passed.');
