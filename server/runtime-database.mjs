import { createClient } from '@libsql/client';

export function runtimeDatabase(env, { serverOnly = false } = {}) {
  const url = env.TURSO_DATABASE_URL || (!serverOnly && env.VITE_TURSO_DATABASE_URL);
  const authToken = env.TURSO_AUTH_TOKEN || (!serverOnly && env.VITE_TURSO_AUTH_TOKEN);
  const isLocal = /^file:/i.test(url || '');
  if (!url || (!isLocal && !authToken)) throw new Error('Missing Turso configuration for BFF runtime.');
  return {
    url,
    isLocal,
    connect: () => createClient({ url, ...(authToken ? { authToken } : {}) }),
  };
}
