import json
import urllib.request

BASE = 'http://127.0.0.1:3000/api/v1'


def call(path, method='GET', token=None, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, method=method, data=data)
    req.add_header('Content-Type', 'application/json')
    if token:
        req.add_header('Authorization', 'Bearer ' + token)
    with urllib.request.urlopen(req) as res:
        raw = res.read().decode()
    return json.loads(raw) if raw else None


def login(email):
    return call('/auth/login', 'POST', body={'email': email, 'password': 'Demo12345'})['accessToken']


out = {}
picked = None
for n in range(2, 13):
    tok = login('patient%d@demo.local' % n)
    invs = call('/billing/invoices?limit=50', token=tok)['data']
    bal = [i for i in invs if i['balance'] > 0 and i['status'] not in ('void', 'paid')]
    if bal:
        picked = (n, tok, bal[0])
        out.update(
            patient=n,
            email='patient%d@demo.local' % n,
            invoiceId=bal[0]['id'],
            invoiceNumber=bal[0]['number'],
            balance=bal[0]['balance'],
        )
        break

if not picked:
    raise SystemExit('no invoice with a balance')

n, tok, inv = picked
print('using', out['invoiceNumber'], out['balance'], 'patient', n)

co = call("/billing/invoices/%s/checkout" % inv['id'], 'POST', token=tok)
out['cancel'] = co['paymentId']
out['checkoutUrl'] = co['checkoutUrl']
print('pending payment', co['paymentId'])
json.dump(out, open('/tmp/pay.json', 'w'))
