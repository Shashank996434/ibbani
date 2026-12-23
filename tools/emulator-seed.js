// Seeds the LOCAL Firebase emulators (never the real project) for end-to-end testing.
//   1. firebase emulators:start --only auth,firestore --project demo-ibbani
//   2. node tools/emulator-seed.js
// Then open http://localhost:8000/admin/?emu=1 and sign in with the test admin below.
// These accounts exist only inside the emulator.
const fs = require('fs');
const path = require('path');

const PROJECT = 'demo-ibbani';
const AUTH = 'http://127.0.0.1:9099';
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;

const TEST_ADMIN = { email: 'admin@ibbani.test', password: 'test-admin-123', name: 'Test Admin', phone: '9000000001', role: 'admin' };
const TEST_DRIVER = { email: 'driver@ibbani.test', password: 'test-driver-123', name: 'Test Driver', phone: '9000000002', role: 'driver' };

const val = (v) => v === null || v === undefined ? { nullValue: null }
  : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === 'string' ? { stringValue: v }
  : Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };

async function put(docPath, obj) {
  const res = await fetch(`${FS}/${docPath}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' }, // "owner" bypasses rules in the emulator
    body: JSON.stringify({ fields: val(obj).mapValue.fields }),
  });
  if (!res.ok) throw new Error(`${docPath}: ${res.status} ${await res.text()}`);
}

async function account(u) {
  const res = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: u.email, password: u.password, returnSecureToken: true }),
  });
  const data = await res.json();
  let uid = data.localId;
  if (!uid) { // already exists: sign in to get the uid
    const r2 = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: u.email, password: u.password, returnSecureToken: true }),
    });
    uid = (await r2.json()).localId;
  }
  await put(`users/${uid}`, { name: u.name, phone: u.phone, email: u.email, role: u.role, active: true });
  return uid;
}

(async () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/data/cars.json'), 'utf8'));
  for (const [i, c] of data.cars.entries()) {
    await put(`vehicles/${c.id}`, { name: c.name, category: c.category, plate: c.plate, seats: c.seats, perKm: c.perKm,
      images: c.images, tagline: c.tagline, active: true, order: i + 1 });
  }
  await put('settings/pricing', { driverPerDay: data.driverPerDay, maxDays: data.maxDays });
  const a = await account(TEST_ADMIN);
  const d = await account(TEST_DRIVER);
  console.log('Seeded vehicles, pricing, test admin', a, 'and test driver', d);
})().catch((e) => { console.error(e.message); process.exit(1); });
