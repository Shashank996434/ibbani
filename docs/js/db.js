// Firebase loader shared by the website and the admin panel (ES module).
const VERSION = '13.5.1';
const BASE = `https://www.gstatic.com/firebasejs/${VERSION}`;

let ready = null;

// Local test mode: on localhost, open any page with ?emu=1 to use the Firebase emulators
// (firebase emulators:start) instead of the real database. ?emu=0 switches back.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const emuParam = new URLSearchParams(location.search).get('emu');
if (LOCAL && emuParam === '1') sessionStorage.setItem('ibbani-emu', '1');
if (emuParam === '0') sessionStorage.removeItem('ibbani-emu');
export const EMU = LOCAL && sessionStorage.getItem('ibbani-emu') === '1';
if (EMU) {
  window.IBBANI_FIREBASE = { apiKey: 'demo-key', authDomain: 'demo-ibbani.firebaseapp.com', projectId: 'demo-ibbani', appId: 'demo' };
  const badge = () => {
    const b = document.createElement('div');
    b.textContent = 'TEST MODE · local emulator data';
    b.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9999;background:#b3261e;color:#fff;font:700 12px system-ui;padding:6px 10px;border-radius:8px';
    document.body.appendChild(b);
  };
  document.body ? badge() : addEventListener('DOMContentLoaded', badge);
}

export function firebaseConfigured() {
  return !!(window.IBBANI_FIREBASE && window.IBBANI_FIREBASE.apiKey);
}

// Resolves to { app, db, fs, appMod } — fs is the Firestore module, appMod the app module.
export function getDb() {
  if (!firebaseConfigured()) return Promise.reject(new Error('Firebase is not configured (docs/js/firebase-config.js).'));
  if (!ready) {
    ready = (async () => {
      const [appMod, fs] = await Promise.all([import(`${BASE}/firebase-app.js`), import(`${BASE}/firebase-firestore.js`)]);
      const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(window.IBBANI_FIREBASE);
      const db = fs.getFirestore(app);
      if (EMU) fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
      return { app, appMod, fs, db };
    })();
  }
  return ready;
}

export async function loadAuth() {
  const mod = await import(`${BASE}/firebase-auth.js`);
  if (!EMU) return mod;
  const connected = new WeakSet();
  return { ...mod, getAuth(a) {
    const auth = mod.getAuth(a);
    if (!connected.has(auth)) { mod.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connected.add(auth); }
    return auth;
  } };
}

// Billing shared by the admin panel (the driver app uses the same formula).
// km × rate (rounded to rupees) + driver charge × calendar days (inclusive, India time).
export function computeBill({ km, ratePerKm, withDriver, driverPerDay, startMs, endMs }) {
  const kmRounded = Math.round((km || 0) * 10) / 10;
  const kmCharge = Math.round(kmRounded * (ratePerKm || 0));
  const days = startMs && endMs ? calendarDaysIST(startMs, endMs) : 1;
  const driverCharge = withDriver ? (driverPerDay || 0) * days : 0;
  return { km: kmRounded, kmCharge, days, driverCharge, total: kmCharge + driverCharge };
}

export function calendarDaysIST(startMs, endMs) {
  const IST = 5.5 * 3600000;
  const day = (ms) => Math.floor((ms + IST) / 86400000);
  return Math.max(1, day(endMs) - day(startMs) + 1);
}
