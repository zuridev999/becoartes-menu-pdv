import { realpath, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { becoartesInstallation } from '../server/origins/schema.mjs';
import { commissionOrigin } from '../server/origins/writer.mjs';

// Deliberately local. This command accepts neither a remote libSQL URL nor a token.
const [file, empresaId, confirm, ...extra] = process.argv.slice(2);
if (!file || !empresaId || confirm !== '--commission-local' || extra.length || /^(?:\w+:|\/\/)/.test(file)) {
  throw new Error(
    'Usage: node scripts/commission-pdv-origin-local.mjs PATH_TO_EXISTING_SQLITE COMPANY_ID --commission-local',
  );
}
const path = await realpath(resolve(file));
if (!(await stat(path)).isFile()) throw new Error('Expected an existing SQLite file.');
const client = createClient({ url: pathToFileURL(path).href });
try {
  const tx = await client.transaction('write');
  try {
    const outcome = await commissionOrigin(tx, {
      installation: becoartesInstallation,
      empresaId,
      slug: 'becoartes',
    });
    await tx.commit();
    console.log(JSON.stringify(outcome));
  } finally {
    tx.close();
  }
} finally {
  client.close();
}
