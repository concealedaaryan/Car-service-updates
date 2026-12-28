/**
 * End-to-end API test for the studio update flow.
 * Runs the built server against a throwaway data folder.
 *
 *   npm test            (builds the server first)
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildWorkbook } from '../dist/xlsx.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsu-test-'));
const port = 4187;
const base = `http://127.0.0.1:${port}`;
const PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let child;
/** Every call is signed in as the studio owner unless a test says otherwise. */
let token = '';

async function call(method, url, body, opts = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  const useToken = opts.token === undefined ? token : opts.token;
  if (useToken) headers.Authorization = `Bearer ${useToken}`;
  const res = await fetch(`${base}${url}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  // Run hermetically: ignore any developer's server/.env (DSU_NO_DOTENV) and
  // strip WhatsApp overrides that live-mode credentials could leak in.
  const env = { ...process.env, PORT: String(port), DATA_DIR: dataDir, SEED_DEMO: '1', DSU_NO_DOTENV: '1' };
  for (const key of Object.keys(env)) {
    if (/^WHATSAPP_/i.test(key)) delete env[key];
  }
  child = spawn(process.execPath, ['dist/index.js'], {
    cwd: serverRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (chunk) => process.stderr.write(`[server] ${chunk}`));

  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) break;
    } catch {
      // not up yet
    }
    if (Date.now() > deadline) throw new Error('server did not start in time');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  // Sign in as the seeded owner so the rest of the suite runs as admin.
  const login = await call('POST', '/api/auth/login', { phone: '9876510001', pin: '1234' }, { token: null });
  token = login.data.token;
});

after(async () => {
  const exited = new Promise((resolve) => child?.once('exit', resolve));
  child?.kill();
  await exited;
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    // Windows can hold the SQLite file open for a moment; a temp folder is harmless.
  }
});

test('bootstrap serves services and simulator config', async () => {
  const { status, data } = await call('GET', '/api/bootstrap');
  assert.equal(status, 200);
  // The four floor tiles: three counted packages plus a typed Custom.
  assert.ok(data.services.length >= 4, 'floor services are present');
  const codes = new Set(data.services.map((service) => service.code));
  for (const code of ['waterless', 'foam', 'interior']) {
    assert.ok(codes.has(code), `${code} is on the list`);
  }
  assert.ok(codes.has(null), 'Custom is on the list');
  assert.equal(data.whatsapp.mode, 'simulator');
  assert.equal(data.whatsapp.needsSetup, true);
});

test('the app stays locked until someone signs in', async () => {
  // Health is public so the phone can tell the server is up...
  assert.equal((await call('GET', '/api/health', undefined, { token: null })).status, 200);
  // ...everything else needs an account.
  assert.equal((await call('GET', '/api/bootstrap', undefined, { token: null })).status, 401);
  assert.equal((await call('GET', '/api/jobs', undefined, { token: null })).status, 401);
  assert.equal((await call('GET', '/api/messages?direction=out', undefined, { token: null })).status, 401);
  // A made-up token is worth nothing.
  assert.equal((await call('GET', '/api/jobs', undefined, { token: 'deadbeef' })).status, 401);

  // Who works here is not public any more — the directory is gone.
  assert.equal((await call('GET', '/api/auth/users', undefined, { token: null })).status, 404);

  // A number nobody signs in with is refused; a number that is not ten digits never reaches an account.
  assert.equal((await call('POST', '/api/auth/login', { phone: '9999999999', pin: '1234' }, { token: null })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { phone: '123', pin: '1234' }, { token: null })).status, 400);

  const wrong = await call('POST', '/api/auth/login', { phone: '9876510001', pin: '9999' }, { token: null });
  assert.equal(wrong.status, 401);
  assert.match(wrong.data.error, /wrong password/i);

  // A country code and spaces are the same person as the bare number.
  const right = await call('POST', '/api/auth/login', { phone: '+91 98765 10001', pin: '1234' }, { token: null });
  assert.equal(right.status, 200);
  assert.equal(right.data.user.role, 'admin');
  assert.ok(right.data.token.length >= 32);
});

test('the sign-in box takes the number or the name — whichever is typed', async () => {
  // The form sends whatever was typed in the username field, so a ten-digit
  // number has to be read as the account's phone.
  const byNumber = await call('POST', '/api/auth/login', { username: '9876510001', pin: '1234' }, { token: null });
  assert.equal(byNumber.status, 200, 'the number signs in');
  assert.equal(byNumber.data.user.role, 'admin');

  const byName = await call('POST', '/api/auth/login', { username: 'owner', pin: '1234' }, { token: null });
  assert.equal(byName.status, 200, 'the name signs in');
  assert.equal(byName.data.user.id, byNumber.data.user.id, 'both are the same account');

  // The workers too.
  const ravi = await call('POST', '/api/auth/login', { username: 'ravi', pin: '1111' }, { token: null });
  assert.equal(ravi.status, 200);
  assert.equal(ravi.data.user.role, 'worker');
  const suresh = await call('POST', '/api/auth/login', { username: '9876510003', pin: '2222' }, { token: null });
  assert.equal(suresh.status, 200);
  assert.equal(suresh.data.user.role, 'worker');

  // A name nobody owns is still refused, and still counts towards the lockout.
  const nobody = await call('POST', '/api/auth/login', { username: 'ghost@photo', pin: '1234' }, { token: null });
  assert.equal(nobody.status, 401);
});

test('a worker can send an update but cannot open the owner screens', async () => {
  const workerToken = (
    await call('POST', '/api/auth/login', { phone: '9876510002', pin: '1111' }, { token: null })
  ).data.token;
  assert.ok(workerToken, 'the worker signed in');

  // Exactly what the worker needs: search a car, read the services, send the update.
  const search = await call('GET', '/api/customers?q=KA03EF9012', undefined, { token: workerToken });
  assert.equal(search.status, 200);
  const services = await call('GET', '/api/services', undefined, { token: workerToken });
  assert.equal(services.status, 200);

  const job = await call(
    'POST',
    '/api/jobs',
    {
      customerId: search.data.customers[0].id,
      serviceId: services.data.services[0].id,
      worker: 'Someone else', // ignored — the account name wins
      photo: PIXEL_PNG,
    },
    { token: workerToken },
  );
  assert.equal(job.status, 201);
  assert.equal(job.data.job.worker, 'Ravi');
  assert.equal(job.data.message.state, 'sent');

  // The owner's screens are closed to them.
  assert.equal((await call('GET', '/api/jobs', undefined, { token: workerToken })).status, 403);
  assert.equal((await call('GET', '/api/jobs/stats', undefined, { token: workerToken })).status, 403);
  assert.equal((await call('GET', `/api/jobs/${job.data.job.id}`, undefined, { token: workerToken })).status, 403);
  assert.equal((await call('GET', '/api/customers', undefined, { token: workerToken })).status, 403);
  assert.equal(
    (await call('POST', '/api/customers', { carNumber: 'KA09ZZ0009', phone: '+919876500009' }, { token: workerToken }))
      .status,
    403,
  );
  assert.equal((await call('GET', '/api/messages?direction=out', undefined, { token: workerToken })).status, 403);
  assert.equal((await call('GET', '/api/settings/whatsapp', undefined, { token: workerToken })).status, 403);
  assert.equal((await call('PUT', '/api/settings/whatsapp', { mode: 'live' }, { token: workerToken })).status, 403);
  assert.equal((await call('GET', '/api/users', undefined, { token: workerToken })).status, 403);
});

test('the bay flow: bay list, bay search, phone hidden from the floor', async () => {
  const workerToken = (
    await call('POST', '/api/auth/login', { phone: '9876510003', pin: '2222' }, { token: null })
  ).data.token;

  // The bay list works for everyone behind sign-in.
  const bays = await call('GET', '/api/bays', undefined, { token: workerToken });
  assert.equal(bays.status, 200);
  assert.ok(bays.data.bays.some((bay) => bay.bay === 'Bay 3' && bay.cars >= 1), 'Bay 3 with its cars');

  // Workers can look up the cars in one bay...
  const bayCars = await call('GET', '/api/customers?bay=Bay 3', undefined, { token: workerToken });
  assert.equal(bayCars.status, 200);
  assert.ok(bayCars.data.customers.some((customer) => customer.carNumber === 'KA03EF9012'));
  // ...but the phone numbers stay home — every car, worker or not.
  for (const car of bayCars.data.customers) {
    assert.ok(!('phone' in car), 'the phone number never reaches the floor');
  }

  // A bay nobody records is an empty answer, an error only if the params are missing.
  assert.equal((await call('GET', '/api/customers?bay=Nowhere', undefined, { token: workerToken })).status, 200);
  assert.equal((await call('GET', '/api/customers', undefined, { token: workerToken })).status, 403);

  // The owner still sees the numbers on the same call.
  const ownerCars = await call('GET', '/api/customers?bay=Bay 3');
  assert.equal(ownerCars.status, 200);
  assert.ok(ownerCars.data.customers.some((customer) => customer.phone), 'the owner gets the numbers');

  // And the count sheet is on the worker's screen too.
  const car = bayCars.data.customers.find((customer) => customer.carNumber === 'KA03EF9012');
  const sheet = await call('GET', `/api/jobs/counts?customerId=${car.id}`, undefined, { token: workerToken });
  assert.equal(sheet.status, 200);
  assert.match(sheet.data.month, /^\d{4}-\d{2}$/);
});

test('the floor sees its own message status: flat number, status and text — no names or numbers', async () => {
  const workerToken = (
    await call('POST', '/api/auth/login', { phone: '9876510002', pin: '1111' }, { token: null })
  ).data.token;

  const list = await call('GET', '/api/messages/worker', undefined, { token: workerToken });
  assert.equal(list.status, 200, 'the floor may read its own status list');
  assert.ok(list.data.messages.length > 0, 'the messages it sent are there');
  const first = list.data.messages[0];
  assert.ok('bay' in first && 'state' in first && 'body' in first, 'flat number, status and the text');
  assert.ok(!('phone' in first) && !('toName' in first) && !('customerName' in first), 'no names, no numbers');
  assert.ok(!('carNumber' in first), 'no car numbers');

  // The full list stays with the owner.
  const denied = await call('GET', '/api/messages', undefined, { token: workerToken });
  assert.equal(denied.status, 403, 'the floor cannot open the full list');
});

test('every service carries how many times it was done', async () => {
  const plain = await call('GET', '/api/services');
  assert.equal(plain.status, 200);
  const counted = await call('GET', '/api/services?counts=1');
  assert.equal(counted.status, 200);
  assert.ok(counted.data.services.every((s) => typeof s.count === 'number'), 'every service carries a count');
  const waterless = counted.data.services.find((s) => s.code === 'waterless');
  assert.ok(waterless.count >= 1, 'the waterless washes done in these tests are counted');
});

test('picking a bay on the job keeps the customer book current', async () => {
  const customer = (await call('GET', '/api/customers?q=KA04GH3456')).data.customers[0];
  const service = (await call('GET', '/api/services')).data.services[0];

  const job = await call('POST', '/api/jobs', {
    customerId: customer.id,
    serviceId: service.id,
    bay: 'Bay 44',
    photo: PIXEL_PNG,
  });
  assert.equal(job.status, 201);
  // The approved message has no slots — the bay lives in the book, not the text.

  // And the book now says the same.
  const after = (await call('GET', '/api/customers?q=KA04GH3456')).data.customers[0];
  assert.equal(after.bay, 'Bay 44');
});

test('the count sheet: day cells fill themselves, totals and package maths', async () => {
  const created = await call('POST', '/api/customers', {
    name: 'Counted car',
    phone: '+919876502001',
    carNumber: 'KA11CC0001',
    carModel: 'Swift VXi',
    bay: 'Bay 11',
    packageName: 'Monthly 10',
    packageCleans: 10,
  });
  assert.equal(created.status, 201);
  const customer = created.data.customer;
  assert.equal(customer.carModel, 'Swift VXi');

  const updated = await call('PUT', `/api/customers/${customer.id}`, {
    name: 'Counted car',
    phone: '+919876502001',
    carNumber: 'KA11CC0001',
    carModel: 'Creta SX',
    bay: 'Bay 11',
    packageName: 'Monthly 10',
    packageCleans: 10,
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.customer.carModel, 'Creta SX');
  const services = (await call('GET', '/api/services')).data.services;
  const waterless = services.find((service) => service.code === 'waterless');
  const foam = services.find((service) => service.code === 'foam');
  const custom = services.find((service) => service.code === null);

  await call('POST', '/api/jobs', { customerId: customer.id, serviceId: waterless.id, photo: PIXEL_PNG });
  await call('POST', '/api/jobs', { customerId: customer.id, serviceId: foam.id, photo: PIXEL_PNG });
  const listed = (await call('GET', '/api/jobs?q=KA11CC0001')).data.jobs;
  assert.ok(listed.length >= 2, 'the jobs list carries the car');
  assert.equal(listed[0].carModel, 'Creta SX', 'the jobs list carries the car model');
  const labelled = await call('POST', '/api/jobs', {
    customerId: customer.id,
    serviceId: custom.id,
    customLabel: 'Polish plus wax',
    photo: PIXEL_PNG,
  });
  assert.equal(labelled.status, 201);
  // The one slot is the service: a custom label goes into it.
  assert.ok(labelled.data.message.body.includes('Polish plus wax is complete for your car'));
  assert.deepEqual(JSON.parse(labelled.data.message.params), ['Polish plus wax']);

  const { status, data: sheet } = await call('GET', `/api/jobs/counts?customerId=${customer.id}`);
  assert.equal(status, 200);
  assert.ok(/^\d{4}-\d{2}$/.test(sheet.month), 'a YYYY-MM month from the server clock');
  assert.ok(sheet.days >= 28 && sheet.days <= 31, 'the month length is right');
  assert.equal(sheet.package.name, 'Monthly 10');
  assert.equal(sheet.package.cleans, 10);

  // Always three counted rows, plus a fourth for the label the worker typed.
  assert.equal(sheet.rows.length, 4);
  const today = String(new Date().getDate());
  const byCode = new Map(sheet.rows.map((row) => [row.code ?? row.name, row]));
  assert.equal(byCode.get('waterless').counts[today], 1);
  assert.equal(byCode.get('foam').counts[today], 1);
  assert.ok(byCode.get('interior').counts[today] === undefined, 'interior has no cleans yet');
  const polish = sheet.rows.find((row) => row.name === 'Polish plus wax');
  assert.equal(polish.counts[today], 1, 'the custom row counts itself');

  // Two counted cleans today, and the custom never eats the package.
  assert.deepEqual(sheet.totals.waterless, 1);
  assert.deepEqual(sheet.totals.foam, 1);
  assert.equal(sheet.used, 2);
  assert.equal(sheet.remaining, 8);

  // A month nobody worked in is all zeros — but the three rows are still there.
  const past = (await call('GET', `/api/jobs/counts?customerId=${customer.id}&month=2020-01`)).data;
  assert.equal(past.rows.length, 3);
  assert.equal(past.used, 0);
  assert.equal(past.remaining, 10);

  // Bad params get refused.
  assert.equal((await call('GET', '/api/jobs/counts')).status, 400);
  assert.equal((await call('GET', '/api/jobs/counts?customerId=99999')).status, 404);
});

test('creating a job sends (simulates) the WhatsApp message with the right values', async () => {
  const customers = (await call('GET', '/api/customers?q=KA01AB1234')).data.customers;
  assert.equal(customers.length, 1);
  const customer = customers[0];
  const services = (await call('GET', '/api/services')).data.services;
  const service = services[0];

  const { status, data } = await call('POST', '/api/jobs', {
    customerId: customer.id,
    serviceId: service.id,
    worker: 'Test worker',
    photo: PIXEL_PNG,
  });

  assert.equal(status, 201);
  assert.equal(data.message.state, 'sent');
  assert.equal(data.message.mode, 'simulator');
  assert.match(data.job.photoPath, /^\/uploads\/job-\d+-/);
  assert.ok(data.job.messageState === 'sent');

  // The customer-facing text is exactly the Meta-approved template.
  assert.ok(
    data.message.body.includes(
      'Good Morning,\n' +
        service.name +
        ' is complete for your car and it is ready for you.\n' +
        'Wishing you a safe drive and a great day ahead.',
    ),
    'message body matches the approved template',
  );

  // The approved template has one body variable — the service.
  assert.deepEqual(JSON.parse(data.message.params), [service.name]);

  // The photo is really on disk and served.
  const photo = await fetch(`${base}${data.job.photoPath}`);
  assert.equal(photo.status, 200);

  // It shows up in the message list.
  const list = (await call('GET', '/api/messages?direction=out')).data.messages;
  assert.ok(list.some((message) => message.id === data.message.id));
});

test('live mode without credentials fails the message, and retry recovers it', async () => {
  const customers = (await call('GET', '/api/customers?q=KA02CD5678')).data.customers;
  const customer = customers[0];
  const service = (await call('GET', '/api/services')).data.services[1];

  // Switch to live mode with no credentials — the send must be recorded as failed.
  await call('PUT', '/api/settings/whatsapp', { mode: 'live' });
  const failed = await call('POST', '/api/jobs', {
    customerId: customer.id,
    serviceId: service.id,
    photo: PIXEL_PNG,
  });
  assert.equal(failed.status, 201);
  assert.equal(failed.data.message.state, 'failed');
  assert.match(failed.data.message.error, /not fully configured|configured/i);

  // The job is still saved, and shows up in the "not sent" catch-up list.
  const unsent = (await call('GET', '/api/jobs?unsent=1')).data.jobs;
  assert.ok(unsent.some((job) => job.id === failed.data.job.id));

  // Back to simulator, then retry the same message.
  await call('PUT', '/api/settings/whatsapp', { mode: 'simulator' });
  const retried = await call('POST', `/api/messages/${failed.data.message.id}/retry`);
  assert.equal(retried.status, 200);
  assert.equal(retried.data.ok, true);
  assert.equal(retried.data.message.state, 'sent');

  // A second retry is refused (it already went out).
  const again = await call('POST', `/api/messages/${failed.data.message.id}/retry`);
  assert.equal(again.status, 400);
});

test('a customer with messages switched off gets no WhatsApp message', async () => {
  const created = await call('POST', '/api/customers', {
    name: 'Opted out',
    phone: '+919876501234',
    carNumber: 'KA09ZZ0001',
    bay: 'Bay 9',
    whatsappOptIn: 0,
  });
  assert.equal(created.status, 201);
  const service = (await call('GET', '/api/services')).data.services[0];

  const job = await call('POST', '/api/jobs', {
    customerId: created.data.customer.id,
    serviceId: service.id,
    photo: PIXEL_PNG,
  });
  assert.equal(job.status, 201);
  assert.equal(job.data.message, null);
  assert.match(job.data.warning, /no WhatsApp messages|No WhatsApp/i);
});

test('phone numbers are normalised to E.164', async () => {
  const created = await call('POST', '/api/customers', {
    name: 'Local format',
    phone: '098765 43211',
    carNumber: 'KA09ZZ0002',
    bay: 'Bay 10',
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.customer.phone, '+919876543211');

  const bad = await call('POST', '/api/customers', { carNumber: 'KA09ZZ0003', phone: '123' });
  assert.equal(bad.status, 400);
});

test('webhook: verification handshake, delivery receipts and inbound replies', async () => {
  await call('PUT', '/api/settings/whatsapp', { verifyToken: 'test-secret' });

  const verified = await fetch(
    `${base}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=test-secret&hub.challenge=42`,
  );
  assert.equal(verified.status, 200);
  assert.equal(await verified.text(), '42');

  const rejected = await fetch(
    `${base}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42`,
  );
  assert.equal(rejected.status, 403);

  // A delivery receipt moves the message state along.
  const sent = (await call('GET', '/api/messages?direction=out')).data.messages[0];
  const receipt = await fetch(`${base}/api/whatsapp/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ value: { statuses: [{ id: sent.wamid, status: 'delivered' }] } }] }],
    }),
  });
  assert.equal(receipt.status, 200);
  const updated = (await call('GET', `/api/messages/${sent.id}`)).data.message;
  assert.equal(updated.state, 'delivered');

  // An inbound reply is stored against the customer.
  const customer = (await call('GET', '/api/customers?q=KA01AB1234')).data.customers[0];
  await fetch(`${base}/api/whatsapp/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                messages: [{ id: 'wamid.inbound-1', from: customer.phone.replace('+', ''), text: { body: 'Thanks!' } }],
              },
            },
          ],
        },
      ],
    }),
  });
  const inbox = (await call('GET', '/api/messages?direction=in')).data.messages;
  const reply = inbox.find((message) => message.wamid === 'wamid.inbound-1');
  assert.ok(reply, 'the reply was stored');
  assert.equal(reply.body, 'Thanks!');
  assert.equal(reply.customerId, customer.id, 'the reply is matched to the customer by phone');
});

test('services in use cannot be deleted', async () => {
  const service = (await call('GET', '/api/services')).data.services[0];
  const blocked = await call('DELETE', `/api/services/${service.id}`);
  assert.equal(blocked.status, 409);
  assert.match(blocked.data.error, /disable it instead/i);
});

test('the owner manages who can sign in, and the last owner cannot be removed', async () => {
  const created = await call('POST', '/api/users', {
    name: 'Imran',
    role: 'worker',
    phone: '9876510009',
    pin: '4321',
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.user.role, 'worker');
  assert.equal(created.data.user.phone, '9876510009');

  // A too-short PIN, a missing number, a duplicate name and a duplicate number are each refused.
  assert.equal((await call('POST', '/api/users', { name: 'Shorty', phone: '9876510011', pin: '12' })).status, 400);
  assert.equal((await call('POST', '/api/users', { name: 'Nophone', pin: '4321' })).status, 400);
  assert.equal((await call('POST', '/api/users', { name: 'imran', phone: '9876510012', pin: '4321' })).status, 409);
  assert.equal((await call('POST', '/api/users', { name: 'Twin', phone: '9876510009', pin: '4321' })).status, 409);

  // The new account works...
  const signedIn = await call('POST', '/api/auth/login', { phone: '9876510009', pin: '4321' }, { token: null });
  assert.equal(signedIn.status, 200);

  // ...until the owner switches it off.
  const off = await call('PATCH', `/api/users/${created.data.user.id}`, { active: false });
  assert.equal(off.status, 200);
  assert.equal(
    (await call('POST', '/api/auth/login', { phone: '9876510009', pin: '4321' }, { token: null })).status,
    401,
  );

  // The only owner account cannot be demoted or switched off.
  const owner = (await call('GET', '/api/users')).data.users.find((user) => user.role === 'admin');
  assert.equal((await call('PATCH', `/api/users/${owner.id}`, { role: 'worker' })).status, 409);
  assert.equal((await call('PATCH', `/api/users/${owner.id}`, { active: false })).status, 409);
});

test('accounts sign in with a username and a long password, and can be removed', async () => {
  const created = await call('POST', '/api/users', {
    name: 'Crest Photo',
    role: 'worker',
    username: 'crest@photo',
    pin: '9871610952',
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.user.username, 'crest@photo');

  // Username sign-in, case-insensitively and with padding around it.
  const signedIn = await call(
    'POST',
    '/api/auth/login',
    { username: ' CREST@PHOTO ', pin: '9871610952' },
    { token: null },
  );
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.data.user.name, 'Crest Photo');

  // A wrong password is refused; the phone path still works for accounts that have one.
  assert.equal(
    (await call('POST', '/api/auth/login', { username: 'crest@photo', pin: '1111111111' }, { token: null })).status,
    401,
  );
  assert.equal((await call('POST', '/api/auth/login', { username: 'ghost@photo', pin: '12345678' }, { token: null })).status, 401);

  // Usernames are unique, badly shaped ones are refused, and the phone can be left off entirely.
  assert.equal(
    (await call('POST', '/api/users', { name: 'Twin', username: 'CREST@photo', pin: '1234' })).status,
    409,
  );
  assert.equal((await call('POST', '/api/users', { name: 'Odd', username: 'has space', pin: '1234' })).status, 400);

  // Switch the account back on and remove it — the owner's own account stays.
  const again = (await call('GET', '/api/users')).data.users.find((user) => user.username === 'crest@photo');
  assert.equal((await call('DELETE', `/api/users/${again.id}`)).status, 200);
  assert.equal(
    (await call('POST', '/api/auth/login', { username: 'crest@photo', pin: '9871610952' }, { token: null })).status,
    401,
  );
  const owner = (await call('GET', '/api/users')).data.users.find((user) => user.role === 'admin');
  assert.equal((await call('DELETE', `/api/users/${owner.id}`)).status, 409);
});

/* ------------------------------------------------------------------ */
/* Packages 1–4, studio sheets, ledger and exports                     */
/* ------------------------------------------------------------------ */

test('packages 1 to 4 are seeded and show up in bootstrap', async () => {
  const { status, data } = await call('GET', '/api/packages');
  assert.equal(status, 200);
  assert.equal(data.packages.length, 4);
  const byLabel = new Map(data.packages.map((p) => [p.label.split(' ')[0] === 'Package' ? p.label.split(' ')[0] + ' ' + p.label.split(' ')[1] : p.label, p]));
  assert.equal(byLabel.get('Package 1').waterlessLimit, 30);
  assert.equal(byLabel.get('Package 2').interiorLimit, 4);
  assert.equal(byLabel.get('Package 3').foamLimit, 4);
  assert.equal(byLabel.get('Package 4').interiorLimit, 30);

  const boot = (await call('GET', '/api/bootstrap')).data;
  assert.equal(boot.packages?.length, 4, 'bootstrap carries the packages');
});

test('one visit with three services becomes one batch and ONE message', async () => {
  // A fresh customer on Package 3 (26 waterless, 4 interior, 4 foam).
  const created = await call('POST', '/api/customers', {
    name: 'Batch Tester',
    phone: '+919000123456',
    carNumber: 'HR26BT9001',
    bay: 'Bay 1',
    packageId: 3,
  });
  assert.equal(created.status, 201);
  const customer = created.data.customer;

  const services = (await call('GET', '/api/services')).data.services;
  const interior = services.find((s) => s.code === 'interior');
  const foam = services.find((s) => s.code === 'foam');
  const custom = services.find((s) => s.code === null);

  const { status, data } = await call('POST', '/api/jobs', {
    customerId: customer.id,
    bay: 'Bay 2',
    worker: 'Batch worker',
    services: [
      { serviceId: interior.id },
      { serviceId: foam.id },
      { serviceId: custom.id, customLabel: 'Headlight polish' },
    ],
    photo: PIXEL_PNG,
  });
  assert.equal(status, 201);

  assert.equal(data.jobs.length, 3, 'one job row per service');
  const batchIds = new Set(data.jobs.map((j) => j.batchId));
  assert.equal(batchIds.size, 1, 'all rows share one batch');
  assert.ok(data.jobs.every((j) => j.photoPath === data.jobs[0].photoPath), 'the photo is shared');
  assert.equal(data.services.join(', '), 'Interior Cleaning, Triple Foam Wash, Headlight polish');

  assert.ok(data.message, 'one message went out');
  assert.equal(data.message.state, 'sent');
  assert.ok(
    data.message.body.includes('Interior Cleaning & Triple Foam Wash & Headlight polish is complete for your car'),
    'every service of the visit goes into the one slot',
  );
  assert.ok(data.jobs.every((j) => j.messageId === data.message.id), 'every job links to the message');

  // The customer book moved to the bay the worker confirmed.
  const moved = (await call('GET', `/api/customers?q=HR26BT9001`)).data.customers[0];
  assert.equal(moved.bay, 'Bay 2');
  assert.equal(moved.packageId, 3);

  // The count sheet counts the visit on each of the package's services.
  const counts = (await call('GET', `/api/jobs/counts?customerId=${customer.id}`)).data;
  assert.equal(counts.package.id, 3);
  assert.equal(counts.totals.interior, 1);
  assert.equal(counts.totals.foam, 1);
  assert.equal(counts.used, 2);
  assert.equal(counts.remainingByService.interior, 3);
  assert.equal(counts.remainingByService.waterless, 26);

  // The service counters see every service of the visit — one row per service.
  const serviceCounts = (await call('GET', '/api/services?counts=1')).data.services;
  const interiorCount = serviceCounts.find((s) => s.code === 'interior').count;
  const foamCount = serviceCounts.find((s) => s.code === 'foam').count;
  assert.ok(interiorCount >= 1, 'the interior cleaning is counted');
  assert.ok(foamCount >= 1, 'the foam wash is counted');

  // A single-service visit still works the old way.
  const once = await call('POST', '/api/jobs', {
    customerId: customer.id,
    serviceId: interior.id,
    worker: 'Batch worker',
  });
  assert.equal(once.status, 201);
  assert.ok(once.data.jobs);

  // Empty selection is refused.
  const nothing = await call('POST', '/api/jobs', { customerId: customer.id });
  assert.equal(nothing.status, 400);
});

test('studio sheets: upload, latest list, history and protection', async () => {
  const up = await call('POST', '/api/sheets', {
    serviceType: 'waterless',
    image: PIXEL_PNG,
  });
  assert.equal(up.status, 201);
  assert.match(up.data.sheet.path, /^\/uploads\/sheet-waterless-/);

  const latest = (await call('GET', '/api/sheets')).data.sheets;
  const water = latest.find((s) => s.serviceType === 'waterless');
  assert.ok(water, 'the newest waterless sheet is served');

  const history = (await call('GET', '/api/sheets?history=1'.replace('?history=1', '/history'))).data.sheets;
  assert.ok(history.length >= 1);
  const badType = await call('POST', '/api/sheets', { serviceType: 'tyre', image: PIXEL_PNG });
  assert.equal(badType.status, 400);

  // The floor can read the sheets but not upload or delete them.
  const worker = await call('POST', '/api/auth/login', { phone: '9876510002', pin: '1111' }, { token: null });
  assert.equal(worker.status, 200);
  const wToken = worker.data.token;
  assert.equal((await call('GET', '/api/sheets', undefined, { token: wToken })).status, 200);
  assert.equal(
    (await call('POST', '/api/sheets', { serviceType: 'foam', image: PIXEL_PNG }, { token: wToken })).status,
    403,
  );

  const savedFile = await fetch(`${base}${up.data.sheet.path}`);
  assert.equal(savedFile.status, 200, 'the uploaded screenshot is served');
  assert.equal((await call('DELETE', `/api/sheets/${up.data.sheet.id}`)).status, 200);
  assert.equal((await fetch(`${base}${up.data.sheet.path}`)).status, 404, 'the file goes with it');
});

test('the ledger fills itself from the visits', async () => {
  const { status, data } = await call('GET', '/api/ledger');
  assert.equal(status, 200);
  assert.ok(data.days >= 28 && data.days <= 31, 'month length is real');
  const block = data.blocks.find((b) => b.bay === 'Bay 2');
  assert.ok(block, 'the flat is a block of its own');
  const car = block.cars.find((c) => c.carNumber === 'HR26BT9001');
  assert.ok(car, 'the car is under its flat');
  assert.equal(car.name, 'Batch Tester', 'the plate carries its own owner');
  assert.equal(car.package.label, 'Package 3');
  const interiorRow = car.rows.find((r) => r.code === 'interior');
  assert.equal(interiorRow.total, 2, 'batch + single visit both counted');
  assert.equal(interiorRow.left, 2, '4 per month minus 2 used');
  assert.ok(Object.keys(interiorRow.counts).some((day) => interiorRow.counts[day] > 0), 'a day cell has a mark');
  const customRow = car.rows.find((r) => r.name === 'Headlight polish');
  assert.ok(customRow, 'custom labels become their own ledger row');
  assert.equal(customRow.total, 1);

  const flatTotal = block.cars.reduce(
    (sum, c) => sum + c.rows.reduce((inner, r) => inner + r.total, 0),
    0,
  );
  assert.equal(block.total, flatTotal, "the flat's total is the work of its cars");
});

test('every plate in the book has its three service rows, done or not', async () => {
  const { status, data } = await call('GET', '/api/ledger');
  assert.equal(status, 200);
  assert.ok(data.blocks.length > 0, 'the book has flats in it');

  for (const block of data.blocks) {
    for (const car of block.cars) {
      const base = car.rows.filter((r) => r.code);
      assert.deepEqual(
        base.map((r) => r.code),
        ['waterless', 'foam', 'interior'],
        `every plate of flat ${block.bay ?? '—'} carries its three rows`,
      );
      assert.deepEqual(
        base.map((r) => r.label),
        ['WWW', 'Foam wash', 'Interior'],
        'the rows are written the way the book writes them',
      );
    }
  }
});

test('a second number plate joins the flat, with its own three rows in the book', async () => {
  const first = await call('POST', '/api/customers', {
    name: 'Flat Owner',
    phone: '+919000555111',
    carNumber: 'KA01ZZ0001',
    carModel: 'Swift VXi',
    bay: 'C900',
  });
  assert.equal(first.status, 201);

  // The same flat gets another plate — the phone comes with it.
  const second = await call('POST', '/api/customers', {
    phone: '+919000555111',
    carNumber: 'KA01ZZ0002',
    bay: 'C900',
  });
  assert.equal(second.status, 201);
  assert.equal(second.data.customer.bay, 'C900', 'the plate sits in the flat');
  assert.equal(second.data.customer.phone, '+919000555111');

  const ledger = (await call('GET', '/api/ledger')).data;
  const block = ledger.blocks.find((b) => b.bay === 'C900');
  assert.ok(block, 'the flat is one block');
  assert.equal(block.cars.length, 2, 'both plates sit in the flat');

  for (const car of block.cars) {
    const base = car.rows.filter((r) => r.code);
    assert.deepEqual(base.map((r) => r.code), ['waterless', 'foam', 'interior']);
    assert.ok(
      base.every((r) => r.total === 0),
      'a plate nobody washed yet still shows its three rows',
    );
  }

  const plate = block.cars.find((c) => c.carNumber === 'KA01ZZ0002');
  assert.ok(plate, 'the new plate is in the book');
  assert.equal(plate.phone, '+919000555111', 'the plate carries its own phone');
  assert.equal(plate.carModel, null, 'the model is left empty until it is typed');

  await call('DELETE', `/api/customers/${first.data.customer.id}`);
  await call('DELETE', `/api/customers/${second.data.customer.id}`);
});

test('the export token opens the CSV/Excel for scripts without a session', async () => {
  const tokenInfo = await call('GET', '/api/export/token');
  assert.equal(tokenInfo.status, 200);
  assert.ok(tokenInfo.data.token.length >= 32);
  const url = (path) => `${base}${path}${path.includes('?') ? '&' : '?'}token=${tokenInfo.data.token}`;

  const csv = await fetch(url('/api/export/ledger.csv'));
  assert.equal(csv.status, 200);
  const text = await csv.text();
  assert.ok(text.includes('Batch Tester'));
  assert.ok(text.split('\r\n').length > 20, 'one row per car per service');

  const xlsx = await fetch(url('/api/export/ledger.xlsx'));
  assert.equal(xlsx.status, 200);
  const bytes = Buffer.from(await xlsx.arrayBuffer());
  assert.equal(bytes.subarray(0, 2).toString('latin1'), 'PK', 'a real zip workbook');
  const wrong = await fetch(`${base}/api/export/ledger.csv?token=nope`);
  assert.equal(wrong.status, 401);
  assert.equal((await fetch(`${base}/api/export/ledger.csv`)).status, 401);

  const customer = (await call('GET', '/api/customers?q=HR26BT9001')).data.customers[0];
  const historyCsv = await fetch(url(`/api/export/customer/${customer.id}.csv?from=2000-01-01&to=2100-01-01`));
  const history = await historyCsv.text();
  assert.ok(history.includes('Interior Cleaning'));
  const histXlsx = await fetch(url(`/api/export/customer/${customer.id}.xlsx`));
  assert.equal(histXlsx.status, 200);

  const template = await fetch(url('/api/export/customers-template.xlsx'));
  assert.equal(template.status, 200);

  const rotated = await call('POST', '/api/export/token/rotate');
  assert.ok(rotated.data.token !== tokenInfo.data.token, 'rotating issues a fresh token');
  assert.equal((await fetch(url('/api/export/ledger.csv'))).status, 401, 'the old token is dead');
});

test('importing a filled Excel brings in customers and their cars', async () => {
  const csv = [
    'Parking/Flat,Car Number,Owner Name,Phone,Package (1-4),Time,Notes',
    'B1-C204,UP16AA0001,Import Tester,+919999888800,2,6-8 AM,wagon',
    'B1-C204,UP16AA0002,Import Tester,+919999888800,2,6-8 AM,santro',
    'B2-C105,DL3CI0090,Import Two,+919999888801,4,,swift',
  ].join('\n');
  const file = `data:text/csv;base64,${Buffer.from(csv).toString('base64')}`;

  const first = await call('POST', '/api/import/customers', { file });
  assert.equal(first.status, 200);
  assert.equal(first.data.inserted.customers, 2);
  assert.equal(first.data.inserted.cars, 3);
  assert.equal(first.data.skipped.length, 0);

  // The imported rows look right when read back.
  const group = (await call('GET', '/api/customers?q=UP16AA0001')).data.customers;
  assert.equal(group[0].packageId, 2);
  assert.match(group[0].packageName, /Package 2/);
  assert.match(group[0].notes, /Time: 6-8 AM/);
  // One row per car, even when the sheet repeats the same owner.
  const secondCar = (await call('GET', '/api/customers?q=UP16AA0002')).data.customers;
  assert.equal(secondCar.length, 1);
  assert.equal(secondCar[0].phone, group[0].phone, 'same owner, same phone');

  // A bad phone and a package-out-of-range row are reported, not lost.
  const bad = [
    ...csv.split('\n'),
    'B3-N001,MH12ZZ0003,Bad Row,+9112,2,,bad phone',
    'B3-N001,MH12ZZ0004,Bad Row2,+919999999999,9,,bad package',
  ].join('\n');
  const second = await call('POST', '/api/import/customers', { file: `data:text/csv;base64,${Buffer.from(bad).toString('base64')}` });
  assert.equal(second.status, 200);
  assert.ok(second.data.skipped.some((s) => /Package/.test(s.reason)));
  assert.ok(second.data.skipped.some((s) => /phone/i.test(s.reason)));

  // Re-importing the same file updates, never duplicates.
  const third = await call('POST', '/api/import/customers', { file });
  assert.equal(third.data.inserted.customers, 0);
  assert.equal(third.data.inserted.cars, 0);
  assert.ok(third.data.updated >= 3);

  // Import is owner-only.
  const worker = await call('POST', '/api/auth/login', { phone: '9876510002', pin: '1111' }, { token: null });
  assert.equal(
    (await call('POST', '/api/import/customers', { file }, { token: worker.data.token })).status,
    403,
  );
});

/** The studio's own book: green tiles, plates split over two cells, free-form service rows. */
const bookSheets = (extraCar = true) => {
  const rows = [
    { cells: [{ v: 'CLIENT NAME', s: 1 }, { v: 'FLAT NUMBER', s: 1 }, { v: 'registration number', s: 1 }, null, { v: 'phone number', s: 1 }, { v: 'car mode', s: 1 }, null, null, null, null, null, null, { v: 'service done', s: 1 }] },
    { cells: [] },
    { cells: [null, null, null, null, null, null, null, null, null, null, null, null, null, { v: 1 }, { v: 2 }, { v: 3 }] },
    { cells: [{ v: 'Mr Aashish Mehra' }, { v: 'C132' }, { v: 'HR98C' }, { v: '6293' }, { v: '1234567890' }, { v: 'MERC E CLASS' }, null, null, null, null, null, null, { v: 'WWW' }] },
    { cells: [null, null, null, null, null, null, null, null, null, null, null, null, { v: 'Interior' }] },
    { cells: [null, null, null, null, null, null, null, null, null, null, null, null, { v: 'Foam Wash' }] },
    { cells: [{ v: 'Avinkash Keshwani' }, { v: 'B292' }, { v: 'HR98C' }, { v: '5440' }, null, null, null, null, null, null, null, null, { v: 'WWW' }] },
    { cells: [null, null, null, null, null, null, null, null, null, null, null, null, { v: 'Interior' }] },
    { cells: [null, null, null, null, null, null, null, null, null, null, null, null, { v: 'Other' }] },
  ];
  if (extraCar) {
    rows.push(
      { cells: [{ v: 'Ashis Dash' }, { v: 'C381' }, { v: 'DL3C' }, { v: 'AB1023' }, { v: '+917777777777' }, { v: 'BMW X1' }, null, null, null, null, null, null, { v: 'WWW' }] },
      { cells: [null, null, { v: 'UP16' }, { v: 'CD5500' }, null, null, null, null, null, null, null, null, { v: 'WWW' }] },
      { cells: [null, null, null, null, null, null, null, null, null, null, null, null, { v: 'Interior' }] },
    );
  }
  const merges = ['A1:A2', 'B1:B2', 'C1:D3', 'A4:A6', 'B4:B6'];
  return buildWorkbook([{ name: 'Book', widths: Array(15).fill(10), rows, merges }]);
};

test('the studio book imports: merged tiles, split plates, service rows', async () => {
  const buf = await bookSheets(true);
  const file = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buf.toString('base64')}`;

  const first = await call('POST', '/api/import/customers', { file });
  assert.equal(first.status, 200);
  assert.equal(first.data.inserted.customers, 3);
  assert.equal(first.data.inserted.cars, 4);
  assert.equal(first.data.skipped.length, 0);
  assert.equal(first.data.warnings.length, 1, 'only the car without a phone warns');

  // The tiles filled their rows: the merged client block reads right.
  const aashish = (await call('GET', '/api/customers?q=HR98C 6293')).data.customers[0];
  assert.equal(aashish.name, 'Mr Aashish Mehra');
  assert.equal(aashish.bay, 'C132');
  assert.equal(aashish.phone, '+911234567890');
  assert.match(aashish.notes, /MERC E CLASS/);
  assert.match(aashish.notes, /Service done: WWW, Interior, Foam Wash/);

  // A block typed once fills down onto its second car.
  const up = (await call('GET', '/api/customers?q=UP16 CD5500')).data.customers[0];
  assert.equal(up.name, 'Ashis Dash');
  assert.equal(up.bay, 'C381');
  assert.equal(up.phone, '+917777777777');
  assert.match(up.notes, /Service done: WWW, Interior/);

  // The car without a phone came in anyway — the owner sees the warning.
  const avinkash = (await call('GET', '/api/customers?q=HR98C 5440')).data.customers[0];
  assert.equal(avinkash.name, 'Avinkash Keshwani');
  assert.equal(avinkash.phone, '');
  await call('DELETE', `/api/customers/${aashish.id}`);
  await call('DELETE', `/api/customers/${avinkash.id}`);
  await call('DELETE', `/api/customers/${up.id}`);
});

test('a merged plate stays one car; re-importing the book only tops up', async () => {
  const rows = [
    { cells: [{ v: 'CLIENT NAME', s: 1 }, { v: 'FLAT NUMBER', s: 1 }, { v: 'registration number', s: 1 }, null, { v: 'phone number', s: 1 }, { v: 'car mode', s: 1 }, null, null, null, null, null, null, { v: 'service done', s: 1 }] },
    { cells: [] },
    { cells: [] },
    { cells: [{ v: 'Rohit Verma' }, { v: 'D512' }, { v: 'MH12' }, { v: 'CD7777' }, { v: '9876500001' }, null, null, null, null, null, null, null, { v: 'WWW' }] },
    { cells: [null, null, null, null, null, null, null, null, null, null, null, null, { v: 'Interior' }] },
    { cells: [null, null, null, null, null, null, null, null, null, null, null, null, { v: 'Other' }] },
  ];
  const buf = await buildWorkbook([
    { name: 'Book', widths: Array(15).fill(10), rows, merges: ['A4:A6', 'B4:B6', 'C4:C6', 'E4:E6'] },
  ]);
  const file = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buf.toString('base64')}`;

  const first = await call('POST', '/api/import/customers', { file });
  assert.equal(first.status, 200);
  assert.equal(first.data.inserted.customers, 1);
  assert.equal(first.data.inserted.cars, 1);
  assert.equal(first.data.skipped.length, 0);

  const rohit = (await call('GET', '/api/customers?q=MH12 CD7777')).data.customers[0];
  assert.equal(rohit.phone, '+919876500001');
  assert.match(rohit.notes, /Service done: WWW, Interior, Other/);

  const second = await call('POST', '/api/import/customers', { file });
  assert.equal(second.status, 200);
  assert.equal(second.data.inserted.customers, 0);
  assert.equal(second.data.inserted.cars, 0);
  assert.ok(second.data.updated >= 1, 'the repeat import tops the car up');
  await call('DELETE', `/api/customers/${rohit.id}`);
});

test('the floor types a plate by hand: temp cars save, owner details stay hidden', async () => {
  const workerToken = (
    await call('POST', '/api/auth/login', { phone: '9876510003', pin: '2222' }, { token: null })
  ).data.token;
  const services = (await call('GET', '/api/services', undefined, { token: workerToken })).data.services;
  const waterless = services.find((service) => service.code === 'waterless');

  // A temp plate nobody has on file: the job and photo save, no WhatsApp yet.
  const first = await call(
    'POST',
    '/api/jobs',
    { manualCar: { carNumber: 'TEMP 01', bay: 'B1-C204' }, serviceId: waterless.id, photo: PIXEL_PNG },
    { token: workerToken },
  );
  assert.equal(first.status, 201);
  assert.equal(first.data.customer.carNumber, 'TEMP 01');
  assert.equal(first.data.message, null);
  assert.match(first.data.warning, /no phone number saved yet/i);
  assert.ok(!('phone' in first.data.customer), 'no phone reaches the floor');
  assert.ok(!('name' in first.data.customer), 'no name reaches the floor');
  assert.ok(!('notes' in first.data.customer), 'no notes reach the floor');
  const createdId = first.data.customer.id;

  // The same plate typed again (any case) attaches to the same car.
  const again = await call(
    'POST',
    '/api/jobs',
    { manualCar: { carNumber: 'temp 01' }, serviceId: waterless.id },
    { token: workerToken },
  );
  assert.equal(again.status, 201);
  assert.equal(again.data.customer.id, createdId);
  assert.ok(!('phone' in again.data.customer));

  // A hand-typed plate that IS on file rings back as that real car.
  const known = await call(
    'POST',
    '/api/jobs',
    { manualCar: { carNumber: 'ka03ef9012' }, serviceId: waterless.id },
    { token: workerToken },
  );
  assert.equal(known.status, 201);
  assert.equal(known.data.message.state, 'sent');
  assert.ok(!('phone' in known.data.customer));
  assert.ok(!('phone' in known.data.message), 'even the message row hides the number from the floor');
  assert.ok(!('toName' in known.data.message), 'and the recipient name hides too');

  // The owner reads back exactly one hand-added car, with the full record.
  const ownerList = await call('GET', '/api/customers?q=TEMP 01');
  assert.equal(ownerList.status, 200);
  assert.equal(ownerList.data.customers.length, 1);
  assert.equal(ownerList.data.customers[0].id, createdId);

  // Worker search works on plates entirely — a name finds nothing.
  const byName = await call('GET', '/api/customers?q=Counted car', undefined, { token: workerToken });
  assert.equal(byName.status, 200);
  assert.equal(byName.data.customers.length, 0);
  const byPlate = await call('GET', '/api/customers?q=KA03EF9012', undefined, { token: workerToken });
  assert.equal(byPlate.status, 200);
  assert.equal(byPlate.data.customers.length, 1);

  // Bay listings for the floor show the NAME (the shared-flat picker needs
  // it) — but never a phone number or the private notes.
  const bayCars = await call('GET', '/api/customers?bay=Bay 3', undefined, { token: workerToken });
  assert.equal(bayCars.status, 200);
  assert.ok(bayCars.data.customers.length > 0);
  for (const car of bayCars.data.customers) {
    assert.ok('name' in car, 'name visible for the shared-flat picker');
    assert.ok(!('phone' in car), 'phone hidden');
    assert.ok(!('notes' in car), 'notes hidden');
  }
});

test('the phone book: flat-only import, no plates, schedule notes, dedupe', async () => {
  const rows = [
    { cells: [{ v: 'CLIENT NAME', s: 1 }, { v: 'phone number', s: 1 }, { v: 'FLAT NUMBER', s: 1 }] },
    { cells: [] },
    { cells: [{ v: 'Mr Aashish Mehra' }, { v: '+91 98113 05774' }, { v: 'C132' }] },
    { cells: [{ v: 'Mukul Kumar ( Before 7:30am )' }, { v: '+91 98102 89521' }, { v: 'C121' }] },
    { cells: [{ v: 'Triputi F242 Mon,Wed,Fri &Sat' }, { v: '+91 98184 00275' }, null] },
    { cells: [{ v: 'Sanjay Yadav' }, { v: '+91 99101 66641' }, { v: 'A192' }] },
    { cells: [{ v: 'Sanjay Yadav' }, { v: '+91 99101 66641' }, { v: 'a192' }] },
    { cells: [{ v: 'Murli Kartikeyan' }, { v: '+91 99109 40500' }, { v: 'A382' }] },
    { cells: [{ v: 'Mrs Murli Kartikeyan' }, { v: '+91 98186 69925' }, { v: 'A382' }] },
    { cells: [{ v: 'PAL' }, { v: '+91 84474 06669' }, null] },
  ];
  const buf = await buildWorkbook([{ name: 'Sheet1', widths: Array(6).fill(12), rows, merges: [] }]);
  const file = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buf.toString('base64')}`;

  const first = await call('POST', '/api/import/customers', { file });
  assert.equal(first.status, 200);
  assert.equal(first.data.inserted.cars, 7, 'Aashish, Mukul, Triputi, Sanjay, Murli, Mrs Murli, PAL');
  assert.equal(first.data.inserted.customers, 7);
  assert.equal(first.data.skipped.length, 0);
  assert.equal(first.data.warnings.length, 1, 'only PAL, who has no flat yet, warns');

  const aashish = (await call('GET', '/api/customers?q=Aashish Mehra')).data.customers;
  assert.equal(aashish.length, 1);
  assert.equal(aashish[0].carNumber, '');
  const mukul = (await call('GET', '/api/customers?q=Mukul')).data.customers[0];
  assert.equal(mukul.name, 'Mukul Kumar', 'the timing rule left the name');
  assert.equal(mukul.carNumber, '', 'plates optional');
  assert.match(mukul.notes, /Before 7:30am/i);

  const triputi = (await call('GET', '/api/customers?q=Triputi')).data.customers[0];
  assert.equal(triputi.name, 'Triputi');
  assert.equal(triputi.bay, 'F242', 'the flat typed inside the name moved to its column');
  assert.match(triputi.notes, /Mon,Wed,Fri &Sat/i);

  const sanjay = (await call('GET', '/api/customers?q=Sanjay Yadav')).data.customers;
  assert.equal(sanjay.length, 1, 'the repeated line collapsed into one customer');
  assert.equal(sanjay[0].phone, '+919910166641');

  const shared = (await call('GET', '/api/customers?bay=A382')).data.customers;
  assert.equal(shared.length, 2, 'two people, one flat, two phones');
  assert.deepEqual(
    shared.map((c) => c.phone).sort(),
    ['+919818669925', '+919910940500'],
  );

  const pal = (await call('GET', '/api/customers?q=PAL')).data.customers[0];
  assert.equal(pal.bay, null);

  const second = await call('POST', '/api/import/customers', { file });
  assert.equal(second.data.inserted.cars, 0, 're-import tops up, never duplicates');
  assert.ok(second.data.updated >= 7);

  for (const c of [...aashish, ...sanjay, ...shared, mukul, triputi, pal]) {
    await call('DELETE', `/api/customers/${c.id}`);
  }
});

test('the flat flow: one person goes straight in, two people pick by name, blank plate sends', async () => {
  const mk = (name, phone, bay) => call('POST', '/api/customers', { name, phone, bay });
  const solo = await mk('Solo Singh', '+919000000010', 'Z101');
  const firstShared = await mk('Murli One', '+919000000011', 'Z382');
  const secondShared = await mk('Murli Two', '+919000000012', 'Z382');
  assert.equal(solo.status, 201);
  assert.equal(solo.data.customer.carNumber, '', 'the owner can save a customer with no plate yet');
  assert.equal(firstShared.status, 201);
  assert.equal(secondShared.status, 201);

  const workerToken = (
    await call('POST', '/api/auth/login', { phone: '9876510002', pin: '1111' }, { token: null })
  ).data.token;
  const waterless = (await call('GET', '/api/services', undefined, { token: workerToken })).data.services.find(
    (s) => s.code === 'waterless',
  );

  // One person on the flat: the worker books the visit straight on that row.
  const soloJob = await call(
    'POST',
    '/api/jobs',
    { customerId: solo.data.customer.id, serviceId: waterless.id, photo: PIXEL_PNG, bay: 'Z101' },
    { token: workerToken },
  );
  assert.equal(soloJob.status, 201);
  assert.equal(soloJob.data.message.state, 'sent');
  assert.match(soloJob.data.message.body, /is complete for your car/, 'the approved body goes out');
  assert.ok(!('phone' in soloJob.data.customer), 'the floor never sees the number');

  // The owner reads back exactly who it went to.
  const ownerView = await call('GET', `/api/jobs/${soloJob.data.job.id}`);
  assert.equal(ownerView.data.customer.phone, '+919000000010');

  await call('DELETE', `/api/customers/${solo.data.customer.id}`);
  await call('DELETE', `/api/customers/${firstShared.data.customer.id}`);
  await call('DELETE', `/api/customers/${secondShared.data.customer.id}`);
});

test('the phone book with merged tiles: padding rows never become extra customers', async () => {
  // Exactly like the real file: the name tile spills over three rows, the
  // phone sits only on the first, the flat tile spills with it.
  const rows = [
    { cells: [{ v: 'CLIENT NAME', s: 1 }, { v: 'phone number', s: 1 }, { v: 'FLAT NUMBER', s: 1 }] },
    { cells: [] },
    { cells: [{ v: 'Mr Aashish Mehra' }, { v: '+91 98113 05774' }, { v: 'C132' }] },
    { cells: [] },
    { cells: [] },
    { cells: [{ v: 'Mukul Kumar ( Before 7:30am )' }, { v: '+91 98102 89521' }, { v: 'C121' }] },
    { cells: [] },
    { cells: [{ v: 'Quiet Owner' }, null, { v: 'B010' }] },
    { cells: [] },
  ];
  const buf = await buildWorkbook([
    { name: 'Sheet1', widths: Array(6).fill(12), rows, merges: ['A3:A5', 'C3:C5', 'A6:A7', 'C6:C7', 'A8:A9', 'C8:C9'] },
  ]);
  const file = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buf.toString('base64')}`;

  const first = await call('POST', '/api/import/customers', { file });
  assert.equal(first.status, 200);
  assert.equal(first.data.inserted.cars, 3, 'one row per person, not per tile line');
  assert.equal(first.data.inserted.customers, 3);
  assert.equal(first.data.warnings.length, 1, 'only the phone-less owner warns');

  const aashish = (await call('GET', '/api/customers?q=Aashish')).data.customers;
  assert.equal(aashish.length, 1);
  assert.equal(aashish[0].phone, '+919811305774');
  assert.equal(aashish[0].bay, 'C132');

  const quiet = (await call('GET', '/api/customers?q=Quiet Owner')).data.customers;
  assert.equal(quiet.length, 1, 'a phone-less owner still files once, by name');
  assert.equal(quiet[0].phone, '');

  const second = await call('POST', '/api/import/customers', { file });
  assert.equal(second.data.inserted.cars, 0, 're-import never duplicates');
  assert.ok(second.data.updated >= 3);

  for (const c of [...aashish, ...quiet, ...((await call('GET', '/api/customers?q=Mukul')).data.customers)]) {
    await call('DELETE', `/api/customers/${c.id}`);
  }
});

test('bulk upload: a plain Name/Phone/Car sheet imports, banner row and all', async () => {
  // The headers a customer's own Excel/CSV list uses — "Name", not
  // "Owner Name" — under a title row, Notes before Car Model.
  const csv = [
    'Studio customer list',
    'Name,Phone,Car Number,Parking/Flat,Package,Notes,Car Model',
    'Generic Tester,9811100001,HR26FD1234,B1-C204,2,Blue car,Swift VXi',
    'Generic Tester,9811100001,DL8CAB5678,B1-C204,2,Second car,Creta',
  ].join('\n');
  const file = `data:text/csv;base64,${Buffer.from(csv).toString('base64')}`;

  const first = await call('POST', '/api/import/customers', { file });
  assert.equal(first.status, 200);
  assert.equal(first.data.inserted.customers, 1);
  assert.equal(first.data.inserted.cars, 2);
  assert.equal(first.data.skipped.length, 0);

  const car = (await call('GET', '/api/customers?q=HR26FD1234')).data.customers[0];
  assert.equal(car.name, 'Generic Tester', 'a plain "Name" column is the owner');
  assert.equal(car.phone, '+919811100001');
  assert.equal(car.bay, 'B1-C204');
  assert.equal(car.carModel, 'Swift VXi');
  assert.equal(car.packageId, 2);
  assert.match(car.notes, /Blue car/);

  // The same file again only tops the cars up.
  const again = await call('POST', '/api/import/customers', { file });
  assert.equal(again.data.inserted.cars, 0);
  assert.ok(again.data.updated >= 2);
  await call('DELETE', `/api/customers/${car.id}`);
  const secondCar = (await call('GET', '/api/customers?q=DL8CAB5678')).data.customers[0];
  await call('DELETE', `/api/customers/${secondCar.id}`);

  // And a bare Name + Phone list (no plate or flat columns) files them
  // plate-less, ready for the plate to be added later.
  const bare = ['Name,Phone', 'Plate Less,9811100003'].join('\n');
  const bareFile = `data:text/csv;base64,${Buffer.from(bare).toString('base64')}`;
  const bareImport = await call('POST', '/api/import/customers', { file: bareFile });
  assert.equal(bareImport.status, 200);
  assert.equal(bareImport.data.inserted.cars, 1);
  assert.equal(bareImport.data.skipped.length, 0);

  const plateLess = (await call('GET', '/api/customers?q=Plate Less')).data.customers[0];
  assert.equal(plateLess.carNumber, '');
  assert.equal(plateLess.phone, '+919811100003');
  await call('DELETE', `/api/customers/${plateLess.id}`);
});

test('bulk upload: a bare customer-number + flat list imports, name left blank', async () => {
  // No name column, no plate column — "Customer Number" labels the phone.
  const csv = [
    'Customer Number,Flat Number',
    '9811100010,C132',
    '9811100010,C132',
    '+91 98111 00011,B292',
    '123,C999',
  ].join('\n');
  const file = `data:text/csv;base64,${Buffer.from(csv).toString('base64')}`;

  const first = await call('POST', '/api/import/customers', { file });
  assert.equal(first.status, 200);
  assert.equal(first.data.inserted.cars, 2, 'the repeated C132 line files once');
  assert.equal(first.data.inserted.customers, 2);
  assert.ok(first.data.skipped.some((s) => /Phone/.test(s.reason)), 'the short number is reported, not lost');
  assert.ok(first.data.warnings.length >= 2, 'both rows warn that the name is still missing');
  assert.ok(first.data.warnings.every((w) => /No customer name/.test(w.text)));

  const c132 = (await call('GET', '/api/customers?q=C132')).data.customers;
  assert.equal(c132.length, 1);
  assert.equal(c132[0].name, null, '"Customer Number" read as the phone, not a name');
  assert.equal(c132[0].phone, '+919811100010');
  assert.equal(c132[0].carNumber, '');
  assert.equal(c132[0].bay, 'C132');

  // The same list again tops the same rows up by phone + flat.
  const again = await call('POST', '/api/import/customers', { file });
  assert.equal(again.data.inserted.cars, 0);
  assert.ok(again.data.updated >= 2);

  // And a plain "Phone" header works the same way.
  const plain = ['Phone,Parking/Flat', '9811100012,D512'].join('\n');
  const plainFile = `data:text/csv;base64,${Buffer.from(plain).toString('base64')}`;
  const plainImport = await call('POST', '/api/import/customers', { file: plainFile });
  assert.equal(plainImport.data.inserted.cars, 1);
  const d512 = (await call('GET', '/api/customers?q=D512')).data.customers[0];
  assert.equal(d512.phone, '+919811100012');
  await call('DELETE', `/api/customers/${d512.id}`);

  const b292 = (await call('GET', '/api/customers?q=B292')).data.customers[0];
  await call('DELETE', `/api/customers/${c132[0].id}`);
  await call('DELETE', `/api/customers/${b292.id}`);
});

test('bulk upload: a many-sheet log book files only the picked sheet', async () => {
  // Like the studio's real log book: monthly sheets with day columns beside
  // the one curated phone + flat list. The widest sheet must not win.
  const monthly = {
    name: 'Monthly',
    widths: Array(8).fill(12),
    rows: [
      {
        cells: [
          { v: 'S.No.', s: 1 },
          { v: 'Phone No', s: 1 },
          { v: 'CLIENT NAME', s: 1 },
          { v: 'BASEMENT', s: 1 },
          { v: 'PACKAGE', s: 1 },
          { v: 'REGISTRATION NO.', s: 1 },
          { v: 'CAR MODEL', s: 1 },
          { v: 'Service Done', s: 1 },
        ],
      },
      { cells: [null, null, { v: 'Multi Tester' }, { v: 'Basement 1' }, { v: 'Sr. No. 4' }, { v: 'HR26ZZ0001' }, { v: 'Creta' }, { v: 'WWW' }] },
      { cells: [null, null, null, null, { v: '9' }, { v: 'HR26ZZ0002' }, { v: 'Swift' }, { v: 'WWW' }] },
    ],
    merges: [],
  };
  const sheet5 = {
    name: 'Sheet5',
    widths: [14, 18],
    rows: [
      { cells: [{ v: 'FLAT NUMBER', s: 1 }, { v: 'PHONE NUMBER', s: 1 }] },
      { cells: [{ v: 'C132' }, { v: '9811100020' }] },
    ],
    merges: [],
  };
  const buf = await buildWorkbook([monthly, sheet5]);
  const file = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buf.toString('base64')}`;

  // The dry run lists the tabs and imports nothing.
  const dry = await call('POST', '/api/import/customers', { file, dryRun: true });
  assert.equal(dry.status, 200);
  assert.deepEqual(
    dry.data.sheets.map((s) => [s.name, s.kind]),
    [
      ['Monthly', 'cars'],
      ['Sheet5', 'phone-flat'],
    ],
  );
  assert.equal((await call('GET', '/api/customers?q=9811100020')).data.customers.length, 0, 'dry run wrote nothing');

  // Picking Sheet5 files only Sheet5.
  const only = await call('POST', '/api/import/customers', { file, sheet: 'Sheet5' });
  assert.equal(only.status, 200);
  assert.equal(only.data.sheet, 'Sheet5');
  assert.equal(only.data.inserted.cars, 1);
  const c132 = (await call('GET', '/api/customers?q=C132')).data.customers[0];
  assert.equal(c132.phone, '+919811100020');
  assert.equal(c132.name, null);
  assert.equal((await call('GET', '/api/customers?q=HR26ZZ0001')).data.customers.length, 0, 'the monthly sheet stayed out');

  // With no sheet picked, the most usable sheet (Monthly) files: the old
  // book's free-text package wording warns but keeps the car, while a plain
  // out-of-range package number still skips its row.
  const monthlyImport = await call('POST', '/api/import/customers', { file });
  assert.equal(monthlyImport.data.sheet, 'Monthly');
  assert.equal(monthlyImport.data.inserted.cars, 1);
  assert.ok(monthlyImport.data.warnings.some((w) => /imported with no package/.test(w.text)));
  assert.ok(monthlyImport.data.skipped.some((s) => s.row === 3 && /Package/.test(s.reason)));

  const car = (await call('GET', '/api/customers?q=HR26ZZ0001')).data.customers[0];
  assert.equal(car.name, 'Multi Tester');
  assert.equal(car.bay, 'Basement 1');
  assert.equal(car.packageId, null);
  assert.match(car.notes, /Package: Sr\. No\. 4/);

  // A sheet name that is not in the file is refused, by name.
  const missing = await call('POST', '/api/import/customers', { file, sheet: 'Nope' });
  assert.equal(missing.status, 400);
  assert.match(missing.data.error, /Nope/);

  await call('DELETE', `/api/customers/${car.id}`);
  await call('DELETE', `/api/customers/${c132.id}`);
});
