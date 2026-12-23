// End-to-end check of the driver app's database calls against the LOCAL emulators (rules enforced).
// It signs in as the test driver from emulator-seed.js and replays what the Ibbani Driver app does:
// read profile, vehicles, pricing and assigned bookings; start a trip; upload GPS chunks; end it with a bill.
// It also checks that the rules block what a driver must not do.
//   node tools/emulator-driver-sim.js
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const ROOT = 'projects/demo-ibbani/databases/(default)/documents';
const FS = `http://127.0.0.1:8080/v1/${ROOT}`;

const val = (v) => v === null || v === undefined ? { nullValue: null }
  : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === 'string' ? { stringValue: v }
  : Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
const plain = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => {
  const [t, x] = Object.entries(v)[0];
  if (t === 'mapValue') return [k, plain(x.fields)];
  if (t === 'integerValue') return [k, Number(x)];
  return [k, x];
}));

let token;
const H = () => ({ Authorization: `Bearer ${token}`, 'content-type': 'application/json' });
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failures++; };

async function get(p) { const r = await fetch(`${FS}/${p}`, { headers: H() }); return { status: r.status, body: await r.json() }; }
async function commit(writes) {
  const r = await fetch(`${FS}:commit`, { method: 'POST', headers: H(), body: JSON.stringify({ writes }) });
  return { status: r.status, body: await r.json() };
}
const setDoc = (path, data, serverTimes = []) => ({
  update: { name: `${ROOT}/${path}`, fields: val(data).mapValue.fields },
  updateTransforms: serverTimes.map((f) => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' })),
});
const updateDoc = (path, data, serverTimes = []) => ({
  ...setDoc(path, data, serverTimes),
  updateMask: { fieldPaths: Object.keys(data) },
  currentDocument: { exists: true },
});

function bill(km, rate, withDriver, perDay, startMs, endMs) { // same as Billing.compute (Kotlin) and computeBill (JS)
  const kmR = Math.round(km * 10) / 10;
  const kmCharge = Math.round(kmR * rate);
  const day = (ms) => Math.floor((ms + 19800000) / 86400000);
  const days = Math.max(1, day(endMs) - day(startMs) + 1);
  const driverCharge = withDriver ? perDay * days : 0;
  return { km: kmR, kmCharge, days, driverCharge, total: kmCharge + driverCharge };
}

function haversineKm(a, b) {
  const R = 6371, rad = (d) => d * Math.PI / 180;
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

(async () => {
  const s = await (await fetch(`${AUTH}/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'driver@ibbani.test', password: 'test-driver-123', returnSecureToken: true }),
  })).json();
  token = s.idToken;
  const uid = s.localId;
  check(!!token, 'driver signs in');

  const prof = await get(`users/${uid}`);
  check(prof.status === 200 && prof.body.fields.role.stringValue === 'driver', 'reads own driver profile');
  check((await get('vehicles')).status === 200, 'reads vehicles');
  const pricing = plain((await get('settings/pricing')).body.fields);
  check(pricing.driverPerDay > 0, `reads pricing (driver ₹${pricing.driverPerDay}/day)`);

  const q = await (await fetch(`${FS}:runQuery`, { method: 'POST', headers: H(), body: JSON.stringify({ structuredQuery: {
    from: [{ collectionId: 'assignments' }], where: { fieldFilter: { field: { fieldPath: 'driverUid' }, op: 'EQUAL', value: { stringValue: uid } } } } }) })).json();
  const jobs = q.filter((x) => x.document).map((x) => ({ id: x.document.name.split('/').pop(), ...plain(x.document.fields) }));
  check(jobs.length > 0, `sees ${jobs.length} assigned booking(s)`);
  check(jobs.every((j) => !('aadhaar' in j) && !('licence' in j)), 'assignment has no Aadhaar / licence');
  const job = jobs.find((j) => j.status === 'confirmed' || j.status === 'new');
  if (!job) { console.log('No open assignment: assign the test driver to a booking in the admin panel first.'); process.exit(1); }

  check((await get('bookings')).status === 403, 'cannot read bookings (customer IDs)');

  const veh = plain((await get(`vehicles/${job.vehicleId}`)).body.fields);
  const rate = job.ac === 'ac' ? veh.perKm.ac : veh.perKm.nonAc;
  const tripId = `sim-${Date.now()}`;
  const startedAtMs = Date.now() - 6 * 3600e3;

  const pre = await commit([setDoc(`trips/${tripId}-x`, { driverUid: uid, status: 'active', paid: true }, ['startedAt'])]);
  check(pre.status === 403, 'cannot create a trip already marked paid');

  const create = await commit([setDoc(`trips/${tripId}`, {
    driverUid: uid, driverName: prof.body.fields.name.stringValue, vehicleId: job.vehicleId, vehicleName: job.vehicleName,
    plate: job.plate || veh.plate, ac: job.ac, ratePerKm: rate, withDriver: job.withDriver, driverPerDay: job.withDriver ? pricing.driverPerDay : 0,
    bookingId: job.bookingId, customerName: job.customerName, customerPhone: job.customerPhone, status: 'active',
    startedAtMs, distanceKm: 0.0, chunkCount: 0, paid: false,
  }, ['startedAt', 'updatedAt'])]);
  check(create.status === 200, 'starts a trip from the booking');

  // Sagar -> Jog Falls road, roughly, sampled into GPS points.
  const way = [[14.1667, 75.0333], [14.1950, 74.9900], [14.2200, 74.9300], [14.2310, 74.8900], [14.2290, 74.8120]];
  const pts = [];
  for (let i = 0; i < way.length - 1; i++) for (let k = 0; k < 20; k++) {
    const f = k / 20;
    pts.push({ lat: way[i][0] + (way[i + 1][0] - way[i][0]) * f, lng: way[i][1] + (way[i + 1][1] - way[i][1]) * f, t: startedAtMs + pts.length * 60000 });
  }
  const back = [...pts].reverse().map((p, i) => ({ ...p, t: startedAtMs + (pts.length + i) * 60000 }));
  const all = [...pts, ...back];
  let km = 0;
  for (let i = 1; i < all.length; i++) km += haversineKm(all[i - 1], all[i]);
  km = Math.round(km * 1000) / 1000;

  for (let c = 0; c * 40 < all.length; c++) {
    const chunk = all.slice(c * 40, c * 40 + 40);
    const r = await commit([setDoc(`trips/${tripId}/chunks/${String(c).padStart(6, '0')}`, { seq: c, points: chunk }, ['createdAt'])]);
    if (r.status !== 200) { check(false, `upload GPS chunk ${c}: ${JSON.stringify(r.body)}`); break; }
    const last = chunk[chunk.length - 1];
    await commit([updateDoc(`trips/${tripId}`, { distanceKm: km * Math.min(1, (c + 1) * 40 / all.length), chunkCount: c + 1, lastLat: last.lat, lastLng: last.lng, lastAt: last.t }, ['updatedAt'])]);
  }
  check(true, `uploads ${all.length} GPS points in ${Math.ceil(all.length / 40)} chunks`);

  const cheat = await commit([updateDoc(`trips/${tripId}`, { ratePerKm: 1 })]);
  check(cheat.status === 403, 'cannot change the per-km rate');
  const paid = await commit([updateDoc(`trips/${tripId}`, { paid: true })]);
  check(paid.status === 403, 'cannot mark the trip paid');

  const endedAtMs = Date.now();
  const b = bill(km, rate, job.withDriver, job.withDriver ? pricing.driverPerDay : 0, startedAtMs, endedAtMs);
  const end = await commit([updateDoc(`trips/${tripId}`, { status: 'completed', distanceKm: km, endedAtMs, bill: b }, ['endedAt', 'updatedAt'])]);
  check(end.status === 200, `ends the trip: ${b.km} km × ₹${rate} = ₹${b.kmCharge}${b.driverCharge ? ` + driver ₹${b.driverCharge}` : ''} = ₹${b.total}`);

  const after = await commit([updateDoc(`trips/${tripId}`, { distanceKm: 1 })]);
  check(after.status === 403, 'cannot edit the trip after it ended');

  console.log(failures ? `\n${failures} check(s) failed` : `\nAll driver checks passed. Trip id: ${tripId}`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
