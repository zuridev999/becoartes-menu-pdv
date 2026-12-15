import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, generateKeyPairSync, sign as signSignature } from 'node:crypto';
import { createClient } from '@libsql/client';

const commissioned = process.argv.includes('--commission-origin-fixture');
const port = Number(process.env.TEST_BACKEND_PORT || 18190);
const baseUrl = `http://127.0.0.1:${port}`;
const dbFile = join(tmpdir(), `becoartes-critical-${process.pid}.db`);
const dbUrl = `file:${dbFile}`;

const env = {
  PATH: process.env.PATH,
  COMANDA_ACCESS_PIN: '116633',
  OS_CHECKLIST_ALERTS_URL: `${baseUrl}/synthetic-checklist-alerts`,
  DELIVERY_OS_CRM_SYNC: 'disabled',
  PDV_ORIGIN_INSTALLATION: '',
  PORT: String(port),
  BFF_LISTEN_HOST: '127.0.0.1',
  TURSO_DATABASE_URL: dbUrl,
  BOOTSTRAP_ADMIN_PIN: '5632',
  DEFAULT_MANAGER_PIN: '135790',
  DEFAULT_OPERATOR_PIN: '246801',
  TABLET_SETUP_PIN: '975310',
  ADMIN_BYPASS_PIN: '0719',
  ADMIN_BYPASS_ENABLED: 'true',
  BFF_SESSION_SECRET: 'critical-backend-test-secret',
  OS_EMPRESA_ID: 'empresa_test',
  OS_SYSTEM_USER_ID: 'user_test',
  PDV_DISCOUNT_OWNER_USER_ID: 'owner_test',
  CASH_SANDBOX_MODE: '1',
  HEALTH_DB_TIMEOUT_MS: '1000',
  ALLOWED_OPERATION_IPS: '10.0.0.5',
  INVENTORY_RECONCILIATION_DISABLED: '1',
};

const bffSource = readFileSync(join(process.cwd(), 'server/bff.mjs'), 'utf8');
const pinSource = readFileSync(join(process.cwd(), 'server/auth/pins.mjs'), 'utf8');
const terminalSource = readFileSync(join(process.cwd(), 'server/auth/pdv-terminal.mjs'), 'utf8');
const routerSource = readFileSync(join(process.cwd(), 'server/routes/api-router.mjs'), 'utf8');
const httpSource = readFileSync(join(process.cwd(), 'server/http.mjs'), 'utf8');
const notificationSource = readFileSync(join(process.cwd(), 'server/notifications/service.mjs'), 'utf8');
assert.doesNotMatch(bffSource, /goomer|abrahao/i, 'PDV runtime must not retain the retired Goomer integration');
assert.match(bffSource, /ADMIN_BYPASS_ENABLED && ADMIN_BYPASS_PIN/, 'admin bypass must be disabled unless explicitly enabled');
assert.match(pinSource, /scrypt:\$\{salt\}:\$\{hash\}/, 'seller PINs must be stored with scrypt and a per-record salt');
assert.match(pinSource, /export const verifyPin =/, 'seller PIN login must support verified transparent migration');
assert.doesNotMatch(pinSource, /storedPin === hashPin/, 'randomly salted PIN hashes must never be compared by re-hashing');
assert.match(bffSource, /api\/cash\/open.*api\/cash\/close/s, 'cash PIN routes must participate in rate limiting');
assert.match(bffSource, /const shortageCents = Math\.max\(0, closeSummary\.expectedCents - closingCents\)/, 'cash closing must calculate only a shortage as a blocking candidate');
assert.match(bffSource, /const hasBlockingShortage = shortageCents > 100/, 'cash closing must tolerate a shortage up to one real');
assert.match(bffSource, /if \(hasBlockingShortage && !adminOverride\)/, 'only a shortage above the tolerance must require superadmin confirmation');
assert.match(bffSource, /action: 'cash_close_blocked'/, 'blocked cash closings must leave a persistent audit trail');
assert.match(bffSource, /action: 'cash_close_failed'/, 'failed cash closing attempts must leave a persistent audit trail');
assert.match(bffSource, /title: closeTitle[\s\S]*controle-dinheiro/, 'successful cash closings must notify the OS control-money route');
assert.match(bffSource, /getLatestClosedCashRow[\s\S]*ORDER BY\s+data DESC/, 'cash opening must prioritize the latest business date over mixed timestamp units');
assert.match(bffSource, /openingCarryover\.mustInherit && requestedOpeningCents !== requiredOpeningCents/, 'cash opening must reject a changed balance only for a recent closing');
assert.doesNotMatch(bffSource, /statusCode = 423/, 'an overdue open cash must never lock operational routes');
assert.match(bffSource, /getChecklistAlertsFromOs/, 'checklist alerts must use the authenticated BFF proxy');
assert.match(bffSource, /pdv_terminals/, 'PDV terminals must persist a public-key identity');
assert.match(bffSource, /terminalProof\.valid/, 'trusted terminals must require a verified challenge signature');
assert.match(terminalSource, /const authorizePdvTerminal =/, 'superadmin must be able to authorize the operation computer after an IP change');
assert.match(terminalSource, /isMobilePdvUserAgent/, 'mobile browsers must not become trusted PDV terminals');
assert.match(bffSource, /Cadastro ja existente\. Entre ou recupere seu acesso\./, 'delivery registration must reject an existing identity');
assert.doesNotMatch(
  bffSource,
  /ON CONFLICT\(id\) DO UPDATE SET[\s\S]{0,1200}password_hash = excluded\.password_hash/,
  'delivery registration must never overwrite an existing password hash',
);
assert.match(bffSource, /Confirme seu cadastro antes de entrar\./, 'delivery login must reject unverified accounts');
assert.match(bffSource, /Delivery customer-code providers cannot use mock mode in production/, 'mock customer-code providers must fail production startup');
assert.doesNotMatch(bffSource, /codePreview/, 'delivery verification/reset codes must not be persisted as previews');
assert.doesNotMatch(
  bffSource,
  /return\s*\{\s*sent:\s*true[\s\S]{0,100}\bcode\s*:/,
  'forgot-password must never return the reset code',
);
assert.match(notificationSource, /message:\s*'\[REDACTED\]'/, 'sensitive notification payloads must be redacted before persistence');
assert.match(
  bffSource,
  /UPDATE customer_tabs SET status = 'closed', paid_at = COALESCE\(paid_at, \?\), closed_at = COALESCE\(closed_at, \?\)/,
  'closing a bill must fully close its customer tab instead of leaving the CPF reserved',
);
assert.match(bffSource, /DELETE FROM delivery_customer_sessions WHERE customer_id = \?/, 'password reset must revoke previous customer sessions');
assert.match(bffSource, /assertDeliveryAuthRateLimit/, 'delivery account recovery must enforce narrow rate limits');
assert.match(bffSource, /DELIVERY_CUSTOMER_CODE_SECRET/, 'delivery codes must use an independent runtime secret');
assert.match(bffSource, /createHmac\('sha256', DELIVERY_CUSTOMER_CODE_SECRET\)/, 'delivery codes must use a keyed HMAC at rest');
assert.match(bffSource, /remainingDelay = 300/, 'forgot-password responses must reduce account-enumeration timing differences');
assert.match(routerSource, /transient \? 503/, 'transient backend failures must return 503');
assert.match(routerSource, /isTrustedTerminalSession/, 'trusted terminal sessions must keep operating after an IP change');
assert.match(routerSource, /isTemporaryOperationAccessAllowed/, 'an emergency operational release must be explicitly time-bounded by the server');
assert.match(bffSource, /OPERATION_ACCESS_TEMPORARY_UNTIL/, 'temporary operational access must require an explicit expiry variable');
assert.match(bffSource, /!temporaryOperationAccess/, 'temporary mobile access must not create a permanent trusted terminal');
assert.match(routerSource, /bff_request_error/, 'backend errors must include structured route context');
assert.match(httpSource, /totalBytes > maxBytes/, 'JSON body parsing must enforce a byte limit');

const AUTHORIZED_IP_HEADERS = { 'X-Forwarded-For': '10.0.0.5' };
const REMOTE_IP_HEADERS = { 'X-Forwarded-For': '198.51.100.25' };

const fetchJson = async (path, { method = 'GET', token = '', body = undefined, expectedStatus = 200, headers = {} } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { 'X-Beco-Session': token } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  assert.equal(response.status, expectedStatus, `${method} ${path} expected ${expectedStatus}, got ${response.status}: ${JSON.stringify(payload)}`);
  return payload;
};

const waitForHealth = async () => {
  const deadline = Date.now() + 10000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const payload = await fetchJson('/api/health');
      if (payload?.status === 'healthy') return payload;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw lastError || new Error('BFF healthcheck did not become healthy');
};

const post = (path, body, token, expectedStatus = 200, headers = AUTHORIZED_IP_HEADERS) => fetchJson(path, { method: 'POST', body, token, expectedStatus, headers });

const seedCatalogAndStock = async () => {
  const db = createClient({ url: dbUrl });
  await db.batch([
    {
      sql: "INSERT OR REPLACE INTO categories (id, name, sort_order, visible) VALUES (?, ?, 0, 1)",
      args: ['cat_test', 'Categoria Teste'],
    },
    {
      sql: `
        INSERT OR REPLACE INTO menu
          (id, name, description, price, category_id, image, visible, remote_stock_id, cost, sort_order)
        VALUES (?, ?, '', ?, ?, '', 1, ?, 0, 0)
      `,
      args: ['prod_test', 'Produto Teste', 100, 'cat_test', 'stock_test'],
    },
    {
      sql: `
        INSERT OR REPLACE INTO estoque_produtos
          (id, empresa_id, nome, categoria, ativo, quantidade_atual, estoque_minimo, created_at)
        VALUES (?, ?, ?, 'Teste', 1, ?, 0, ?)
      `,
      args: ['stock_test', 'empresa_test', 'Produto Teste', 10, Math.floor(Date.now() / 1000)],
    },
    {
      sql: `INSERT OR REPLACE INTO estoque_produtos
            (id, empresa_id, nome, categoria, ativo, quantidade_atual, estoque_minimo, created_at)
            VALUES (?, ?, ?, 'Teste', 1, ?, 0, ?)`,
      args: ['stock_modifier', 'empresa_test', 'Adicional Teste', 10, Math.floor(Date.now() / 1000)],
    },
    {
      sql: `INSERT OR REPLACE INTO menu
              (id, name, description, price, category_id, image, visible, remote_stock_id, cost, sort_order)
            VALUES (?, ?, '', ?, ?, '', 1, ?, 0, 0)`,
      args: ['prod_standalone_modifier', 'Adicional Teste Lata', 12, 'cat_test', 'stock_modifier'],
    },
    {
      sql: "INSERT OR REPLACE INTO tables (id, number, status, current_seller_id) VALUES ('1', '1', 'available', NULL), ('2', '2', 'available', NULL), ('3', '3', 'available', NULL)",
    },
    {
      sql: "UPDATE tables SET status = 'available', current_seller_id = NULL WHERE id IN ('1', '2', '3')",
    },
    {
      sql: `
        INSERT OR REPLACE INTO sellers
          (id, name, nickname, status, role, permission, pin, tipo_vinculo)
        VALUES (?, ?, ?, 'active', 'Vendedor', 'operator', ?, 'fixo')
      `,
      args: ['seller_test', 'Vendedor Teste', 'Teste', '1122'],
    },
  ], 'write');
};

const getScalar = async (sql, args = []) => {
  const db = createClient({ url: dbUrl });
  try {
    await db.execute('PRAGMA busy_timeout=5000');
    const result = await db.execute({ sql, args });
    return result.rows[0] || {};
  } finally { db.close(); }
};

const login = async (pin) => {
  const payload = await post('/api/auth/login', { pin }, '', 200, AUTHORIZED_IP_HEADERS);
  assert.equal(payload.ok, true);
  assert.ok(payload.data?.sessionToken, `login should return a session token for pin ${pin}`);
  return payload.data;
};

const orderItem = (id, quantity = 1) => ({
  id,
  productId: 'prod_test',
  categoryId: 'cat_test',
  categoryName: 'Categoria Teste',
  name: 'Produto Teste',
  price: 100,
  remoteStockId: 'stock_test',
  quantity,
  selectedModifiers: [],
  notes: '',
});

let child;
let stderr = '';

try {
  rmSync(dbFile, { force: true });
  const setupDb = createClient({url: dbUrl});
  await setupDb.execute('PRAGMA journal_mode=WAL');
  await setupDb.batch([
    "CREATE TABLE orders (id TEXT PRIMARY KEY, table_id TEXT REFERENCES tables(id), total REAL NOT NULL, status TEXT NOT NULL, origin TEXT DEFAULT 'pdv', created_by_id TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, payment_method TEXT, client_request_id TEXT)",
    'CREATE TABLE order_items (id TEXT PRIMARY KEY, order_id TEXT REFERENCES orders(id), product_id TEXT REFERENCES menu(id), quantity INTEGER NOT NULL, price_at_time REAL NOT NULL, selected_modifiers TEXT, notes TEXT)',
  ], 'write');
  setupDb.close();
  const boot = async () => {
    child = spawn(process.execPath, ['server/bff.mjs'], {
      cwd: process.cwd(),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    await waitForHealth();
  };
  await boot();
  if (commissioned) {
    const stopped = new Promise(resolve=>child.once('exit',resolve));
    child.kill('SIGTERM');
    await stopped;
    const fixture=createClient({url:dbUrl});
    await fixture.execute("CREATE TABLE IF NOT EXISTS empresas (id TEXT PRIMARY KEY, slug TEXT, status TEXT)");
    await fixture.execute("INSERT INTO empresas(id,slug,status) VALUES ('empresa_test','becoartes','ativo')");
    fixture.close();
    env.PDV_ORIGIN_INSTALLATION='becoartes-operational';
    env.OS_TENANT_SLUG='becoartes';
    const fingerprint = (id) => createHash('sha256').update(JSON.stringify([
      new URL(dbUrl).href, 'becoartes-operational', id, 'becoartes',
    ])).digest('hex');
    env.PDV_ORIGIN_TARGET_SHA256=fingerprint('empresa_test');
    const commission = (args,overrides={}) => JSON.parse(execFileSync(process.execPath,[
      'server/origins/commission-cli.mjs', ...args,
    ],{env:{...env,...overrides},stdio:['ignore','pipe','pipe'],encoding:'utf8'}));
    const ledger = createClient({url: dbUrl});
    const migration = (await ledger.execute("SELECT id, checksum FROM schema_migrations ORDER BY id DESC LIMIT 1")).rows[0];
    await ledger.execute({sql:"UPDATE schema_migrations SET checksum='invalid_fixture' WHERE id=?",args:[migration.id]});
    assert.throws(()=>commission(['--confirm=becoartes-operational']));
    await ledger.execute({sql:"UPDATE schema_migrations SET checksum=? WHERE id=?",args:[migration.checksum,migration.id]});
    ledger.close();
    assert.equal(commission(['--check']).active,false);
    assert.throws(()=>commission(['--confirm=other']));
    assert.throws(()=>commission(['--confirm=becoartes-operational','--tenant=other']));
    assert.throws(()=>commission(['--confirm=becoartes-operational'],{PDV_ORIGIN_TARGET_SHA256:'0'.repeat(64)}));
    assert.throws(()=>commission(['--confirm=becoartes-operational'],{OS_EMPRESA_ID:'other',PDV_ORIGIN_TARGET_SHA256:fingerprint('other')}));
    assert.throws(()=>commission(['--check'],{TURSO_DATABASE_URL:'',VITE_TURSO_DATABASE_URL:dbUrl}));
    assert.equal(commission(['--check']).active,false);
    assert.equal(commission(['--confirm=becoartes-operational']).commissioned,true);
    assert.equal(commission(['--confirm=becoartes-operational']).commissioned,false);
    assert.equal(commission(['--check']).active,true);
    await boot();
    const regularStopped = new Promise(resolve => child.once('exit', resolve));
    child.kill('SIGTERM');
    await regularStopped;
    env.BFF_DATABASE_BOOTSTRAP = 'validate';
    await boot();
  }

  const admin = await login('0719');
  const operator = await login('246801');
  const pdvAdmin = await login('5632');
  assert.equal(pdvAdmin.seller.id,'admin-bootstrap');
  const migrationLedger = await getScalar('SELECT COUNT(*) AS count FROM schema_migrations');
  assert.equal(Number(migrationLedger.count) > 0, true, 'empty database bootstrap should apply versioned migrations');
  await seedCatalogAndStock();
  const cashier = await login('1122');
  const ownerFixtureDb = createClient({ url: dbUrl });
  await ownerFixtureDb.execute("INSERT INTO users(id,empresa_id,nome,email,role,ativo,pin,is_operador,permitir_acesso_remoto,pdv_sell_enabled) VALUES ('owner_test','empresa_test','Owner Test','owner@localhost','super_admin',1,'8642',1,1,1)");
  ownerFixtureDb.close();
  const owner = await login('8642');
  assert.equal(owner.seller.canAuthorizeSavedDiscount, true);
  assert.equal(cashier.seller.canAuthorizeSavedDiscount, false);
  await post('/api/catalog/modifier-group', {group: {id: 'forbidden_new_group', name: 'Forbidden', modifiers: []}}, admin.sessionToken, 403);
  assert.equal((await getScalar("SELECT count(*) n FROM modifier_groups WHERE id='forbidden_new_group'")).n, 0);


  const linkedProduct = {
    id: 'prod_linked_modifier',
    name: 'Coca Canônica',
    description: '',
    price: 10.9,
    categoryId: 'cat_test',
    image: '',
    visible: false,
    deliveryVisible: true,
    sortOrder: 1,
    modifierGroups: [],
    cost: 0,
    remoteStockId: 'stock_test',
  };
  const createdLinkedProduct = await post('/api/catalog/product', { product: linkedProduct }, admin.sessionToken);
  assert.equal(Number(createdLinkedProduct.data.productCode), 100, 'first canonical product code must start at 100');
  const linkedProductRow = await getScalar('SELECT product_code FROM menu WHERE id = ?', [linkedProduct.id]);
  assert.equal(Number(linkedProductRow.product_code), 100, 'canonical product code must persist on menu');

  await post('/api/catalog/modifier-group', {
    group: {
      id: 'group_linked_product',
      name: 'Adicionais vinculados',
      minChoices: 0,
      maxChoices: 1,
      isRequired: false,
      status: 'active',
      modifiers: [{
        id: 'modifier_linked_product',
        linkedProductId: linkedProduct.id,
        name: 'Nome duplicado proibido',
        price: 999,
        status: 'active',
      }],
    },
  }, owner.sessionToken);
  const linkedModifierRow = await getScalar('SELECT linked_product_id, name, price FROM modifiers WHERE id = ?', ['modifier_linked_product']);
  assert.equal(linkedModifierRow.linked_product_id, linkedProduct.id, 'modifier must persist its canonical product link');
  assert.equal(linkedModifierRow.name, linkedProduct.name, 'linked modifier name must come from the product');
  assert.equal(Number(linkedModifierRow.price), linkedProduct.price, 'linked modifier price must come from the product');
  const linkedSnapshot = await fetchJson('/api/app/init?view=pdv', { token: admin.sessionToken, headers: AUTHORIZED_IP_HEADERS });
  const linkedSnapshotModifier = linkedSnapshot.data.catalogData.modifierGroups
    .find((group) => group.id === 'group_linked_product')
    ?.modifiers.find((modifier) => modifier.id === 'modifier_linked_product');
  assert.equal(linkedSnapshotModifier.inheritedUnavailable, true, 'hidden product must hide every linked modifier occurrence');

  const secondProduct = { ...linkedProduct, id: 'prod_second_code', name: 'Segundo produto', productCode: 100 };
  const createdSecondProduct = await post('/api/catalog/product', { product: secondProduct }, admin.sessionToken);
  assert.equal(Number(createdSecondProduct.data.productCode), 101, 'client must not choose or reuse a canonical product code');

  await post('/api/catalog/product', {
    product: { ...linkedProduct, visible: true, productCode: 999 },
  }, admin.sessionToken);
  const immutableProductCode = await getScalar('SELECT product_code FROM menu WHERE id = ?', [linkedProduct.id]);
  assert.equal(Number(immutableProductCode.product_code), 100, 'canonical product code must be immutable on edits');
  const visibleSnapshot = await fetchJson('/api/app/init?view=pdv', { token: admin.sessionToken, headers: AUTHORIZED_IP_HEADERS });
  const visibleLinkedModifier = visibleSnapshot.data.catalogData.modifierGroups
    .find((group) => group.id === 'group_linked_product')
    ?.modifiers.find((modifier) => modifier.id === 'modifier_linked_product');
  assert.equal(visibleLinkedModifier.inheritedUnavailable, false, 'showing the master product must restore linked modifier availability');

  await post('/api/catalog/modifier-group', {
    group: {
      id: 'group_duplicate_link',
      name: 'Duplicidade bloqueada',
      minChoices: 0,
      maxChoices: 2,
      isRequired: false,
      status: 'active',
      modifiers: [
        { id: 'duplicate_link_1', linkedProductId: linkedProduct.id, status: 'active' },
        { id: 'duplicate_link_2', linkedProductId: linkedProduct.id, status: 'active' },
      ],
    },
  }, owner.sessionToken, 409);

  const openedCash = await post('/api/cash/open', {
    openingBalance: 108.35,
    notes: 'Teste automatizado do PIN administrativo',
    confirmationPin: '0719',
  }, admin.sessionToken);
  assert.equal(openedCash.ok, true, 'admin bypass explicitly enabled must open cash');
  const openedAudit = await getScalar("SELECT author_id, json_extract(details, '$.empresaId') AS empresa_id, json_extract(details, '$.cashId') AS cash_id FROM audit_logs WHERE action = 'cash_opened' LIMIT 1");
  assert.ok(openedAudit.author_id, 'cash audit must persist the responsible user id');
  assert.equal(openedAudit.empresa_id, 'empresa_test', 'cash audit must persist tenant scope');
  assert.ok(openedAudit.cash_id, 'cash audit must persist the related cash id');

  const deniedDifference = await post('/api/cash/close', {
    closingBalance: 100,
    notes: 'Tentativa de fechamento com diferença',
    confirmationPin: '1122',
  }, cashier.sessionToken, 403);
  assert.equal(deniedDifference.ok, false, 'operador não deve fechar caixa com diferença');
  assert.match(deniedDifference.error || '', /diferente do esperado/);
  const blockedAudit = await getScalar("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'cash_close_blocked'");
  assert.equal(Number(blockedAudit.count), 1, 'blocked cash closing must be persisted once');
  const blockedAuditScope = await getScalar("SELECT author_id, json_extract(details, '$.empresaId') AS empresa_id, json_extract(details, '$.cashId') AS cash_id, json_extract(details, '$.difference') AS difference FROM audit_logs WHERE action = 'cash_close_blocked' LIMIT 1");
  assert.ok(blockedAuditScope.author_id, 'blocked cash attempt must persist the responsible user id');
  assert.equal(blockedAuditScope.empresa_id, 'empresa_test', 'blocked cash attempt must persist tenant scope');
  assert.equal(blockedAuditScope.cash_id, openedAudit.cash_id, 'blocked attempt must reference the open cash');
  assert.equal(Number(blockedAuditScope.difference), -8.35, 'blocked attempt must persist the signed difference');
  const blockedNotification = await getScalar("SELECT COUNT(*) AS count FROM notificacoes WHERE titulo = 'Fechamento de caixa bloqueado'");
  assert.equal(Number(blockedNotification.count), 1, 'blocked cash closing must notify the OS');

  const invalidPinClose = await post('/api/cash/close', {
    closingBalance: 108.35,
    notes: 'Tentativa com PIN inválido',
    confirmationPin: '9999',
  }, cashier.sessionToken, 403);
  assert.equal(invalidPinClose.ok, false, 'invalid PIN must not close the cash');
  const failedAudit = await getScalar("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'cash_close_failed' AND details LIKE '%pin_not_found%'");
  assert.equal(Number(failedAudit.count), 1, 'invalid PIN close attempt must be persisted');
  const failedNotification = await getScalar("SELECT COUNT(*) AS count FROM notificacoes WHERE titulo = 'Tentativa de fechamento não concluída'");
  assert.equal(Number(failedNotification.count), 1, 'invalid PIN close attempt must notify the OS');

  const closedCash = await post('/api/cash/close', {
    closingBalance: 108.35,
    cashCount: { note_200: 0, note_100: 1, note_50: 0, note_20: 0, note_10: 0, note_5: 1, note_2: 1, coin_1: 1, coin_50: 0, coin_25: 1, coin_10: 1, coin_5: 0 },
    notes: 'Teste automatizado do fechamento conferido',
    confirmationPin: '1122',
  }, cashier.sessionToken);
  assert.equal(closedCash.ok, true, 'operador autorizado deve fechar o caixa quando o valor confere');
  assert.equal(closedCash.data.cashState.isOpen, false, 'cash must be closed after an exact operator confirmation');
  const closureCount = await getScalar('SELECT total_cents, counts_json FROM pdv_cash_closure_counts WHERE cash_id = ?', [openedAudit.cash_id]);
  assert.equal(Number(closureCount.total_cents), 10835, 'denomination snapshot must preserve the physical cash total in cents');
  assert.equal(JSON.parse(closureCount.counts_json).note_100, 1);
  const closureHistory = await fetchJson('/api/cash/closure-counts?limit=30', { token: admin.sessionToken, headers: AUTHORIZED_IP_HEADERS });
  assert.equal(closureHistory.data.closures[0].total, 108.35, 'authorized history must expose the daily cash breakdown');
  const successNotification = await getScalar("SELECT COUNT(*) AS count FROM notificacoes WHERE titulo = 'Fechamento de caixa realizado'");
  assert.equal(Number(successNotification.count), 1, 'successful cash close must notify the OS');

  const testDb = createClient({ url: dbUrl });
  const rejectedRecentOpening = await post('/api/cash/open', {
    openingBalance: 73.25,
    notes: 'Fechamento recente ainda deve ser herdado',
    confirmationPin: '0719',
  }, admin.sessionToken, 409);
  assert.match(rejectedRecentOpening.error || '', /valor exato do último fechamento/);

  const currentBusinessDate = closedCash.data.cashState.businessDate;
  const staleDate = new Date(`${currentBusinessDate}T12:00:00Z`);
  staleDate.setUTCDate(staleDate.getUTCDate() - 2);
  const staleBusinessDate = staleDate.toISOString().slice(0, 10);
  await testDb.execute({
    sql: 'UPDATE pdv_cash_sandbox SET data = ?, updated_at = ? WHERE id = ?',
    args: [staleBusinessDate, Date.now(), openedAudit.cash_id],
  });

  const staleCarryoverOpening = await post('/api/cash/open', {
    openingBalance: 73.25,
    notes: 'Valor físico após intervalo maior que um dia',
    confirmationPin: '0719',
  }, admin.sessionToken);
  assert.equal(staleCarryoverOpening.data.cashState.current.openingBalance, 73.25, 'stale closing must allow the current physical opening balance');
  assert.equal(staleCarryoverOpening.data.cashState.mustInheritLastClosing, false, 'closing older than one day must not force carryover');
  const staleCashId = staleCarryoverOpening.data.cashState.current.id;
  const staleOpeningAudit = await getScalar(`
    SELECT
      json_extract(details, '$.carryoverRequired') AS carryover_required,
      json_extract(details, '$.carryoverWaivedReason') AS waived_reason
    FROM audit_logs
    WHERE action = 'cash_opened' AND json_extract(details, '$.cashId') = '${staleCashId}'
    LIMIT 1
  `);
  assert.equal(Number(staleOpeningAudit.carryover_required), 0, 'waived carryover must be explicit in the audit log');
  assert.equal(staleOpeningAudit.waived_reason, 'closing_older_than_one_day');

  await testDb.execute({
    sql: 'UPDATE pdv_cash_sandbox SET created_at = ? WHERE id = ?',
    args: [Math.floor(Date.now() / 1000) - (48 * 60 * 60), staleCashId],
  });
  const operationWithOverdueCash = await post('/api/tables/open', { tableId: '1', wasAvailable: true }, admin.sessionToken);
  await post('/api/tables/nickname', { tableId: '1', nickname: 'Mesa do João' }, undefined, 401);
  await post('/api/tables/nickname', { tableId: '1', nickname: 'x'.repeat(61) }, admin.sessionToken, 400);
  const nicknameSaved = await post('/api/tables/nickname', { tableId: '1', nickname: '  Mesa do João  ' }, admin.sessionToken);
  assert.equal(nicknameSaved.data.nickname, 'Mesa do João');
  assert.equal((await getScalar("SELECT nickname FROM tables WHERE id='1'")).nickname, 'Mesa do João');
  await post('/api/tables/status', {tableId:'1',status:'available'}, admin.sessionToken);
  assert.equal((await getScalar("SELECT nickname FROM tables WHERE id='1'")).nickname, '');
  await post('/api/tables/nickname', {tableId:'1',nickname:'Nome indevido'}, admin.sessionToken, 409);
  await post('/api/tables/open', {tableId:'1',wasAvailable:true}, admin.sessionToken);

  assert.equal(operationWithOverdueCash.ok, true, 'cash older than one day must not lock the PDV operation');
  await testDb.execute("UPDATE tables SET status = 'available', current_seller_id = NULL WHERE id = '1'");

  const closedStaleCarryover = await post('/api/cash/close', {
    closingBalance: 73.25,
    notes: 'Fechamento do teste de intervalo',
    confirmationPin: '1122',
  }, cashier.sessionToken);
  assert.equal(closedStaleCarryover.data.cashState.lastClosingBalance, 73.25, 'latest business date must win even when an older row has a millisecond timestamp');
  assert.equal(closedStaleCarryover.data.cashState.lastClosingBusinessDate, currentBusinessDate);
  await testDb.execute({ sql: 'DELETE FROM pdv_cash_sandbox WHERE id = ?', args: [openedAudit.cash_id] });

  const resetCash = async () => testDb.execute({
    sql: "UPDATE pdv_cash_sandbox SET status = 'Aberto', saldo_inicial = 108.35, entradas_dinheiro = 0, saidas_dinheiro = 0, valor_caixa_final = 0, updated_at = ? WHERE empresa_id = ?",
    args: [Math.floor(Date.now() / 1000), 'empresa_test'],
  });

  await resetCash();
  const positiveDifference = await post('/api/cash/close', {
    closingBalance: 109.35,
    notes: 'Teste de sobra permitida',
    confirmationPin: '1122',
  }, cashier.sessionToken);
  assert.equal(positiveDifference.ok, true, 'sobra no caixa não deve bloquear o fechamento');

  await resetCash();
  const toleratedShortage = await post('/api/cash/close', {
    closingBalance: 107.35,
    notes: 'Teste de falta dentro da tolerância',
    confirmationPin: '1122',
  }, cashier.sessionToken);
  assert.equal(toleratedShortage.ok, true, 'falta de exatamente R$ 1,00 deve ser tolerada');

  await resetCash();
  const deniedOverTolerance = await post('/api/cash/close', {
    closingBalance: 107.34,
    notes: 'Teste de falta acima da tolerância',
    confirmationPin: '1122',
  }, cashier.sessionToken, 403);
  assert.equal(deniedOverTolerance.ok, false, 'falta superior a R$ 1,00 deve exigir superadmin');

  await resetCash();
  const overrideDifference = await post('/api/cash/close', {
    closingBalance: 100,
    notes: 'Fechamento com diferença autorizado pelo superadministrador',
    confirmationPin: '0719',
  }, admin.sessionToken);
  assert.equal(overrideDifference.ok, true, 'superadmin must close cash with an explicit difference');
  assert.equal(overrideDifference.data.cashState.isOpen, false, 'cash must close after superadmin confirmation');

  const ensuredCmv = await post('/api/catalog/product/cmv', { productId: 'prod_test' }, admin.sessionToken);
  assert.equal(ensuredCmv.ok, true);
  assert.equal(ensuredCmv.data.created, true, 'produto sem CMV deve criar uma ficha técnica vazia vinculada');
  const cmvRow = await getScalar("SELECT id, pdv_product_id, custo_total FROM fichas_tecnicas WHERE pdv_product_id = 'prod_test'");
  assert.equal(cmvRow.pdv_product_id, 'prod_test');
  assert.equal(Number(cmvRow.custo_total || 0), 0, 'CMV criado deve permanecer zerado até receber ingredientes');
  await testDb.batch([
    {
      sql: "UPDATE fichas_tecnicas SET nome_prato = ? WHERE id = ?",
      args: ['Caipirinha Limão', cmvRow.id],
    },
    {
      sql: `
        INSERT OR REPLACE INTO ficha_ingredientes
          (id, ficha_tecnica_id, estoque_produto_id, nome_ingrediente, quantidade_usada, quantidade_estoque_baixa, unidade_medida, unidade_estoque_baixa)
        VALUES (?, ?, ?, ?, 1, 1, 'UN', 'UN')
      `,
      args: ['ingredient_caipirinha_test', cmvRow.id, 'stock_test', 'Cachaça de teste'],
    },
  ], 'write');

  const denied = await post('/api/sellers', {
    seller: {
      id: 'blocked_seller',
      name: 'Blocked Seller',
      nickname: 'Blocked',
      status: 'active',
      role: 'atendente',
      permission: 'operator',
      pin: '1111',
    },
  }, operator.sessionToken, 403);
  assert.equal(denied.ok, false);
  assert.match(denied.error || '', /Permissão insuficiente/);

  const forgedHash = await post('/api/sellers', {
    seller: {
      id: 'forged_hash_seller',
      name: 'Forged Hash Seller',
      status: 'active',
      role: 'atendente',
      permission: 'operator',
      pin: 'a'.repeat(64),
    },
  }, admin.sessionToken, 400);
  assert.equal(forgedHash.ok, false);
  assert.match(forgedHash.error || '', /4 dígitos/);

  const migratedSeller = await login('1122');
  assert.equal(migratedSeller.seller.id, 'seller_test');
  const migratedPin = await getScalar("SELECT pin FROM sellers WHERE id = 'seller_test'");
  assert.match(String(migratedPin.pin || ''), /^scrypt:[a-f0-9]{32}:[a-f0-9]{64}$/i, 'legacy seller PIN must migrate to scrypt after login');
  const migratedSellerAgain = await login('1122');
  assert.equal(migratedSellerAgain.seller.id, 'seller_test', 'scrypt PIN must remain usable after migration');

  const remotePinOnly = await post('/api/auth/login', { pin: '1122', view: 'pdv' }, '', 200, REMOTE_IP_HEADERS);
  assert.equal(remotePinOnly.data.seller, null, 'PIN sem terminal confiável continua bloqueado fora da rede autorizada');
  assert.equal(remotePinOnly.data.accessRestricted, true);

  const terminalId = '80120304-0506-4708-9010-111213141516';
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const terminalPublicKey = publicKey.export({ format: 'jwk' });
  const deniedTerminalAuthorization = await post('/api/pdv-terminal/authorize', {
    adminPin: '0000',
    terminalId,
    terminalPublicKey,
  }, '', 403, REMOTE_IP_HEADERS);
  assert.equal(deniedTerminalAuthorization.ok, false, 'PIN comum não pode autorizar um computador');

  const deniedMobileAuthorization = await post('/api/pdv-terminal/authorize', {
    adminPin: '0719',
    terminalId,
    terminalPublicKey,
  }, '', 403, { ...REMOTE_IP_HEADERS, 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) Mobile/15E148' });
  assert.equal(deniedMobileAuthorization.ok, false, 'celular não pode ser autorizado como terminal do PDV');

  const authorizedTerminal = await post('/api/pdv-terminal/authorize', {
    adminPin: '0719',
    terminalId,
    terminalPublicKey,
  }, '', 200, REMOTE_IP_HEADERS);
  assert.equal(authorizedTerminal.data.authorized, true, 'superadmin deve autorizar o computador mesmo após troca de IP');

  const terminalChallenge = await post('/api/pdv-terminal/challenge', { terminalId }, '', 200, REMOTE_IP_HEADERS);
  assert.equal(terminalChallenge.data.valid, true, 'terminal vinculado deve receber desafio assinado');
  const terminalSignature = signSignature(
    'sha256',
    Buffer.from(terminalChallenge.data.challenge),
    { key: privateKey, dsaEncoding: 'ieee-p1363' },
  ).toString('base64url');
  const trustedRemoteLogin = await post('/api/auth/login', {
    pin: '1122',
    view: 'pdv',
    terminalId,
    terminalChallenge: terminalChallenge.data.challenge,
    terminalSignature,
  }, '', 200, REMOTE_IP_HEADERS);
  assert.ok(trustedRemoteLogin.data.sessionToken, 'PIN válido em terminal vinculado deve funcionar mesmo após troca de IP');
  const trustedRemoteSnapshot = await fetchJson('/api/app/init?view=pdv', {
    token: trustedRemoteLogin.data.sessionToken,
    headers: REMOTE_IP_HEADERS,
  });
  assert.notEqual(trustedRemoteSnapshot.data.accessRestricted, true, 'sessão do terminal confiável deve sincronizar o PDV fora da rede autorizada');

  await post('/api/tables/open', { tableId: '1', wasAvailable: true }, admin.sessionToken);
  const detailedOrderItem = {
    ...orderItem('item_partial'),
    name: 'Caipirinha (Escolha seu sabor)',
    selectedModifiers: [{ id: 'mod_limao', name: 'Limão', price: 0, status: 'active' }],
    notes: 'Pouco açúcar',
  };
  const order = await post('/api/orders/send-to-kitchen', {
    orderId: 'order_partial',
    tableId: '1',
    total: 100,
    origin: 'pdv',
    sellerId: admin.seller.id,
    items: [detailedOrderItem],
  }, admin.sessionToken);
  assert.equal(order.ok, true);
  assert.equal(order.data.request.orderId, 'order_partial');
  assert.equal(order.data.request.items[0].selectedModifiers[0].name, 'Limão');
  assert.equal(order.data.request.items[0].notes, 'Pouco açúcar');
  assert.equal(order.data.inventorySyncError, null, `inventory sync failed: ${order.data.inventorySyncError}`);
  assert.equal(order.data.inventorySync?.movementCount, 1, `inventory sync result: ${JSON.stringify(order.data.inventorySync)}`);
  const orderReplay = await post('/api/orders/send-to-kitchen', {
    orderId: 'order_partial', clientRequestId: 'order_partial', tableId: '1', total: 100, origin: 'pdv',
    sellerId: admin.seller.id, items: [{ ...detailedOrderItem, id: 'item_partial_retry' }],
  }, admin.sessionToken);
  assert.equal(orderReplay.data.duplicate, true);
  assert.equal(orderReplay.data.request.id, order.data.request.id);
  assert.equal(orderReplay.data.inventorySync, null);
  for (const query of [
    "SELECT COUNT(*) AS count FROM order_items WHERE order_id = 'order_partial'",
    "SELECT COUNT(*) AS count FROM service_requests WHERE id = 'new_order_order_partial'",
    "SELECT COUNT(*) AS count FROM estoque_movimentacoes WHERE order_item_id IN ('item_partial', 'item_partial_retry')",
  ]) assert.equal(Number((await getScalar(query)).count), 1, query);
  const caipirinhaMovements = await getScalar("SELECT COUNT(*) AS count FROM estoque_movimentacoes WHERE order_item_id = 'item_partial' AND source_item_kind = 'recipe' AND source_item_id = 'ingredient_caipirinha_test'");
  assert.equal(Number(caipirinhaMovements.count), 1, 'um adicional chamado Limão não pode aplicar novamente a ficha da Caipirinha Limão');

  const orderSnapshot = await fetchJson('/api/app/init?view=pdv', { token: admin.sessionToken });
  const orderRequest = orderSnapshot.data.serviceRequests.find((request) => request.id === 'new_order_order_partial');
  assert.ok(orderRequest, 'new order request must be present in the PDV snapshot');
  assert.equal(orderRequest.orderId, 'order_partial');
  assert.equal(orderRequest.items[0].name, 'Produto Teste');
  assert.equal(orderRequest.items[0].selectedModifiers[0].name, 'Limão');
  assert.equal(orderRequest.items[0].notes, 'Pouco açúcar');
  const activeTableItem = orderSnapshot.data.tables
    .find((table) => table.id === '1')
    ?.orders.find((item) => item.id === 'item_partial');
  assert.ok(activeTableItem, 'the active table must expose the persisted order item');
  assert.ok(activeTableItem.orderedAt, 'the active item must expose the server order timestamp for the PDV');
  assert.equal(Number.isNaN(Date.parse(activeTableItem.orderedAt)), false, 'the PDV order timestamp must be ISO-compatible');

  await testDb.execute(`
    INSERT INTO service_requests (id, table_id, type, status, message)
    SELECT 'new_order_same_text', table_id, type, 'pending', message FROM service_requests WHERE id = 'new_order_order_partial'
  `);
  const ack = await post('/api/service-requests/resolve', {
    requestId: 'new_order_same_text', tableId: '1', type: 'new_order', message: orderRequest.message, currentStatus: 'pending',
  }, admin.sessionToken);
  assert.equal(ack.data.status, 'resolved');
  const stillPending = await getScalar("SELECT status FROM service_requests WHERE id = 'new_order_order_partial'");
  assert.equal(stillPending.status, 'pending', 'confirmar uma solicitação não pode encerrar outro pedido igual');
  await post('/api/service-requests/clear', { requestId: 'new_order_same_text' }, admin.sessionToken);

  const deliveredCompletion = await post('/api/orders/status', {
    orderId: 'order_partial:kitchen',
    status: 'ready',
    completionMode: 'delivered',
  }, admin.sessionToken);
  assert.equal(deliveredCompletion.ok, true);
  assert.equal(deliveredCompletion.data.request.status, 'resolved', 'bar delivery must not create a pending PDV alert');
  const deliveredRequest = await getScalar("SELECT status FROM service_requests WHERE id = 'order_ready_order_partial'");
  assert.equal(deliveredRequest.status, 'resolved', 'delivered orders must remain available only in the attended history');
  const deliveredTicket = await getScalar("SELECT status FROM production_tickets WHERE id = 'order_partial:kitchen'");
  assert.equal(deliveredTicket.status, 'ready', 'the production ticket must leave the active station after delivery');

  await testDb.batch([
    { sql: "INSERT INTO categories (id, name, sort_order, visible) VALUES ('cat_dispatch_food', 'Pratos', 10, 1), ('cat_dispatch_bar', 'Drinks', 11, 1)" },
    { sql: "INSERT INTO estoque_produtos (id, empresa_id, nome, categoria, ativo, quantidade_atual, estoque_minimo, created_at) VALUES ('stock_dispatch_food', 'empresa_test', 'Comida teste', 'Teste', 1, 20, 0, ?), ('stock_dispatch_bar', 'empresa_test', 'Bebida teste', 'Teste', 1, 20, 0, ?)", args: [Math.floor(Date.now() / 1000), Math.floor(Date.now() / 1000)] },
    { sql: "INSERT INTO menu (id, name, description, price, category_id, image, visible, remote_stock_id, cost, sort_order) VALUES ('prod_dispatch_food', 'Comida teste', '', 10, 'cat_dispatch_food', '', 1, 'stock_dispatch_food', 0, 10), ('prod_dispatch_bar', 'Bebida teste', '', 10, 'cat_dispatch_bar', '', 1, 'stock_dispatch_bar', 0, 11)" },
  ], 'write');
  const dispatchItem = (id, station) => ({
    id,
    productId: `prod_dispatch_${station}`,
    name: station === 'food' ? 'Comida teste' : 'Bebida teste',
    categoryId: `cat_dispatch_${station}`,
    categoryName: station === 'food' ? 'Pratos' : 'Drinks',
    price: 10,
    quantity: 1,
    selectedModifiers: [],
    notes: '',
  });
  const dispatchItems = (prefix) => [dispatchItem(`${prefix}_food`, 'food'), dispatchItem(`${prefix}_bar`, 'bar')];

  const barOnly = await post('/api/orders/send-to-kitchen', {
    orderId: 'order_dispatch_bar_only', tableId: '1', total: 20, origin: 'pdv', sellerId: admin.seller.id,
    items: dispatchItems('bar_only'), dispatchTargets: { kitchen: false, bar: true },
  }, admin.sessionToken);
  assert.equal(barOnly.data.sentToProduction, true);
  assert.equal((await getScalar("SELECT status FROM production_tickets WHERE id = 'order_dispatch_bar_only:kitchen'")).status, 'skipped');
  const barOnlyKitchen = await fetchJson('/api/app/init?view=kitchen', { token: admin.sessionToken });
  const barOnlyBar = await fetchJson('/api/app/init?view=bar', { token: admin.sessionToken });
  assert.equal(barOnlyKitchen.data.kitchenData.orders.some(order => order.orderId === 'order_dispatch_bar_only'), false);
  assert.equal(barOnlyBar.data.kitchenData.orders.some(order => order.orderId === 'order_dispatch_bar_only'), true);
  await post('/api/orders/status', { orderId: 'order_dispatch_bar_only:bar', status: 'ready', completionMode: 'delivered' }, admin.sessionToken);
  assert.equal((await getScalar("SELECT status FROM orders WHERE id = 'order_dispatch_bar_only'")).status, 'ready');

  const kitchenOnly = await post('/api/orders/send-to-kitchen', {
    orderId: 'order_dispatch_kitchen_only', tableId: '1', total: 20, origin: 'pdv', sellerId: admin.seller.id,
    items: dispatchItems('kitchen_only'), dispatchTargets: { kitchen: true, bar: false },
  }, admin.sessionToken);
  assert.equal(kitchenOnly.data.request.status, 'suppressed');
  assert.equal((await getScalar("SELECT status FROM production_tickets WHERE id = 'order_dispatch_kitchen_only:bar'")).status, 'skipped');
  const kitchenOnlyKitchen = await fetchJson('/api/app/init?view=kitchen', { token: admin.sessionToken });
  const kitchenOnlyBar = await fetchJson('/api/app/init?view=bar', { token: admin.sessionToken });
  assert.equal(kitchenOnlyKitchen.data.kitchenData.orders.some(order => order.orderId === 'order_dispatch_kitchen_only'), true);
  assert.equal(kitchenOnlyBar.data.kitchenData.orders.some(order => order.orderId === 'order_dispatch_kitchen_only'), false);

  const neitherStation = {
    orderId: 'order_dispatch_neither', tableId: '1', total: 20, origin: 'pdv', sellerId: admin.seller.id,
    items: dispatchItems('neither'), dispatchTargets: { kitchen: false, bar: false },
  };
  const manualOrder = await post('/api/orders/send-to-kitchen', neitherStation, admin.sessionToken);
  assert.equal(manualOrder.data.sentToProduction, false);
  assert.equal(manualOrder.data.request.status, 'suppressed');
  assert.equal((await getScalar("SELECT status FROM orders WHERE id = 'order_dispatch_neither'")).status, 'ready');
  assert.equal(Number((await getScalar("SELECT COUNT(*) AS count FROM order_items WHERE order_id = 'order_dispatch_neither'")).count), 2);
  const manualRetry = await post('/api/orders/send-to-kitchen', neitherStation, admin.sessionToken);
  assert.equal(manualRetry.data.duplicate, true);
  assert.equal(manualRetry.data.request.status, 'suppressed');
  assert.equal(Number((await getScalar("SELECT COUNT(*) AS count FROM orders WHERE id = 'order_dispatch_neither'")).count), 1);
  const manualKitchen = await fetchJson('/api/app/init?view=kitchen', { token: admin.sessionToken });
  const manualBar = await fetchJson('/api/app/init?view=bar', { token: admin.sessionToken });
  assert.equal(manualKitchen.data.kitchenData.orders.some(order => order.orderId === 'order_dispatch_neither'), false);
  assert.equal(manualBar.data.kitchenData.orders.some(order => order.orderId === 'order_dispatch_neither'), false);

  const partial = await post('/api/table-payments', {
    id: 'partial_1',
    tableId: '1',
    tableNumber: 1,
    method: 'credit',
    amount: 40,
  }, admin.sessionToken);
  assert.equal(partial.ok, true);
  assert.equal(partial.data.payment.id, 'partial_1');

  const partialRetry = await post('/api/table-payments', {
    id: 'partial_1',
    tableId: '1',
    tableNumber: 1,
    method: 'credit',
    amount: 40,
  }, admin.sessionToken);
  assert.equal(partialRetry.ok, true);
  assert.equal(partialRetry.data.idempotent, true);

  const partialAudit = await getScalar("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'partial_payment_registered' AND details LIKE '%partial_1%'");
  assert.equal(Number(partialAudit.count), 1, 'partial payment retry must not duplicate audit');

  const afterOrderStock = await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'");
  assert.equal(Number(afterOrderStock.quantidade_atual), 9, 'send-to-kitchen should decrement stock once');

  await post('/api/tables/open', { tableId: '2', wasAvailable: true }, admin.sessionToken);
  const cancellableOrder = await post('/api/orders/send-to-kitchen', {
    orderId: 'order_cancel',
    tableId: '2',
    total: 100,
    origin: 'pdv',
    sellerId: admin.seller.id,
    items: [orderItem('item_cancel')],
  }, admin.sessionToken);
  assert.equal(cancellableOrder.ok, true);
  const afterCancellableOrder = await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'");
  assert.equal(Number(afterCancellableOrder.quantidade_atual), 8);

  const cancelled = await post('/api/order-items/delete', {
    itemId: 'item_cancel',
    cancelContext: {
      tableNumber: 2,
      itemName: 'Produto Teste',
      quantity: 1,
      sellerName: 'Admin',
      sellerPermission: 'admin',
      reasonCode: 'test',
      reasonLabel: 'Teste automatizado',
      reasonNotes: 'Cancelamento validado pelo teste',
    },
  }, admin.sessionToken);
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.data.inventoryReversalCount, 1);
  const afterCancelStock = await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'");
  assert.equal(Number(afterCancelStock.quantidade_atual), 9, 'cancelamento deve devolver ao estoque o item baixado');
  const cancelReversal = await getScalar("SELECT COUNT(*) AS count FROM estoque_movimentacoes WHERE order_item_id = 'item_cancel' AND source_item_kind = 'cancel_reversal'");
  assert.equal(Number(cancelReversal.count), 1, 'cancelamento deve registrar estorno auditável e idempotente');

  await post('/api/order-items/delete', {
    itemId: 'item_cancel',
    cancelContext: {
      tableNumber: 2,
      itemName: 'Produto Teste',
      quantity: 1,
      sellerName: 'Admin',
      sellerPermission: 'admin',
      reasonCode: 'test',
      reasonLabel: 'Teste automatizado',
      reasonNotes: 'Repetição idempotente do cancelamento',
    },
  }, admin.sessionToken);
  const afterCancelRetryStock = await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'");
  assert.equal(Number(afterCancelRetryStock.quantidade_atual), 9, 'retry do cancelamento não pode devolver o estoque duas vezes');

  const modifierItem = {
    ...orderItem('item_cancel_modifier'),
    selectedModifiers: [{ id: 'stock_modifier', name: 'Adicional Teste', price: 10.9 }],
  };
  await post('/api/orders/send-to-kitchen', {
    orderId: 'order_cancel_modifier', tableId: '2', total: 110.9, origin: 'pdv',
    sellerId: admin.seller.id, items: [modifierItem],
  }, admin.sessionToken);
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'")).quantidade_atual), 8);
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_modifier'")).quantidade_atual), 9);
  const modifierCancelContext = {
    tableNumber: 2, reasonCode: 'test', reasonLabel: 'Teste automatizado', reasonNotes: 'Adicional lançado por engano',
  };
  await post('/api/order-items/modifier/delete', {
    itemId: modifierItem.id, modifierId: 'stock_modifier', cancelContext: modifierCancelContext,
  }, operator.sessionToken, 403);
  const modifierCancelled = await post('/api/order-items/modifier/delete', {
    itemId: modifierItem.id, modifierId: 'stock_modifier', cancelContext: { ...modifierCancelContext, reasonNotes: '' },
  }, pdvAdmin.sessionToken);
  assert.equal(modifierCancelled.data.inventoryReversalCount, 1);
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_modifier'")).quantidade_atual), 10,
    'o cancelamento do adicional deve estornar só a sua baixa');
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'")).quantidade_atual), 8,
    'o cancelamento do adicional não deve estornar o prato');
  const remainingModifierItem = await getScalar("SELECT selected_modifiers FROM order_items WHERE id = 'item_cancel_modifier'");
  assert.deepEqual(JSON.parse(remainingModifierItem.selected_modifiers), [], 'o prato deve permanecer na mesa');
  assert.equal(Number((await getScalar("SELECT total FROM orders WHERE id = 'order_cancel_modifier'")).total), 100);
  assert.equal(Number((await getScalar("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'order_modifier_cancelled' AND details LIKE '%item_cancel_modifier%'")).count), 1);
  const modifierRetry = await post('/api/order-items/modifier/delete', {
    itemId: modifierItem.id, modifierId: 'stock_modifier', cancelContext: modifierCancelContext,
  }, admin.sessionToken);
  assert.equal(modifierRetry.data.idempotent, true);
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_modifier'")).quantidade_atual), 10);
  await post('/api/order-items/delete', {
    itemId: modifierItem.id,
    cancelContext: { ...modifierCancelContext, reasonNotes: '', itemName: modifierItem.name, quantity: 1,
      sellerName: 'Admin', sellerPermission: 'admin' },
  }, operator.sessionToken, 403);
  await post('/api/order-items/delete', {
    itemId: modifierItem.id,
    cancelContext: { ...modifierCancelContext, reasonNotes: '', itemName: modifierItem.name, quantity: 1,
      sellerName: 'Admin', sellerPermission: 'admin' },
  }, pdvAdmin.sessionToken);
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'")).quantidade_atual), 9,
    'cancelamento posterior do prato não pode estornar o adicional uma segunda vez');

  const keptModifierItem = {
    ...orderItem('item_keep_modifier'),
    selectedModifiers: [{ id: 'stock_modifier', name: 'Adicional Teste', price: 10.9 }],
  };
  await post('/api/orders/send-to-kitchen', {
    orderId: 'order_keep_modifier', tableId: '2', total: 110.9, origin: 'pdv',
    sellerId: admin.seller.id, items: [keptModifierItem],
  }, admin.sessionToken);
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'")).quantidade_atual), 8);
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_modifier'")).quantidade_atual), 9);
  await post('/api/order-items/product/delete', {
    itemId: keptModifierItem.id, keepModifierId: 'stock_modifier', cancelContext: modifierCancelContext,
  }, operator.sessionToken, 403);
  const productOnlyCancel = await post('/api/order-items/product/delete', {
    itemId: keptModifierItem.id, keepModifierId: 'stock_modifier', cancelContext: { ...modifierCancelContext, reasonNotes: '' },
  }, pdvAdmin.sessionToken);
  assert.equal(productOnlyCancel.data.item.productId, 'prod_standalone_modifier');
  assert.equal(productOnlyCancel.data.item.price, 10.9, 'preço histórico do adicional não deve virar o preço atual do SKU');
  assert.equal(Number((await getScalar("SELECT COUNT(*) AS count FROM order_items WHERE id = 'item_keep_modifier'")).count), 0);
  assert.equal(Number((await getScalar("SELECT total FROM orders WHERE id = 'order_keep_modifier'")).total), 10.9);
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'")).quantidade_atual), 9,
    'cancelar só o prato deve estornar apenas o prato');
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_modifier'")).quantidade_atual), 9,
    'adicional mantido deve continuar baixado no estoque');
  assert.equal(Number((await getScalar(
    "SELECT COUNT(*) AS count FROM estoque_movimentacoes WHERE order_item_id = ? AND tipo_movimentacao = 'saida'",
    [productOnlyCancel.data.item.id],
  )).count), 1, 'baixa do adicional deve acompanhar seu novo item');
  assert.equal(Number((await getScalar("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'order_item_product_cancelled_modifier_kept' AND details LIKE '%item_keep_modifier%'")).count), 1);
  const keepRetry = await post('/api/order-items/product/delete', {
    itemId: keptModifierItem.id, keepModifierId: 'stock_modifier', cancelContext: modifierCancelContext,
  }, admin.sessionToken);
  assert.equal(keepRetry.data.idempotent, true);
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_modifier'")).quantidade_atual), 9);
  await post('/api/order-items/delete', {
    itemId: productOnlyCancel.data.item.id,
    cancelContext: { ...modifierCancelContext, itemName: 'Adicional Teste Lata', quantity: 1,
      sellerName: 'Admin', sellerPermission: 'admin' },
  }, admin.sessionToken);
  assert.equal(Number((await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_modifier'")).quantidade_atual), 10,
    'cancelamento posterior do SKU deve estornar o adicional uma única vez');

  await post('/api/orders/send-to-kitchen', {
    orderId: 'order_unlinked_modifier', tableId: '2', total: 105, origin: 'pdv',
    sellerId: admin.seller.id,
    items: [{ ...orderItem('item_unlinked_modifier'),
      selectedModifiers: [{ id: 'not_a_sku', name: 'Extra sem SKU', price: 5 }] }],
  }, admin.sessionToken);
  await post('/api/order-items/product/delete', {
    itemId: 'item_unlinked_modifier', keepModifierId: 'not_a_sku', cancelContext: modifierCancelContext,
  }, admin.sessionToken, 409);
  assert.equal(Number((await getScalar("SELECT COUNT(*) AS count FROM order_items WHERE id = 'item_unlinked_modifier'")).count), 1,
    'sem SKU inequívoco, o cancelamento deve falhar sem alterar o pedido');
  await post('/api/order-items/delete', {
    itemId: 'item_unlinked_modifier',
    cancelContext: { ...modifierCancelContext, itemName: 'Produto Teste', quantity: 1,
      sellerName: 'Admin', sellerPermission: 'admin' },
  }, admin.sessionToken);

  const identificationCoupon = await post('/api/coupons/create', {
    code: 'JOAO',
    amount: 0,
    benefitType: 'identification',
    benefitLabel: 'Identificacao hostess: Joao',
    ruleJson: JSON.stringify({ type: 'identification', label: 'Identificacao hostess: Joao' }),
  }, admin.sessionToken);
  assert.equal(identificationCoupon.ok, true, 'cupom de identificação sem desconto deve ser criado');

  const validatedIdentificationCoupon = await post('/api/coupons/validate', {
    code: 'JOAO',
    tableId: '3',
    subtotal: 100,
    serviceFee: 10,
    discount: 0,
  }, admin.sessionToken);
  assert.equal(validatedIdentificationCoupon.data.coupon.appliedAmount, 0, 'identificação não pode alterar o valor da conta');
  assert.equal(validatedIdentificationCoupon.data.coupon.selectedBenefit, 'identification');

  const identificationFixture = createClient({url:dbUrl});
  await identificationFixture.execute(
    "INSERT INTO menu (id, name, price, category_id, visible) VALUES ('unlinked_test','Produto sem vínculo Teste',100,'cat_test',1)",
  );
  await identificationFixture.batch(["INSERT INTO orders(id,table_id,status,total) VALUES('identification_order','3','pending',100)","INSERT INTO order_items(id,order_id,product_id,quantity,price_at_time,selected_modifiers) VALUES('identification_item','identification_order','unlinked_test',1,100,'[]')"]);
  identificationFixture.close();
  const identificationSession = await getScalar("SELECT qr_session_revision FROM tables WHERE id='3'");
  const identificationClosePayload = {
    tableSessionRevision: Number(identificationSession.qr_session_revision||1),
    tableId: '3',
    tableNumber: 3,
    sellerId: 'seller_test',
    sellerName: 'Vendedor Teste',
    subtotal: 100,
    serviceFee: 10,
    discount: 0,
    couponCode: 'JOAO',
    couponAmount: 0,
    couponBenefit: 'identification',
    total: 110,
    payments: [{ id: 'identification_payment', method: 'pix', amount: 110 }],
  };
  const identificationClosed = await post('/api/bills/close', identificationClosePayload, admin.sessionToken);
  assert.equal(identificationClosed.ok, true, 'conta com identificação deve fechar normalmente');
  const identificationCouponAfterClose = await getScalar("SELECT status FROM pdv_coupons WHERE code = 'JOAO'");
  assert.equal(identificationCouponAfterClose.status, 'active', 'identificação deve continuar disponível após o fechamento');
  const identificationBill = await getScalar("SELECT coupon_code, coupon_amount, coupon_benefit FROM closed_bills WHERE table_number = 3 ORDER BY closed_at DESC LIMIT 1");
  assert.equal(identificationBill.coupon_code, 'JOAO', 'fechamento deve registrar o código de identificação');
  assert.equal(Number(identificationBill.coupon_amount), 0, 'identificação não deve criar desconto');
  assert.equal(identificationBill.coupon_benefit, 'identification');

  const discountTable = await getScalar("SELECT qr_session_revision FROM tables WHERE id='1'");
  const grantInput = {tableId:'1',sessionRevision:Number(discountTable.qr_session_revision||1),amountCents:599,expectedRevision:0,reason:'Ajuste teste proprietário'};
  await post('/api/tables/discount',grantInput,admin.sessionToken,403);
  const grant = await post('/api/tables/discount',grantInput,owner.sessionToken);
  assert.equal(grant.data.amount_cents,599);
  assert.equal((await getScalar("SELECT count(*) n FROM table_session_discounts WHERE table_id!='1'")).n,0);
  await post('/api/tables/discount',grantInput,owner.sessionToken,409);
  await post('/api/tables/discount',{...grantInput,amountCents:0,expectedRevision:1},admin.sessionToken,403);
  const closeFixtureDb=createClient({url:dbUrl});
  const closeFixtureItems=(await closeFixtureDb.execute("SELECT oi.* FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.table_id='1' AND o.status!='closed'")).rows;
  closeFixtureDb.close();
  const actualCloseSubtotal=Number(closeFixtureItems.reduce((sum,row)=>sum+Number(row.quantity)*(Number(row.price_at_time)+JSON.parse(row.selected_modifiers||'[]').reduce((m,x)=>m+Number(x.price||0),0)),0).toFixed(2));
  const actualCloseFee=Number((actualCloseSubtotal*.1).toFixed(2));
  const actualCloseTotal=Number((actualCloseSubtotal+actualCloseFee-5.99).toFixed(2));
  const closePayload = {
    savedDiscountRevision:1,
    tableSessionRevision:Number(discountTable.qr_session_revision||1),
    tableId: '1',
    tableNumber: 1,
    sellerId: 'seller_test',
    sellerName: 'Vendedor Teste',
    subtotal: actualCloseSubtotal,
    serviceFee: actualCloseFee,
    discount: 5.99,
    total: actualCloseTotal,
    payments: [
      { id: 'partial_1', method: 'credit', amount: 40 },
      { id: 'close_payment_1', method: 'credit', amount: Number((actualCloseTotal-40).toFixed(2)) },
    ],
  };
  const closed = await post('/api/bills/close', closePayload, admin.sessionToken);
  assert.equal(closed.ok, true);
  assert.equal(closed.data.skipped, false);
  assert.ok(closed.data.closedBill?.id);

  await post('/api/bills/close', closePayload, admin.sessionToken,409); // consumed physical session must not close a later attendance

  const afterCloseStock = await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'");
  assert.equal(Number(afterCloseStock.quantidade_atual), 9, 'close retry must not decrement stock again');

  const movementCount = await getScalar("SELECT COUNT(*) AS count FROM estoque_movimentacoes WHERE produto_id = 'stock_test' AND origem = 'pdv' AND order_item_id = 'item_partial' AND tipo_movimentacao = 'saida'");
  assert.equal(Number(movementCount.count), 1, 'stock movement should remain idempotent for the sold item');

  const dbForReconciliation = createClient({ url: dbUrl });
  await dbForReconciliation.execute({
    sql: `
      INSERT INTO menu
        (id, name, description, price, category_id, image, visible, delivery_visible, remote_stock_id, cost, sort_order)
      VALUES ('prod_pending_inventory', 'Produto sem vínculo', '', 10, 'cat_test', '', 1, 1, NULL, 0, 1)
    `,
  });
  const counterSale = await post('/api/counter-sales/close', {
    orderId: 'counter_pending_inventory',
    subtotal: 10,
    total: 10,
    payments: [{ id: 'pending_inventory', method: 'credit', amount: 10 }],
    items: [{
      id: 'item_pending_inventory',
      productId: 'prod_pending_inventory',
      name: 'Produto sem vínculo',
      price: 10,
      quantity: 1,
      selectedModifiers: [],
      notes: '',
    }],
  }, admin.sessionToken);
  assert.equal(counterSale.ok, true);
  assert.ok(counterSale.data.closedBill?.id, 'financial counter sale must complete even when stock needs reconciliation');
  const pendingEvent = await getScalar("SELECT status FROM integration_events WHERE id = 'pdv_counter_counter_pending_inventory'");
  assert.equal(pendingEvent.status, 'inventory_attention', 'unmatched stock must remain visibly reconcilable');

  await dbForReconciliation.execute({
    sql: "UPDATE menu SET remote_stock_id = 'stock_test' WHERE id = 'prod_pending_inventory'",
  });
  const reconciled = await post('/api/inventory/reconcile-pending', {
    limit: 10,
    includeAttention: true,
  }, admin.sessionToken);
  assert.equal(reconciled.ok, true);
  assert.equal(reconciled.data.completed >= 1, true, 'manual reconciliation must complete after linkage is fixed');
  const reconciledEvent = await getScalar("SELECT status FROM integration_events WHERE id = 'pdv_counter_counter_pending_inventory'");
  assert.equal(reconciledEvent.status, 'completed');
  const afterReconciliationStock = await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'");
  assert.equal(Number(afterReconciliationStock.quantidade_atual), 8, 'reconciliation must apply the missing stock movement once');

  await post('/api/inventory/reconcile-pending', {
    limit: 10,
    includeAttention: true,
  }, admin.sessionToken);
  const afterReconciliationRetryStock = await getScalar("SELECT quantidade_atual FROM estoque_produtos WHERE id = 'stock_test'");
  assert.equal(Number(afterReconciliationRetryStock.quantidade_atual), 8, 'reconciliation retry must remain idempotent');

  const counterAtomicSale = {
    orderId: 'counter_atomic_failure',
    subtotal: 19.90,
    total: 19.90,
    payments: [{ id: 'atomic_failure', method: 'credit', amount: 19.90 }],
    items: [{ ...orderItem('item_counter_atomic'), productId: 'prod_counter_atomic', price: 19.90 }],
  };
  const counterPath = '/api/counter-sales/close';
  const counterIntegrationId = 'pdv_counter_counter_atomic_failure';
  await dbForReconciliation.execute(
    "INSERT INTO menu (id, name, price, category_id, visible, remote_stock_id) VALUES ('prod_counter_atomic','Produto Balcão Teste',19.90,'cat_test',1,'stock_test')",
  );
  assert.equal((await post(counterPath, counterAtomicSale, '', 401)).ok, false);
  await post(counterPath, { ...counterAtomicSale, orderId: undefined }, admin.sessionToken, 400);
  await post(counterPath, { ...counterAtomicSale, orderId: 'counter_other_ref' }, admin.sessionToken, 400);
  await post(counterPath, counterAtomicSale, operator.sessionToken, 403, REMOTE_IP_HEADERS);
  await dbForReconciliation.execute(`
    CREATE TRIGGER counter_fixture_abort BEFORE INSERT ON closed_bills
    WHEN NEW.id='pdv_counter_counter_atomic_failure'
    BEGIN SELECT RAISE(ABORT, 'counter test failed before close'); END`);
  const failed = await post(counterPath, counterAtomicSale, admin.sessionToken, 500);
  assert.equal(failed.ok, false);
  assert.equal(failed.error, 'Serviço temporariamente indisponível.');
  const counterCounts = () => getScalar(`
    SELECT
      (SELECT count(*) FROM orders WHERE id=?) AS orders,
      (SELECT count(*) FROM order_items WHERE order_id=?) AS items,
      (SELECT count(*) FROM closed_bills WHERE id=?) AS bills,
      (SELECT count(*) FROM audit_logs WHERE action='counter_sale_closed' AND json_extract(details,'$.eventId')=?) AS audit,
      (SELECT count(*) FROM estoque_movimentacoes WHERE order_id=? AND tipo_movimentacao='saida') AS stock
  `, [counterAtomicSale.orderId, counterAtomicSale.orderId, counterIntegrationId, counterIntegrationId, counterAtomicSale.orderId]);
  assert.deepEqual(Object.values(await counterCounts()), [0, 0, 0, 0, 0]);
  assert.equal(Number((await getScalar('SELECT count(*) n FROM integration_events WHERE id=?', [counterIntegrationId])).n), 0);

  await dbForReconciliation.execute('DROP TRIGGER counter_fixture_abort');
  const [retried, concurrent] = await Promise.all([1, 2].map(() => post(counterPath, counterAtomicSale, admin.sessionToken)));
  assert.deepEqual(concurrent.data.closedBill, retried.data.closedBill);
  assert.notEqual(concurrent.data.skipped, retried.data.skipped);
  assert.equal(retried.ok, true);
  assert.equal(retried.data.closedBill.id, counterIntegrationId);
  assert.equal(retried.data.closedBill.tableId, `counter:${counterAtomicSale.orderId}`);
  assert.equal(retried.data.closedBill.tableNumber, 0);
  assert.equal(retried.data.closedBill.total, 19.90);
  const operationalOrder = await getScalar('SELECT table_id, origin FROM orders WHERE id=?', [counterAtomicSale.orderId]);
  assert.equal(operationalOrder.table_id, null);
  assert.equal(operationalOrder.origin, 'counter');
  assert.equal((await getScalar('SELECT status FROM integration_events WHERE id=?', [counterIntegrationId])).status, 'completed');
  await dbForReconciliation.execute("UPDATE integration_events SET updated_at=1 WHERE id='pdv_counter_counter_atomic_failure'");
  const replay = await post(counterPath, counterAtomicSale, admin.sessionToken);
  assert.equal(replay.data.skipped, true);
  assert.deepEqual(replay.data.closedBill, retried.data.closedBill);
  await post(counterPath, { ...counterAtomicSale, items: [{ ...counterAtomicSale.items[0], notes: 'outro pedido' }] }, admin.sessionToken, 409);
  await post(counterPath, counterAtomicSale, operator.sessionToken, 409);
  const receiptId = `receipt_${counterIntegrationId}`;
  const audit = await getScalar('SELECT details FROM audit_logs WHERE id=?', [receiptId]);
  await dbForReconciliation.execute({sql:"UPDATE audit_logs SET details='{}' WHERE id=?", args:[receiptId]});
  await post(counterPath, counterAtomicSale, admin.sessionToken, 409);
  await dbForReconciliation.execute({sql:'UPDATE audit_logs SET details=? WHERE id=?', args:[audit.details, receiptId]});
  assert.deepEqual(Object.values(await counterCounts()), [1, 1, 1, 1, 1]);
  const salesHistory = await fetchJson('/api/closed-bills', { token: admin.sessionToken, headers: AUTHORIZED_IP_HEADERS });
  assert.ok(salesHistory.data.closedBills.some((bill) => bill.id === counterIntegrationId && bill.total === 19.90));
  assert.equal((await getScalar('SELECT count(*) AS n FROM pragma_foreign_key_check')).n, 0);

  const tipped = {
    ...counterAtomicSale, orderId: 'counter_tip_credit', total: 22.49, serviceFee: 2.59,
    items: [{...counterAtomicSale.items[0], id:'item_tip_credit'}],
    payments: [{id:'tip_credit',method:'credit',amount:22.49}],
  };
  await post(counterPath, {...tipped, serviceFee: 2.58}, admin.sessionToken, 400);
  await post(counterPath, {...tipped, serviceFee: 2.58, total:22.48,
    payments:[{...tipped.payments[0],amount:22.48}]}, admin.sessionToken, 400);
  const withTip = await post(counterPath, tipped, admin.sessionToken);
  assert.equal(withTip.data.closedBill.serviceFee, 2.59);
  const again = await post(counterPath, tipped, admin.sessionToken);
  assert.equal(again.data.skipped, true);
  assert.deepEqual(again.data.closedBill, withTip.data.closedBill);

  const appliedPayment = await getScalar("SELECT status, applied_closed_bill_id FROM table_payments WHERE id = 'partial_1'");
  assert.equal(appliedPayment.status, 'applied', 'partial payment should be applied after close');
  assert.ok(appliedPayment.applied_closed_bill_id, 'partial payment should point to closed bill');


  if (commissioned) {
    for (const source of ['menu','orders','order_items','closed_bills','table_payments']) {
      const row=await getScalar("SELECT count(*) n FROM pdv_record_origins WHERE source_table=? AND empresa_id='empresa_test' AND installation='becoartes-operational'",[source]);
      assert.ok(Number(row.n)>0, `Official BFF flow must attest a fresh ${source} record`);
    }
    assert.equal(Number((await getScalar("SELECT count(*) n FROM pdv_record_origins WHERE source_table='menu' AND record_id='prod_test'")).n),0,
      'An unbound fixture writer is never attributed to the BFF.');
    console.log('Commissioned HTTP BFF: menu, orders, order items, partial payment and closure verified.');
  }
  console.log(JSON.stringify({
    ok: true,
    covered: [
      'permissao_negada',
      'pin_hash_forjado_bloqueado',
      'pin_scrypt_migracao_transparente',
      'autorizacao_administrativa_do_computador',
      'bloqueio_de_terminal_movel',
      'terminal_pdv_confiavel_sem_dependencia_de_ip',
      'pin_admin_emergencia_fecha_caixa',
      'fechamento_bloqueado_notifica_superadmin',
      'pin_invalido_notifica_superadmin',
      'fechamento_concluido_notifica_superadmin',
      'contagem_fisica_diaria_consultavel',
      'pagamento_parcial',
      'pedido_entregue_sem_alerta_pendente_no_pdv',
      'envio_seletivo_cozinha_bar_sem_duplicar_conta',
      'retry_pagamento_parcial',
      'fechamento',
      'retry_fechamento',
      'estoque_idempotente',
      'adicional_nao_duplica_ficha_cmv',
      'cmv_vinculado_ao_produto_pdv',
      'cancelamento_estorna_estoque',
      'retry_cancelamento_idempotente',
      'cancelamento_do_prato_mantem_adicional_com_sku_e_preco_historico',
      'cancelamento_do_adicional_separado_e_estoque_idempotente',
      'venda_balcao_com_estoque_pendente',
      'venda_balcao_sem_mesa_fisica_com_fk_ativa',
      'venda_balcao_falha_atomica_retry_e_historico',
      'reconciliacao_estoque_idempotente',
      'cupom_identificacao_reutilizavel_sem_desconto',
    ],
  }, null, 2));
} catch (error) {
  console.error(error);
  if (typeof stderr === 'string' && stderr.trim()) console.error(stderr.trim());
  process.exitCode = 1;
} finally {
  if (child && !child.killed) child.kill('SIGTERM');
  rmSync(dbFile, { force: true });
  rmSync(`${dbFile}-shm`, { force: true });
  rmSync(`${dbFile}-wal`, { force: true });
}
