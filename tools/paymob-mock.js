/**
 * Local stand-in for Paymob's Intention API and Unified Checkout, for testing the
 * clinic's online payment screens without real keys. It answers the two calls the
 * backend makes and posts a correctly HMAC-signed transaction callback back to it.
 * Nothing here is Paymob's real behaviour beyond the shapes the backend relies on.
 */
const http = require('http');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = Number(process.env.MOCK_PORT || 4010);
const HMAC_SECRET = process.env.PAYMOB_HMAC_SECRET || 'mock_hmac_secret';
const INTEGRATION_ID = Number((process.env.PAYMOB_INTEGRATION_IDS || '1234').split(',')[0]);

const intentions = new Map();
let counter = 1000;

const HMAC_FIELDS = [
  'amount_cents', 'created_at', 'currency', 'error_occured', 'has_parent_transaction',
  'id', 'integration_id', 'is_3d_secure', 'is_auth', 'is_capture', 'is_refunded',
  'is_standalone_payment', 'is_voided', 'order.id', 'owner', 'pending',
  'source_data.pan', 'source_data.sub_type', 'source_data.type', 'success',
];

const pick = (obj, path) =>
  path.split('.').reduce((v, k) => (v && typeof v === 'object' ? v[k] : undefined), obj);
const asText = (v) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));

function sign(obj) {
  const message = HMAC_FIELDS.map((f) => asText(pick(obj, f))).join('');
  return crypto.createHmac('sha512', HMAC_SECRET).update(message).digest('hex');
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function page(intent, id) {
  const amount = (intent.amount / 100).toFixed(2);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mock payment page</title>
<style>
  body{font-family:system-ui,Segoe UI,Arial,sans-serif;margin:0;background:#0f172a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh}
  .card{background:#fff;color:#0f172a;border-radius:16px;padding:28px;max-width:380px;width:calc(100% - 40px);box-shadow:0 20px 60px rgba(0,0,0,.35)}
  h1{font-size:18px;margin:0 0 4px}
  p{font-size:13px;color:#475569;margin:4px 0}
  .amount{font-size:30px;font-weight:700;margin:14px 0}
  button{width:100%;padding:13px;border:0;border-radius:10px;font-size:15px;font-weight:600;margin-top:10px;cursor:pointer}
  .pay{background:#0f766e;color:#fff}
  .decline{background:#fee2e2;color:#991b1b}
  .cancel{background:#e2e8f0;color:#0f172a}
  small{display:block;margin-top:14px;font-size:11px;color:#94a3b8}
</style></head><body><div class="card">
  <h1>Mock payment page</h1>
  <p>Stand-in for Paymob's unified checkout. No real card is charged.</p>
  <div class="amount">EGP ${amount}</div>
  <p>Intention ${id}</p>
  <button class="pay" onclick="go('success')">Pay successfully</button>
  <button class="decline" onclick="go('decline')">Decline the card</button>
  <button class="cancel" onclick="go('cancel')">Cancel and go back</button>
  <small>Clinic reference: ${intent.reference}</small>
</div>
<script>
function go(outcome){ location.href = '/mock/pay?intent=${id}&outcome=' + outcome; }
</script></body></html>`;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (req.method === 'POST' && url.pathname === '/v1/intention/') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* keep empty */ }
      const n = ++counter;
      const id = `int_${n}`;
      intentions.set(String(n), {
        orderId: String(n),
        amount: Number(body.amount || 0),
        currency: body.currency || 'EGP',
        reference: body.special_reference || '',
        notificationUrl: body.notification_url || '',
        redirectionUrl: body.redirection_url || '',
      });
      console.log('intention', id, body.amount, body.currency, body.special_reference);
      send(res, 200, { id, client_secret: `cs_${n}`, intention_order_id: n });
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/unifiedcheckout/') {
    // The backend sends the browser here with the public key and client secret.
    const secret = url.searchParams.get('clientSecret') || '';
    const n = secret.replace('cs_', '');
    const intent = intentions.get(n);
    if (!intent) return send(res, 404, 'Unknown checkout', 'text/plain');
    return send(res, 200, page(intent, n), 'text/html');
  }

  if (req.method === 'GET' && url.pathname === '/mock/pay') {
    const n = url.searchParams.get('intent') || '';
    const outcome = url.searchParams.get('outcome') || 'success';
    const intent = intentions.get(n);
    if (!intent) return send(res, 404, 'Unknown intention', 'text/plain');

    if (outcome === 'cancel') {
      console.log('cancelled at the mock page; no callback sent', n);
      res.writeHead(302, { Location: intent.redirectionUrl });
      return res.end();
    }

    const obj = {
      id: Number(`${n}${outcome === 'success' ? 1 : 2}`),
      amount_cents: intent.amount,
      created_at: new Date().toISOString(),
      currency: intent.currency,
      error_occured: false,
      has_parent_transaction: false,
      integration_id: INTEGRATION_ID,
      is_3d_secure: true,
      is_auth: false,
      is_capture: false,
      is_refunded: false,
      is_standalone_payment: true,
      is_voided: false,
      order: { id: Number(intent.orderId), merchant_order_id: intent.reference },
      owner: 1,
      pending: false,
      source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
      success: outcome === 'success',
    };
    const hmac = sign(obj);
    const target = new URL(intent.notificationUrl);
    target.searchParams.set('hmac', hmac);
    const payload = JSON.stringify({ type: 'TRANSACTION', obj });

    const post = http.request(
      {
        hostname: target.hostname,
        port: target.port || 80,
        path: target.pathname + target.search,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      },
      (upstream) => {
        let reply = '';
        upstream.on('data', (c) => (reply += c));
        upstream.on('end', () => {
          console.log('callback', outcome, 'for', n, '->', upstream.statusCode, reply);
          res.writeHead(302, { Location: intent.redirectionUrl });
          res.end();
        });
      },
    );
    post.on('error', (err) => {
      console.error('callback failed', err.message);
      res.writeHead(302, { Location: intent.redirectionUrl });
      res.end();
    });
    post.write(payload);
    post.end();
    return;
  }

  send(res, 404, 'Not found', 'text/plain');
});

server.listen(PORT, '127.0.0.1', () => console.log(`mock paymob listening on ${PORT}`));
