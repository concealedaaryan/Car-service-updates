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
  assert.match(wrong.data.error, /wrong pin/i);

  // A country code and spaces are the same person as the bare number.
  const right = await call('POST', '/api/auth/login', { phone: '+91 98765 10001', pin: '1234' }, { token: null });
  assert.equal(right.status, 200);
  assert.equal(right.data.user.role, 'admin');
  assert.ok(right.data.token.length >= 32);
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
  // The message goes out with the bay the worker picked.
  assert.equal(JSON.parse(job.data.message.params)[1], 'Bay 44');

  // And the book now says the same.
  const after = (await call('GET', '/api/customers?q=KA04GH3456')).data.customers[0];
  assert.equal(after.bay, 'Bay 44');
});

test('the count sheet: day cells fill themselves, totals and package maths', async () => {
  const created = await call('POST', '/api/customers', {
    name: 'Counted car',
    phone: '+919876502001',
    carNumber: 'KA11CC0001',
    bay: 'Bay 11',
    packageName: 'Monthly 10',
    packageCleans: 10,
  });
  assert.equal(created.status, 201);
  const customer = created.data.customer;
  const services = (await call('GET', '/api/services')).data.services;
  const waterless = services.find((service) => service.code === 'waterless');
  const foam = services.find((service) => service.code === 'foam');
  const custom = services.find((service) => service.code === null);

  await call('POST', '/api/jobs', { customerId: customer.id, serviceId: waterless.id, photo: PIXEL_PNG });
  await call('POST', '/api/jobs', { customerId: customer.id, serviceId: foam.id, photo: PIXEL_PNG });
  const labelled = await call('POST', '/api/jobs', {
    customerId: customer.id,
    serviceId: custom.id,
    customLabel: 'Polish plus wax',
    photo: PIXEL_PNG,
  });
  assert.equal(labelled.status, 201);
  // The custom tile speaks for itself in the message.
  assert.match(labelled.data.message.body, /service Polish plus wax has been completed/);
  assert.deepEqual(JSON.parse(labelled.data.message.params), ['KA11CC0001', 'Bay 11', 'Polish plus wax']);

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
      `Dear customer,\n\nYour car KA01AB1234 parked in Bay 1 - service ${service.name} has been completed.`,
    ),
    'message body matches the approved template',
  );

  // The three template parameters, in order: car number, bay, service.
  assert.deepEqual(JSON.parse(data.message.params), ['KA01AB1234', 'Bay 1', service.name]);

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
