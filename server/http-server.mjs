import { createServer } from 'node:http';
import { sendJson } from './http.mjs';

export function startBffServer({ port, handleLio, handleJax, handleApi, serveStatic }) {
  return createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (handleJax && await handleJax(req,res,url)) return;
    if (await handleLio(req, res, url)) return;
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' });
      return;
    }
    await serveStatic(req, res, url);
  }).listen(port, process.env.BFF_LISTEN_HOST || (process.env.ZORDON_SAAS_RUNTIME === 'true' ? '127.0.0.1' : '0.0.0.0'), () => {
    console.log(`Becoartes PDV BFF listening on :${port}`);
  });
}
