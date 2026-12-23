// Ibbani Travels — admin panel
import { getDb, loadAuth, firebaseConfigured, computeBill } from '../js/db.js';

const $ = (sel, root = document) => root.querySelector(sel);
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const acLabel = (ac) => (ac === 'ac' ? 'AC' : 'Non-AC');
const ROUTE_BLUE = '#1e6fff';

let fs, db, app, appMod, authMod, auth;
let me = null;
const unsubs = [];
const state = {
  bookings: [], trips: [], vehicles: [], users: [],
  pricing: { driverPerDay: 800, maxDays: 30 },
  bookingFilter: 'new', tripFilter: 'all', bookingQuery: '', tripQuery: '',
};

// ---------- Utils ----------
function toDate(ts, ms) {
  if (ts && typeof ts.toDate === 'function') return ts.toDate();
  if (typeof ms === 'number') return new Date(ms);
  return null;
}
const fmtDateTime = (d) => (d ? d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const fmtDay = (iso) => (iso ? new Date(iso + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
function fmtDuration(ms) {
  if (!ms || ms < 0) return '—';
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
function ago(d) {
  if (!d) return 'just now';
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
const digits = (phone) => {
  const d = String(phone || '').replace(/\D/g, '');
  return d.length === 10 ? '91' + d : d;
};
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'vehicle';

let toastTimer;
function toast(msg, isError) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('is-error', !!isError);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

function friendlyError(err) {
  const code = (err && err.code) || '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'Wrong email or password.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Wait a few minutes and try again.';
  if (code.includes('email-already-in-use')) return 'That email already has an account.';
  if (code.includes('weak-password')) return 'Password must be at least 6 characters.';
  if (code.includes('invalid-email')) return 'Enter a valid email address.';
  if (code.includes('permission-denied')) return 'Permission denied. Check that firestore.rules are published and this account is an admin.';
  if (code.includes('unavailable')) return 'No connection to the database. Check your internet.';
  return (err && err.message) || 'Something went wrong.';
}

// ---------- Boot ----------
async function boot() {
  if (!firebaseConfigured()) {
    $('#setup-notice').hidden = false;
    $('#login-form').hidden = true;
    return;
  }
  ({ fs, db, app, appMod } = await getDb());
  authMod = await loadAuth();
  auth = authMod.getAuth(app);

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#login-error');
    err.hidden = true;
    $('#login-btn').disabled = true;
    try {
      await authMod.signInWithEmailAndPassword(auth, $('#login-email').value.trim(), $('#login-password').value);
    } catch (ex) {
      err.textContent = friendlyError(ex);
      err.hidden = false;
    } finally {
      $('#login-btn').disabled = false;
    }
  });
  $('#logout-btn').addEventListener('click', () => authMod.signOut(auth));
  $('#login-btn').disabled = false;
  $('#login-btn').textContent = 'Sign in';

  // Password links point here as ?mode=resetPassword&oobCode=...
  const params = new URLSearchParams(location.search);
  if (params.get('mode') === 'resetPassword' && params.get('oobCode')) await showReset(params.get('oobCode'));

  authMod.onAuthStateChanged(auth, async (user) => {
    stopListeners();
    if (!user) return showLogin();
    try {
      const snap = await fs.getDoc(fs.doc(db, 'users', user.uid));
      if (!snap.exists() || snap.data().role !== 'admin') {
        await authMod.signOut(auth);
        showLogin('This account is not an admin. See ADMIN_SETUP.md to make it one.');
        return;
      }
      me = { uid: user.uid, email: user.email, ...snap.data() };
      showApp();
    } catch (ex) {
      showLogin(friendlyError(ex));
    }
  });
}

async function showReset(code) {
  const err = $('#reset-error');
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };
  $('#login-form').hidden = true;
  $('#reset-form').hidden = false;
  try {
    $('#reset-email').textContent = await authMod.verifyPasswordResetCode(auth, code);
  } catch (ex) {
    $('#reset-btn').disabled = true;
    return fail('This password link has expired or was already used. Ask for a new one.');
  }
  $('#reset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    const pw = $('#reset-password').value;
    if (pw.length < 8) return fail('Use at least 8 characters.');
    if (pw !== $('#reset-password2').value) return fail('The two passwords do not match.');
    $('#reset-btn').disabled = true;
    try {
      await authMod.confirmPasswordReset(auth, code, pw);
      history.replaceState(null, '', location.pathname);
      $('#reset-form').hidden = true;
      $('#login-form').hidden = false;
      $('#login-email').value = $('#reset-email').textContent;
      showLogin();
      toast('Password saved. Sign in with it now.');
    } catch (ex) {
      fail(friendlyError(ex));
      $('#reset-btn').disabled = false;
    }
  });
}

function showLogin(message) {
  me = null;
  $('#app-view').hidden = true;
  $('#login-view').hidden = false;
  const err = $('#login-error');
  err.textContent = message || '';
  err.hidden = !message;
}

function showApp() {
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
  $('#me-email').textContent = me.email;
  startListeners();
  if ('Notification' in window && Notification.permission === 'default') {
    document.addEventListener('click', () => Notification.requestPermission(), { once: true });
  }
}

function stopListeners() {
  while (unsubs.length) unsubs.pop()();
  closeDrawer();
}

function listen(ref, onData) {
  unsubs.push(fs.onSnapshot(ref, onData, (err) => toast(friendlyError(err), true)));
}

function startListeners() {
  const { collection, query, orderBy, limit, doc } = fs;
  let firstBookings = true;
  listen(query(collection(db, 'bookings'), orderBy('createdAt', 'desc'), limit(300)), (snap) => {
    const added = firstBookings ? [] : snap.docChanges().filter((c) => c.type === 'added' && !c.doc.metadata.hasPendingWrites);
    firstBookings = false;
    state.bookings = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (added.length) announceBooking(added[0].doc.data(), added.length);
    renderBookings();
    closeDrivenBookings();
    refreshDrawer('booking');
  });
  listen(query(collection(db, 'trips'), orderBy('startedAt', 'desc'), limit(300)), (snap) => {
    state.trips = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderTrips();
    renderKpis();
    closeDrivenBookings();
    refreshDrawer('trip');
  });
  listen(collection(db, 'vehicles'), (snap) => {
    state.vehicles = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
    renderVehicles();
  });
  listen(collection(db, 'users'), (snap) => {
    state.users = snap.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    renderDrivers();
  });
  listen(doc(db, 'settings', 'pricing'), (snap) => {
    if (snap.exists()) state.pricing = { ...state.pricing, ...snap.data() };
    $('#p-driver').value = state.pricing.driverPerDay;
    $('#p-maxdays').value = state.pricing.maxDays;
  });
}

// ---------- Tabs ----------
document.querySelectorAll('.admin-tabs [data-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.admin-tabs [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
    document.querySelectorAll('.admin-tab').forEach((s) => { s.hidden = s.id !== `tab-${btn.dataset.tab}`; });
    if (btn.dataset.tab === 'trips' && liveMap) setTimeout(() => { liveMap.invalidateSize(); liveMap._fitted = false; renderTrips(); }, 50);
  });
});

function chips(container, options, current, onPick) {
  container.innerHTML = options.map(([key, label, n]) =>
    `<button type="button" class="chip" data-key="${key}" aria-pressed="${key === current}">${esc(label)}${n ? ` (${n})` : ''}</button>`).join('');
  container.onclick = (e) => {
    const b = e.target.closest('.chip');
    if (b) onPick(b.dataset.key);
  };
}

// ---------- Dashboard ----------
const todayIso = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // India date
const addDaysIso = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

function pickupBadge(b) {
  if (!['new', 'confirmed'].includes(b.status) || !b.pickupDate) return '';
  const t = todayIso();
  if (b.pickupDate === t) return '<span class="when when--today">Pickup today</span>';
  if (b.pickupDate === addDaysIso(t, 1)) return '<span class="when">Tomorrow</span>';
  return '';
}

function renderKpis() {
  const box = $('#kpis');
  if (!box) return;
  const t = todayIso(), t2 = addDaysIso(t, 1);
  const newCount = state.bookings.filter((b) => b.status === 'new').length;
  const soon = state.bookings.filter((b) => ['new', 'confirmed'].includes(b.status) && (b.pickupDate === t || b.pickupDate === t2)).length;
  const live = state.trips.filter((x) => x.status === 'active').length;
  let unpaid = 0, unpaidN = 0, monthTotal = 0, monthKm = 0, monthTrips = 0;
  const month = t.slice(0, 7);
  state.trips.forEach((x) => {
    if (x.status !== 'completed') return;
    const bill = tripBill(x);
    if (!bill) return;
    if (!x.paid) { unpaid += bill.total; unpaidN++; }
    const end = toDate(x.endedAt, x.endedAtMs);
    if (end && new Date(end.getTime() + 5.5 * 3600e3).toISOString().slice(0, 7) === month) { monthTotal += bill.total; monthKm += bill.km; monthTrips++; }
  });
  const card = (key, label, value, sub, tone = '') =>
    `<button type="button" class="kpi ${tone}" data-go="${key}"><small>${label}</small><strong>${value}</strong><span>${sub}</span></button>`;
  box.innerHTML = [
    card('bookings:new', 'New requests', newCount, newCount ? 'Call these customers' : 'All caught up', newCount ? 'kpi--alert' : ''),
    card('bookings:all', 'Pickups today & tomorrow', soon, 'New or confirmed'),
    card('trips:active', 'Live trips', live, live ? 'On the road now' : 'No car out', live ? 'kpi--live' : ''),
    card('trips:unpaid', 'Unpaid bills', inr.format(unpaid), `${unpaidN} ${unpaidN === 1 ? 'trip' : 'trips'}`, unpaid ? 'kpi--warn' : ''),
    card('trips:completed', 'This month', inr.format(monthTotal), `${monthTrips} trips · ${Math.round(monthKm)} km`),
  ].join('');
}

$('#kpis').addEventListener('click', (e) => {
  const k = e.target.closest('[data-go]');
  if (!k) return;
  const [tab, filter] = k.dataset.go.split(':');
  if (tab === 'bookings') { state.bookingFilter = filter; renderBookings(); }
  else { state.tripFilter = filter; renderTrips(); }
  document.querySelector(`.admin-tabs [data-tab="${tab}"]`).click();
});

function announceBooking(b, n) {
  toast(n > 1 ? `${n} new booking requests` : `New booking: ${b.name} · ${b.vehicleName || ''}`);
  try { // short two-tone chime
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
      const at = ctx.currentTime + i * 0.18;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.25, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
      o.start(at); o.stop(at + 0.26);
    });
  } catch (_) { /* sound is optional */ }
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    new Notification('New booking — Ibbani Travels', { body: `${b.name} · ${b.vehicleName || ''} · ${b.pickupDate || ''}` });
  }
}

// ---------- Bookings ----------
const BOOKING_STATUSES = [['new', 'New'], ['confirmed', 'Confirmed'], ['completed', 'Completed'], ['cancelled', 'Cancelled']];

function renderBookings() {
  const counts = Object.fromEntries(BOOKING_STATUSES.map(([k]) => [k, state.bookings.filter((b) => b.status === k).length]));
  $('#count-bookings').textContent = counts.new || '';
  document.title = `${counts.new ? `(${counts.new}) ` : ''}Admin | Ibbani Travels`;
  renderKpis();
  chips($('#booking-chips'), [...BOOKING_STATUSES.map(([k, l]) => [k, l, counts[k]]), ['all', 'All', state.bookings.length]], state.bookingFilter, (k) => {
    state.bookingFilter = k;
    renderBookings();
  });

  const q = state.bookingQuery.toLowerCase();
  const list = state.bookings.filter((b) =>
    (state.bookingFilter === 'all' || b.status === state.bookingFilter) &&
    (!q || [b.name, b.phone, b.vehicleName, b.plate, b.pickupAddress].some((v) => String(v || '').toLowerCase().includes(q))));

  $('#booking-list').innerHTML = list.length ? list.map((b) => `
    <button type="button" class="row" data-id="${esc(b.id)}">
      <div class="row-main">
        <strong>${esc(b.name)} · ${esc(b.phone)}</strong>
        <span>${esc(b.vehicleName || b.vehicleId)} · ${acLabel(b.ac)} · ${fmtDay(b.pickupDate)} → ${fmtDay(b.returnDate)}${b.withDriver ? ' · with driver' : ' · self-drive'}</span>
        <span>${esc(b.pickupAddress)}${b.destination ? ` → <b>${esc(b.destination)}</b>${b.estimatedKm ? ` (~${b.estimatedKm} km)` : ''}` : ''}</span>
      </div>
      <div class="row-side">
        <span class="status status--${esc(b.status)}">${esc(b.status)}</span>
        ${b.assignedDriverName ? `<small>Driver: ${esc(b.assignedDriverName)}</small>` : ''}
        ${pickupBadge(b)}
        <small>${ago(toDate(b.createdAt))}</small>
      </div>
    </button>`).join('') : '<div class="empty">No bookings here yet.</div>';
}

$('#booking-search').addEventListener('input', (e) => { state.bookingQuery = e.target.value.trim(); renderBookings(); });
$('#booking-list').addEventListener('click', (e) => {
  const row = e.target.closest('.row');
  if (row) openBooking(row.dataset.id);
});

function activeDrivers() {
  return state.users.filter((u) => u.role === 'driver' && u.active);
}

function openBooking(id) {
  const b = state.bookings.find((x) => x.id === id);
  if (!b) return;
  const masked = b.aadhaar ? `•••• •••• ${esc(String(b.aadhaar).replace(/\D/g, '').slice(-4))}` : '—';
  const mapUrl = typeof b.pickupLat === 'number' ? `https://maps.google.com/?q=${b.pickupLat},${b.pickupLng}` : '';
  const linkedTrips = state.trips.filter((t) => t.bookingId === id);
  const drivers = activeDrivers();

  openDrawer('booking', id, `
    <span class="status status--${esc(b.status)}">${esc(b.status)}</span>
    <h2 style="margin-top:10px">${esc(b.name)}</h2>
    <div class="drawer-actions">
      <a class="btn btn--forest" href="tel:${esc(b.phone)}">Call</a>
      <a class="btn btn--ghost" style="color:var(--forest)" href="https://wa.me/${digits(b.phone)}" target="_blank" rel="noopener">WhatsApp</a>
      ${mapUrl ? `<a class="btn btn--ghost" style="color:var(--forest)" href="${mapUrl}" target="_blank" rel="noopener">Pickup on map</a>` : ''}
    </div>
    <dl class="summary-rows">
      <div><dt>Mobile</dt><dd>${esc(b.phone)}</dd></div>
      <div><dt>Email</dt><dd>${esc(b.email || '—')}</dd></div>
      <div><dt>Vehicle</dt><dd>${esc(b.vehicleName || b.vehicleId)} ${b.plate ? `(${esc(b.plate)})` : ''}</dd></div>
      <div><dt>Type</dt><dd>${acLabel(b.ac)}${b.ratePerKm ? ` · ${inr.format(b.ratePerKm)}/km` : ''}</dd></div>
      <div><dt>Pickup</dt><dd>${esc(b.pickupAddress)}</dd></div>
      ${b.destination ? `<div><dt>Going to</dt><dd>${esc(b.destination)} · ${b.roundTrip === false ? 'one way' : 'round trip'}${b.estimatedKm ? ` · ~${b.estimatedKm} km` : ''}</dd></div>` : ''}
      ${b.estimatedKm && b.ratePerKm ? `<div><dt>Estimate</dt><dd>≈ ${inr.format(Math.round(b.estimatedKm * b.ratePerKm) + (b.withDriver ? (b.driverPerDay || 0) * (b.days || 1) : 0))}</dd></div>` : ''}
      <div><dt>Dates</dt><dd>${fmtDay(b.pickupDate)} → ${fmtDay(b.returnDate)}${b.days ? ` (${b.days} ${b.days === 1 ? 'day' : 'days'})` : ''}</dd></div>
      <div><dt>Driver</dt><dd>${b.withDriver ? `Yes (${inr.format(b.driverPerDay || state.pricing.driverPerDay)}/day)` : 'Self-drive'}</dd></div>
      <div><dt>Aadhaar</dt><dd><span id="aadhaar-val">${masked}</span>${b.aadhaar ? '<button type="button" class="link-btn" id="aadhaar-show">Show</button>' : ''}</dd></div>
      ${b.withDriver ? '' : `<div><dt>Driving licence</dt><dd>${esc(b.licence || '—')}</dd></div>`}
      <div><dt>Requests</dt><dd>${esc(b.requests || '—')}</dd></div>
      <div><dt>Received</dt><dd>${fmtDateTime(toDate(b.createdAt))}</dd></div>
    </dl>

    <h3>Manage</h3>
    <form id="booking-form">
      <div class="field">
        <label for="b-status">Status</label>
        <select id="b-status">${BOOKING_STATUSES.map(([k, l]) => `<option value="${k}" ${k === b.status ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </div>
      <div class="field">
        <label for="b-driver">Assign driver</label>
        <select id="b-driver">
          <option value="">Not assigned</option>
          ${drivers.map((d) => `<option value="${esc(d.uid)}" ${d.uid === b.assignedDriverUid ? 'selected' : ''}>${esc(d.name)} · ${esc(d.phone || '')}</option>`).join('')}
        </select>
        <span class="field-help">The driver sees this booking (without Aadhaar or licence numbers) in the Ibbani Driver app.</span>
      </div>
      <div class="field">
        <label for="b-note">Notes (admin only)</label>
        <textarea id="b-note" maxlength="500">${esc(b.adminNote || '')}</textarea>
      </div>
      <div class="drawer-actions">
        <button class="btn btn--forest" type="submit">Save</button>
        <button class="btn btn--danger btn--sm" type="button" id="b-delete">Delete booking</button>
      </div>
    </form>

    <h3>Trips for this booking</h3>
    ${linkedTrips.length ? `<div class="admin-list">${linkedTrips.map(tripRow).join('')}</div>` : '<p class="muted">No trips recorded yet. Trips appear here when the driver starts one from this booking in the app.</p>'}
  `);

  const showBtn = $('#aadhaar-show');
  if (showBtn) showBtn.onclick = () => { $('#aadhaar-val').textContent = b.aadhaar; showBtn.remove(); };
  $('#drawer-body .admin-list')?.addEventListener('click', (e) => {
    const row = e.target.closest('.row');
    if (row) openTrip(row.dataset.id);
  });

  $('#booking-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = $('#b-status').value;
    const driverUid = $('#b-driver').value;
    const driver = state.users.find((u) => u.uid === driverUid);
    try {
      await fs.updateDoc(fs.doc(db, 'bookings', id), {
        status,
        assignedDriverUid: driverUid || null,
        assignedDriverName: driver ? driver.name : null,
        adminNote: $('#b-note').value.trim(),
        updatedAt: fs.serverTimestamp(),
      });
      await syncAssignment({ ...b, status }, driverUid);
      toast('Booking saved');
    } catch (ex) { toast(friendlyError(ex), true); }
  });

  $('#b-delete').addEventListener('click', async () => {
    if (!window.confirm(`Delete the booking from ${b.name}? This cannot be undone.`)) return;
    try {
      await fs.deleteDoc(fs.doc(db, 'assignments', id));
      await fs.deleteDoc(fs.doc(db, 'bookings', id));
      closeDrawer();
      toast('Booking deleted');
    } catch (ex) { toast(friendlyError(ex), true); }
  });
}

// Drivers read a copy of the booking without ID numbers.
async function syncAssignment(b, driverUid) {
  const ref = fs.doc(db, 'assignments', b.id);
  if (driverUid && (b.status === 'new' || b.status === 'confirmed')) {
    await fs.setDoc(ref, {
      bookingId: b.id, driverUid, status: b.status,
      vehicleId: b.vehicleId || '', vehicleName: b.vehicleName || '', plate: b.plate || '', ac: b.ac || 'nonAc',
      withDriver: !!b.withDriver, customerName: b.name || '', customerPhone: b.phone || '',
      pickupAddress: b.pickupAddress || '', pickupLat: b.pickupLat ?? null, pickupLng: b.pickupLng ?? null,
      pickupDate: b.pickupDate || '', returnDate: b.returnDate || '', requests: b.requests || '',
      updatedAt: fs.serverTimestamp(),
    });
  } else {
    await fs.deleteDoc(ref);
  }
}

// A booking is done once its trip has ended: mark it completed and take it off the driver's job list.
const closing = new Set();
function closeDrivenBookings() {
  state.trips.filter((t) => t.status === 'completed' && t.bookingId).forEach(async (t) => {
    const b = state.bookings.find((x) => x.id === t.bookingId);
    if (!b || !['new', 'confirmed'].includes(b.status) || closing.has(b.id)) return;
    closing.add(b.id);
    try {
      await fs.updateDoc(fs.doc(db, 'bookings', b.id), { status: 'completed' });
      await fs.deleteDoc(fs.doc(db, 'assignments', b.id));
      toast(`Trip ended: ${b.name}'s booking is now completed`);
    } catch (ex) {
      closing.delete(b.id);
      console.warn('Could not close booking', b.id, ex);
    }
  });
}

// ---------- Trips ----------
function tripBill(t) {
  if (t.status !== 'completed') return null;
  const km = typeof t.billKmOverride === 'number' ? t.billKmOverride : t.distanceKm;
  return computeBill({ km, ratePerKm: t.ratePerKm, withDriver: t.withDriver, driverPerDay: t.driverPerDay, startMs: t.startedAtMs, endMs: t.endedAtMs });
}

function tripRow(t) {
  const bill = tripBill(t);
  const badge = t.status === 'active'
    ? '<span class="status status--active">Live</span>'
    : `<span class="status status--${t.paid ? 'paid' : 'unpaid'}">${t.paid ? 'Paid' : 'Unpaid'}</span>`;
  return `
    <button type="button" class="row" data-id="${esc(t.id)}">
      <div class="row-main">
        <strong>${esc(t.vehicleName)} ${t.plate ? `· ${esc(t.plate)}` : ''} · ${acLabel(t.ac)}</strong>
        <span>Driver: ${esc(t.driverName || '—')}${t.customerName ? ` · Customer: ${esc(t.customerName)}` : ''}</span>
        <span>${fmtDateTime(toDate(t.startedAt, t.startedAtMs))}${t.status === 'completed' ? ` → ${fmtDateTime(toDate(t.endedAt, t.endedAtMs))}` : ' · in progress'}</span>
      </div>
      <div class="row-side">
        ${badge}
        <b>${bill ? inr.format(bill.total) : `${(t.distanceKm || 0).toFixed(1)} km`}</b>
        ${bill ? `<small>${bill.km} km</small>` : `<small>updated ${ago(toDate(t.updatedAt, t.lastAt))}</small>`}
      </div>
    </button>`;
}

function renderTrips() {
  const active = state.trips.filter((t) => t.status === 'active');
  const unpaid = state.trips.filter((t) => t.status === 'completed' && !t.paid);
  $('#count-trips').textContent = active.length ? `${active.length} live` : '';
  chips($('#trip-chips'), [['all', 'All', state.trips.length], ['active', 'Live', active.length], ['completed', 'Completed'], ['unpaid', 'Unpaid', unpaid.length]], state.tripFilter, (k) => {
    state.tripFilter = k;
    renderTrips();
  });

  const q = state.tripQuery.toLowerCase();
  const list = state.trips.filter((t) => {
    if (state.tripFilter === 'active' && t.status !== 'active') return false;
    if (state.tripFilter === 'completed' && t.status !== 'completed') return false;
    if (state.tripFilter === 'unpaid' && !(t.status === 'completed' && !t.paid)) return false;
    return !q || [t.vehicleName, t.plate, t.driverName, t.customerName, t.customerPhone].some((v) => String(v || '').toLowerCase().includes(q));
  });
  $('#trip-list').innerHTML = list.length ? list.map(tripRow).join('') : '<div class="empty">No trips here yet. Trips are recorded from the Ibbani Driver app.</div>';
  renderLiveMap(active);
}

$('#trip-search').addEventListener('input', (e) => { state.tripQuery = e.target.value.trim(); renderTrips(); });
$('#trip-list').addEventListener('click', (e) => {
  const row = e.target.closest('.row');
  if (row) openTrip(row.dataset.id);
});

let liveMap = null;
let liveLayer = null;
function renderLiveMap(active) {
  const withPos = active.filter((t) => typeof t.lastLat === 'number');
  $('#live-panel').hidden = !withPos.length;
  $('#live-count').textContent = withPos.length ? `· ${withPos.length} ${withPos.length === 1 ? 'vehicle' : 'vehicles'} on the road` : '';
  if (!withPos.length || !window.L) return;
  if (!liveMap) {
    liveMap = L.map('live-map');
    tiles().addTo(liveMap);
    liveLayer = L.layerGroup().addTo(liveMap);
  }
  liveLayer.clearLayers();
  const pts = withPos.map((t) => {
    L.circleMarker([t.lastLat, t.lastLng], { radius: 9, color: '#fff', weight: 3, fillColor: ROUTE_BLUE, fillOpacity: 1 })
      .bindTooltip(`${esc(t.vehicleName)} · ${esc(t.driverName || '')} · ${(t.distanceKm || 0).toFixed(1)} km`, { permanent: false })
      .on('click', () => openTrip(t.id))
      .addTo(liveLayer);
    return [t.lastLat, t.lastLng];
  });
  if (!liveMap._fitted) {
    liveMap.fitBounds(pts, { maxZoom: 14, padding: [40, 40] });
    liveMap._fitted = true;
  }
  setTimeout(() => liveMap.invalidateSize(), 50);
}

function tiles() {
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });
}

let tripMap = null;
let tripChunksUnsub = null;
function openTrip(id) {
  const t = state.trips.find((x) => x.id === id);
  if (!t) return;
  const bill = tripBill(t);
  const start = toDate(t.startedAt, t.startedAtMs);
  const end = toDate(t.endedAt, t.endedAtMs);
  const duration = (end ? end.getTime() : Date.now()) - (start ? start.getTime() : Date.now());
  const booking = t.bookingId ? state.bookings.find((b) => b.id === t.bookingId) : null;
  const waText = bill ? encodeURIComponent([
    `Ibbani Travels — trip bill`,
    `${t.vehicleName} (${t.plate || ''}) · ${acLabel(t.ac)}`,
    `${fmtDateTime(start)} → ${fmtDateTime(end)}`,
    `Distance: ${bill.km} km × ${inr.format(t.ratePerKm)} = ${inr.format(bill.kmCharge)}`,
    t.withDriver ? `Driver: ${inr.format(t.driverPerDay)} × ${bill.days} ${bill.days === 1 ? 'day' : 'days'} = ${inr.format(bill.driverCharge)}` : null,
    `Total: ${inr.format(bill.total)}`,
    `Thank you for travelling with us!`,
  ].filter(Boolean).join('\n')) : '';

  openDrawer('trip', id, `
    ${t.status === 'active' ? '<span class="status status--active">Live</span>' : `<span class="status status--${t.paid ? 'paid' : 'unpaid'}">${t.paid ? 'Paid' : 'Unpaid'}</span>`}
    <h2 style="margin-top:10px">${esc(t.vehicleName)} · ${acLabel(t.ac)}</h2>
    <p class="muted">${esc(t.plate || '')} · Driver: ${esc(t.driverName || '—')}</p>
    <div class="admin-map" id="trip-map" style="margin-top:16px"></div>
    <p class="muted" id="trip-points" style="font-size:.84rem;margin-top:6px"></p>
    <div class="stat-grid">
      <div><small>GPS distance</small><strong>${(t.distanceKm || 0).toFixed(1)} km</strong></div>
      <div><small>Duration</small><strong>${fmtDuration(duration)}</strong></div>
      <div><small>Rate</small><strong>${inr.format(t.ratePerKm || 0)}/km</strong></div>
      ${bill ? `
        <div><small>Billed km</small><strong>${bill.km} km</strong></div>
        <div><small>Driver</small><strong>${t.withDriver ? inr.format(bill.driverCharge) : '—'}</strong></div>
        <div class="total"><small>Total</small><strong>${inr.format(bill.total)}</strong></div>` : ''}
    </div>
    <dl class="summary-rows">
      <div><dt>Started</dt><dd>${fmtDateTime(start)}</dd></div>
      <div><dt>Ended</dt><dd>${t.status === 'active' ? 'In progress' : fmtDateTime(end)}</dd></div>
      <div><dt>Customer</dt><dd>${esc(t.customerName || '—')} ${t.customerPhone ? `· <a href="tel:${esc(t.customerPhone)}">${esc(t.customerPhone)}</a>` : ''}</dd></div>
      <div><dt>Driver charge</dt><dd>${t.withDriver ? `${inr.format(t.driverPerDay || 0)}/day` : 'Not applied'}</dd></div>
      ${booking ? `<div><dt>Booking</dt><dd><button type="button" class="link-btn" id="open-booking">${esc(booking.name)} · ${fmtDay(booking.pickupDate)}</button></dd></div>` : ''}
    </dl>
    ${bill && t.customerPhone ? `<div class="drawer-actions"><a class="btn btn--forest" href="https://wa.me/${digits(t.customerPhone)}?text=${waText}" target="_blank" rel="noopener">Send bill on WhatsApp</a></div>` : ''}

    <h3>Billing</h3>
    <form id="trip-form">
      ${t.status === 'completed' ? `
      <div class="field">
        <label for="t-km">Billing km (odometer)</label>
        <input type="number" id="t-km" min="0" step="0.1" placeholder="${(t.distanceKm || 0).toFixed(1)} (GPS)" value="${typeof t.billKmOverride === 'number' ? t.billKmOverride : ''}">
        <span class="field-help">Leave empty to bill the GPS distance. Enter the odometer km to override it.</span>
      </div>
      <label class="check"><input type="checkbox" id="t-paid" ${t.paid ? 'checked' : ''}><span>Customer has paid</span></label>` : '<p class="muted">The bill is worked out when the driver ends the trip.</p>'}
      <div class="field">
        <label for="t-note">Notes (admin only)</label>
        <textarea id="t-note" maxlength="500">${esc(t.adminNote || '')}</textarea>
      </div>
      <div class="drawer-actions">
        <button class="btn btn--forest" type="submit">Save</button>
        <button class="btn btn--danger btn--sm" type="button" id="t-delete">Delete trip</button>
      </div>
    </form>
  `);

  $('#open-booking')?.addEventListener('click', () => openBooking(booking.id));
  drawTripRoute(t);

  $('#trip-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const update = { adminNote: $('#t-note').value.trim() };
    if (t.status === 'completed') {
      const raw = $('#t-km').value.trim();
      const override = raw === '' ? null : Math.max(0, Number(raw));
      update.billKmOverride = override;
      update.paid = $('#t-paid').checked;
      update.bill = computeBill({
        km: override ?? t.distanceKm, ratePerKm: t.ratePerKm, withDriver: t.withDriver,
        driverPerDay: t.driverPerDay, startMs: t.startedAtMs, endMs: t.endedAtMs,
      });
    }
    try {
      await fs.updateDoc(fs.doc(db, 'trips', id), update);
      toast('Trip saved');
    } catch (ex) { toast(friendlyError(ex), true); }
  });

  $('#t-delete').addEventListener('click', async () => {
    if (!window.confirm('Delete this trip and its GPS route? This cannot be undone.')) return;
    try {
      const chunks = await fs.getDocs(fs.collection(db, 'trips', id, 'chunks'));
      await Promise.all(chunks.docs.map((d) => fs.deleteDoc(d.ref)));
      await fs.deleteDoc(fs.doc(db, 'trips', id));
      closeDrawer();
      toast('Trip deleted');
    } catch (ex) { toast(friendlyError(ex), true); }
  });
}

function drawTripRoute(t) {
  if (!window.L) return;
  tripMap = L.map('trip-map');
  tiles().addTo(tripMap);
  tripMap.setView([14.1667, 75.0333], 12);
  const route = L.polyline([], { color: ROUTE_BLUE, weight: 5, opacity: 0.9 }).addTo(tripMap);
  const startMarker = L.circleMarker([0, 0], { radius: 7, color: '#fff', weight: 3, fillColor: '#2f9e62', fillOpacity: 1 });
  const endMarker = L.circleMarker([0, 0], { radius: 8, color: '#fff', weight: 3, fillColor: t.status === 'active' ? ROUTE_BLUE : '#c0392b', fillOpacity: 1 });
  let fitted = false;

  const q = fs.query(fs.collection(db, 'trips', t.id, 'chunks'), fs.orderBy('seq'));
  tripChunksUnsub = fs.onSnapshot(q, (snap) => {
    const pts = [];
    snap.docs.forEach((d) => (d.data().points || []).forEach((p) => pts.push([p.lat, p.lng])));
    $('#trip-points').textContent = pts.length ? `${pts.length} GPS points${t.status === 'active' ? ' · updates live' : ''}` : 'No GPS points uploaded yet.';
    if (!pts.length) return;
    route.setLatLngs(pts);
    startMarker.setLatLng(pts[0]).addTo(tripMap);
    endMarker.setLatLng(pts[pts.length - 1]).addTo(tripMap);
    if (!fitted) { tripMap.fitBounds(route.getBounds(), { padding: [30, 30], maxZoom: 16 }); fitted = true; }
  }, (err) => toast(friendlyError(err), true));
  setTimeout(() => tripMap && tripMap.invalidateSize(), 300);
}

// ---------- Vehicles & pricing ----------
$('#pricing-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await fs.setDoc(fs.doc(db, 'settings', 'pricing'), {
      driverPerDay: Math.max(0, Math.round(Number($('#p-driver').value) || 0)),
      maxDays: Math.max(1, Math.round(Number($('#p-maxdays').value) || 30)),
    }, { merge: true });
    toast('Pricing saved');
  } catch (ex) { toast(friendlyError(ex), true); }
});

let draftVehicle = null;
$('#add-vehicle').addEventListener('click', () => {
  draftVehicle = { id: '', name: '', category: '', plate: '', seats: '', perKm: { ac: 0, nonAc: 0 }, images: [], tagline: '', active: true, order: state.vehicles.length + 1 };
  renderVehicles();
  $('#vehicle-list .vehicle-card:last-child input')?.focus();
});

function vehicleCard(v, isNew) {
  const imgs = (v.images || []).map((src) => `<img src="../${esc(src)}" alt="" onerror="this.remove()">`).join('');
  return `
    <form class="panel vehicle-card" data-id="${esc(v.id)}" data-new="${isNew ? '1' : ''}">
      ${imgs ? `<div class="thumbs">${imgs}</div>` : ''}
      <div class="admin-form-grid">
        <div class="field full"><label>Name</label><input type="text" name="name" value="${esc(v.name)}" required maxlength="80"></div>
        <div class="field"><label>Category</label><input type="text" name="category" value="${esc(v.category)}" maxlength="40" placeholder="MPV, Tempo Traveller…"></div>
        <div class="field"><label>Number plate</label><input type="text" name="plate" value="${esc(v.plate)}" maxlength="20"></div>
        <div class="field"><label>Non-AC ₹ / km</label><input type="number" name="nonAc" value="${v.perKm?.nonAc ?? 0}" min="0" step="0.5" required></div>
        <div class="field"><label>AC ₹ / km</label><input type="number" name="ac" value="${v.perKm?.ac ?? 0}" min="0" step="0.5" required></div>
        <div class="field"><label>Seats</label><input type="text" name="seats" value="${esc(v.seats || '')}" maxlength="10" placeholder="7 + 1"></div>
        <div class="field"><label>Display order</label><input type="number" name="order" value="${v.order ?? 99}" min="0" step="1"></div>
        <div class="field full"><label>Tagline</label><input type="text" name="tagline" value="${esc(v.tagline)}" maxlength="120"></div>
        <div class="field full"><label>Photos (one path per line, e.g. assets/innova-1.jpg)</label><textarea name="images">${esc((v.images || []).join('\n'))}</textarea></div>
        <label class="check full"><input type="checkbox" name="active" ${v.active !== false ? 'checked' : ''}><span>Show on website and in the driver app</span></label>
        <div class="form-actions full">
          <button class="btn btn--forest btn--sm" type="submit">${isNew ? 'Add vehicle' : 'Save'}</button>
          ${isNew ? '<button class="btn btn--ghost btn--sm" type="button" data-cancel style="color:var(--forest)">Cancel</button>' : '<button class="btn btn--danger btn--sm" type="button" data-delete>Delete</button>'}
        </div>
      </div>
    </form>`;
}

function renderVehicles() {
  const list = $('#vehicle-list');
  let html = state.vehicles.map((v) => vehicleCard(v, false)).join('');
  if (draftVehicle) html += vehicleCard(draftVehicle, true);
  if (!state.vehicles.length && !draftVehicle) {
    html = `<div class="empty" style="grid-column:1/-1">
      No vehicles in the database yet. The website is showing data/cars.json for now.<br><br>
      <button class="btn btn--forest" type="button" id="import-vehicles">Import the website's vehicles</button></div>`;
  }
  list.innerHTML = html;
  $('#import-vehicles')?.addEventListener('click', importVehicles);
}

$('#vehicle-list').addEventListener('click', async (e) => {
  const card = e.target.closest('.vehicle-card');
  if (!card) return;
  if (e.target.closest('[data-cancel]')) { draftVehicle = null; renderVehicles(); }
  if (e.target.closest('[data-delete]')) {
    const v = state.vehicles.find((x) => x.id === card.dataset.id);
    if (!window.confirm(`Delete ${v ? v.name : 'this vehicle'}? Past trips keep their details.`)) return;
    try { await fs.deleteDoc(fs.doc(db, 'vehicles', card.dataset.id)); toast('Vehicle deleted'); } catch (ex) { toast(friendlyError(ex), true); }
  }
});

$('#vehicle-list').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const val = (n) => f.elements[n].value.trim();
  const data = {
    name: val('name'),
    category: val('category'),
    plate: val('plate').toUpperCase(),
    seats: val('seats') || null,
    perKm: { nonAc: Number(val('nonAc')) || 0, ac: Number(val('ac')) || 0 },
    order: Number(val('order')) || 0,
    tagline: val('tagline'),
    images: val('images').split('\n').map((s) => s.trim()).filter(Boolean),
    active: f.elements.active.checked,
  };
  if (!data.name) { toast('Enter a vehicle name.', true); return; }
  try {
    let id = f.dataset.id;
    if (f.dataset.new) {
      id = slug(`${data.name}-${data.plate}`);
      if (state.vehicles.some((v) => v.id === id)) { toast('A vehicle with this name and plate already exists.', true); return; }
    }
    await fs.setDoc(fs.doc(db, 'vehicles', id), data, { merge: true });
    if (f.dataset.new) draftVehicle = null;
    toast('Vehicle saved');
  } catch (ex) { toast(friendlyError(ex), true); }
});

async function importVehicles() {
  try {
    const data = await (await fetch('../data/cars.json')).json();
    await Promise.all(data.cars.map((c, i) => fs.setDoc(fs.doc(db, 'vehicles', c.id), {
      name: c.name, category: c.category || '', plate: c.plate || '', seats: c.seats || null,
      perKm: c.perKm, images: c.images || [], tagline: c.tagline || '', active: true, order: i + 1,
    })));
    await fs.setDoc(fs.doc(db, 'settings', 'pricing'), { driverPerDay: data.driverPerDay ?? 800, maxDays: data.maxDays ?? 30 }, { merge: true });
    toast(`Imported ${data.cars.length} vehicles`);
  } catch (ex) { toast(friendlyError(ex), true); }
}

// ---------- Drivers ----------
function renderDrivers() {
  const list = state.users.filter((u) => u.role === 'driver' || u.role === 'admin');
  $('#driver-list').innerHTML = list.length ? list.map((u) => {
    const trips = state.trips.filter((t) => t.driverUid === u.uid).length;
    const isMe = me && u.uid === me.uid;
    return `
      <div class="row" style="cursor:default" data-uid="${esc(u.uid)}">
        <div class="row-main">
          <strong>${esc(u.name || u.email)} ${u.role === 'admin' ? '<span class="status">Admin</span>' : ''}</strong>
          <span>${esc(u.phone || '')} · ${esc(u.email || '')}${u.role === 'driver' ? ` · ${trips} ${trips === 1 ? 'trip' : 'trips'}` : ''}</span>
        </div>
        <div class="row-side" style="grid-auto-flow:column;align-items:center;gap:10px">
          ${u.role === 'driver' ? `
            <span class="status status--${u.active ? 'completed' : 'cancelled'}">${u.active ? 'Active' : 'Disabled'}</span>
            <button class="btn btn--ghost btn--sm" style="color:var(--forest)" type="button" data-toggle>${u.active ? 'Disable' : 'Enable'}</button>` : ''}
          ${u.email && !isMe ? '<button class="btn btn--ghost btn--sm" style="color:var(--forest)" type="button" data-reset>Reset password</button>' : ''}
        </div>
      </div>`;
  }).join('') : '<div class="empty">No drivers yet. Add one above.</div>';
}

$('#driver-list').addEventListener('click', async (e) => {
  const row = e.target.closest('[data-uid]');
  if (!row) return;
  const u = state.users.find((x) => x.uid === row.dataset.uid);
  if (!u) return;
  try {
    if (e.target.closest('[data-toggle]')) {
      await fs.updateDoc(fs.doc(db, 'users', u.uid), { active: !u.active });
      toast(u.active ? `${u.name} can no longer sign in to the app` : `${u.name} is active again`);
    }
    if (e.target.closest('[data-reset]')) {
      await authMod.sendPasswordResetEmail(auth, u.email);
      toast(`Password reset email sent to ${u.email}`);
    }
  } catch (ex) { toast(friendlyError(ex), true); }
});

// Creating a login with the normal auth instance would sign the admin out,
// so new accounts are made through a second, temporary Firebase app.
async function createDriverAccount(email, password) {
  const name = 'driver-creator';
  const secondary = appMod.getApps().find((a) => a.name === name) || appMod.initializeApp(window.IBBANI_FIREBASE, name);
  const secAuth = authMod.getAuth(secondary);
  const cred = await authMod.createUserWithEmailAndPassword(secAuth, email, password);
  await authMod.signOut(secAuth);
  return cred.user.uid;
}

$('#driver-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#d-name').value.trim();
  const phone = $('#d-phone').value.trim();
  const email = $('#d-email').value.trim().toLowerCase();
  const password = $('#d-password').value;
  if (name.length < 2 || phone.length < 10 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 6) {
    toast('Fill in name, a 10-digit mobile, a valid email and a password of at least 6 characters.', true);
    return;
  }
  const btn = $('#driver-btn');
  btn.disabled = true;
  try {
    const uid = await createDriverAccount(email, password);
    await fs.setDoc(fs.doc(db, 'users', uid), { role: 'driver', name, phone, email, active: true, createdAt: fs.serverTimestamp() });
    e.target.reset();
    toast(`${name} can now sign in to the driver app`);
  } catch (ex) {
    toast(friendlyError(ex), true);
  } finally {
    btn.disabled = false;
  }
});

// ---------- Drawer ----------
let drawerKind = null;
let drawerId = null;

function openDrawer(kind, id, html) {
  cleanupDrawerMaps();
  drawerKind = kind;
  drawerId = id;
  $('#drawer-body').innerHTML = html;
  $('#drawer').classList.add('is-open');
  $('#drawer').setAttribute('aria-hidden', 'false');
  $('#drawer-backdrop').hidden = false;
}

// Re-render the open drawer when its data changes, unless the admin is typing in it.
function refreshDrawer(kind) {
  if (drawerKind !== kind || !drawerId) return;
  if ($('#drawer').contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
  const scroll = $('#drawer').scrollTop;
  if (kind === 'booking') openBooking(drawerId);
  if (kind === 'trip') openTrip(drawerId);
  $('#drawer').scrollTop = scroll;
}

function cleanupDrawerMaps() {
  if (tripChunksUnsub) { tripChunksUnsub(); tripChunksUnsub = null; }
  if (tripMap) { tripMap.remove(); tripMap = null; }
}

function closeDrawer() {
  cleanupDrawerMaps();
  drawerKind = null;
  drawerId = null;
  $('#drawer').classList.remove('is-open');
  $('#drawer').setAttribute('aria-hidden', 'true');
  $('#drawer-backdrop').hidden = true;
}

$('#drawer-close').addEventListener('click', closeDrawer);
$('#drawer-backdrop').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

boot().catch((err) => showLogin(friendlyError(err)));
