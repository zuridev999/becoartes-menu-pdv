// Generate a read-only bind mount for the exact 1.36.0 image. Never edit the old release.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const source = readFileSync(0, 'utf8');
assert.equal(createHash('sha256').update(source).digest('hex'),
  'ffbe6b3edd91fe59db7cdee2d257d141c03db39e6ca7fd17cbdf730cf43f5325');
const original = 'async (body, context) => services.closeCounterSaleWithInventorySync(body, context.session)';
assert.equal(source.split(original).length, 2);
process.stdout.write(source.replace(original, `async () => {
    throw Object.assign(new Error('Fechamento do balcão suspenso durante a reversão. Confira o histórico e não cobre novamente.'), { statusCode: 409 });
  }`));
