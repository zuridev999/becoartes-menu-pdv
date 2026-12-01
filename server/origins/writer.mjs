import { becoartesInstallation, originSources, originSchema, referenceGuards } from './schema.mjs';

const reference = /^[a-zA-Z0-9_-]{1,100}$/;
export function originBinding({ installation, empresaId, slug }) {
  if (!installation) return null;
  if (
    installation !== becoartesInstallation ||
    typeof empresaId !== 'string' ||
    !reference.test(empresaId) ||
    slug !== 'becoartes'
  ) {
    throw new Error(
      'PDV origin binding requires the Becoartes installation and explicit company configuration.',
    );
  }
  return Object.freeze({ installation: becoartesInstallation, empresaId, slug: 'becoartes' });
}

export async function verifyOriginCompany(tx, binding) {
  const result = await tx.execute({
    sql: `SELECT id FROM empresas WHERE id=? AND slug='becoartes' AND status='ativo'
    AND (SELECT count(*) FROM empresas WHERE slug='becoartes')=1`,
    args: [binding.empresaId],
  });
  if (result.rows.length !== 1) throw new Error('PDV origin company mismatch.');
}

async function verifyCommission(tx, binding) {
  await verifyOriginCompany(tx, binding);
  const result = await tx.execute({
    sql: `SELECT commissioned_at FROM pdv_origin_installations WHERE installation=? AND empresa_id=?
    AND julianday(commissioned_at)<=julianday('now')`,
    args: [binding.installation, binding.empresaId],
  });
  if (result.rows.length !== 1) throw new Error('PDV origin installation is uncommissioned or inconsistent.');
}

// SQLite omits IF NOT EXISTS in sqlite_schema. Compare the actual definitions
// so similarly named disabled or stale triggers cannot satisfy activation.
export async function verifyOriginGuards(tx) {
  const stored = await tx.execute(
    "SELECT sql FROM sqlite_schema WHERE type='trigger' AND name LIKE 'pdv_origin_%'",
  );
  const definitions = new Set(stored.rows.map((row) => row.sql));
  const expected = [
    ...originSchema.filter((sql) => sql.startsWith('CREATE TRIGGER ')),
    ...referenceGuards.map((guard) => guard.sql),
  ];
  if (
    !expected.every((sql) => definitions.has(sql.replace('CREATE TRIGGER IF NOT EXISTS ', 'CREATE TRIGGER ')))
  ) {
    throw new Error('PDV origin guards missing or changed.');
  }
}

// Called by the commissioning entry point, never as a side effect of BFF startup.
export async function commissionOrigin(tx, configuration) {
  const binding = originBinding(configuration);
  if (!binding) throw new Error('Missing PDV origin installation.');
  await verifyOriginCompany(tx, binding);
  for (const guard of referenceGuards) await tx.execute(guard.sql);
  await verifyOriginGuards(tx);
  // Preparing statements resolves the trigger bodies even when no operational rows exist.
  for (const source of originSources) await tx.execute(`UPDATE ${source} SET id=id WHERE 0`);
  const existing = await tx.execute({
    sql: 'SELECT installation FROM pdv_origin_installations WHERE installation=?',
    args: [binding.installation],
  });
  if (!existing.rows.length)
    await tx.execute({
      sql: `INSERT INTO pdv_origin_installations(installation,empresa_id,commissioned_at)
    VALUES(?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
      args: [binding.installation, binding.empresaId],
    });
  await verifyCommission(tx, binding);
  return { installation: binding.installation, commissioned: !existing.rows.length };
}

// All production SQL is internal to the BFF. Cover known literal/parameterised DML,
// preserving libSQL native batch semantics and unrelated services' transactions.
const trackedDml = new RegExp(
  `\\b(?:INSERT(?:\\s+OR\\s+\\w+)?\\s+INTO|REPLACE\\s+INTO|UPDATE(?:\\s+OR\\s+\\w+)?|DELETE\\s+FROM)\\s+(?:main\\.)?["\`\\[]?(?:${originSources.join('|')})\\b`,
  'i',
);
const touchesSource = (statement) =>
  trackedDml.test(
    typeof statement === 'string'
      ? statement
      : Array.isArray(statement)
        ? statement[0]
        : statement?.sql || '',
  );

export function createOriginWriter(client, configuration) {
  const binding = originBinding(configuration);
  let ready = false;
  const open = binding && {
    sql: `INSERT INTO pdv_origin_write_context(slot, empresa_id, installation)
          VALUES(1, (SELECT i.empresa_id FROM pdv_origin_installations i JOIN empresas e ON e.id=i.empresa_id
          WHERE i.installation=? AND e.id=? AND e.slug='becoartes' AND e.status='ativo'
          AND (SELECT COUNT(*) FROM empresas WHERE slug='becoartes')=1
          AND julianday(i.commissioned_at)<=julianday('now') AND (SELECT foreign_keys FROM pragma_foreign_keys)=1), ?)`,
    args: [binding.installation, binding.empresaId, binding.installation],
  };
  const clear = 'DELETE FROM pdv_origin_write_context WHERE slot=1';
  async function batch(statements, mode) {
    if (!ready || mode === 'read' || !statements.some(touchesSource)) return client.batch(statements, mode);
    const results = await client.batch([open, ...statements, clear], mode || 'write');
    return results.slice(1, -1);
  }

  async function transaction(mode) {
    const tx = await client.transaction(mode);
    if (!ready || mode === 'read') return tx;
    let context;
    const ensure = () => (context ??= tx.execute(open));
    return {
      get closed() {
        return tx.closed;
      },
      async execute(statement, ...args) {
        if (touchesSource(statement)) await ensure();
        return tx.execute(statement, ...args);
      },
      async batch(statements) {
        if (statements.some(touchesSource)) await ensure();
        return tx.batch(statements);
      },
      async executeMultiple(sql) {
        if (touchesSource(sql)) await ensure();
        return tx.executeMultiple(sql);
      },
      close: () => tx.close(),
      rollback: () => tx.rollback(),
      async commit() {
        if (context) {
          await context;
          const result = await tx.execute(clear);
          if (result.rowsAffected !== 1) throw new Error('Lost PDV origin write context.');
        }
        await tx.commit();
      },
    };
  }
  return {
    // BFF calls this after its versioned migration, before business/maintenance writes.
    async activate() {
      if (!binding) return;
      const tx = await client.transaction('read');
      try {
        await verifyCommission(tx, binding);
        await verifyOriginGuards(tx);
        await tx.commit();
        ready = true;
      } finally {
        tx.close();
      }
    },
    db: {
      async execute(statement, ...args) {
        if (!ready || !touchesSource(statement)) return client.execute(statement, ...args);
        const normalized =
          typeof statement === 'string' && args.length ? { sql: statement, args: args[0] } : statement;
        return (await batch([normalized], 'write'))[0];
      },
      batch,
      transaction,
    },
  };
}
