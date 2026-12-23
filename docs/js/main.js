// Ibbani Travels — shared site behaviour
(function () {
  'use strict';

  const SCRIPT_URL = (document.currentScript && document.currentScript.src) || location.href;
  const dbModule = () => import(new URL('db.js', SCRIPT_URL).href);

  // ----- Header: shadow on scroll + mobile menu -----
  const header = document.querySelector('.site-header');
  const nav = document.getElementById('site-nav');
  const menuBtn = document.querySelector('.menu-btn');

  const onScroll = () => header && header.classList.toggle('is-scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const ICON_MENU = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';

  function setMenu(open) {
    if (!nav || !menuBtn) return;
    nav.classList.toggle('is-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.innerHTML = open ? ICON_CLOSE : ICON_MENU;
  }
  if (menuBtn) {
    menuBtn.innerHTML = ICON_MENU;
    menuBtn.addEventListener('click', (e) => { e.stopPropagation(); setMenu(!nav.classList.contains('is-open')); });
    document.addEventListener('click', (e) => { if (!nav.contains(e.target)) setMenu(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
    window.addEventListener('resize', () => { if (window.innerWidth > 960) setMenu(false); });
  }

  // ----- Reveal on scroll -----
  function observeReveals(root) {
    const els = (root || document).querySelectorAll('.reveal:not(.is-visible)');
    if (!('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('is-visible')); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) { entry.target.classList.add('is-visible'); io.unobserve(entry.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    els.forEach((el) => io.observe(el));
  }
  observeReveals();

  document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });

  // ----- Helpers shared by pages -----
  const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const ICONS = {
    seats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="7" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="6" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="12" cy="18" r="2"/><path d="M5 8v8M12 8v8M19 8v4H5"/></svg>',
    fuel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10"/><path d="M14 8h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V9l-3-3"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
  };

  const CAR_SILHOUETTE = '<svg class="car-silhouette" viewBox="0 0 120 48" fill="currentColor" aria-hidden="true"><path d="M8 36c-3 0-5-2-5-5v-5c0-3 2-5 5-6l14-3 14-10c3-2 6-3 10-3h26c4 0 7 1 10 4l11 10 12 3c4 1 7 4 7 8v5c0 3-2 5-5 5h-6a11 11 0 0 0-22 0H38a11 11 0 0 0-22 0zm40-25-11 8h30V8H52c-1 0-3 1-4 3zm25-3v11h27l-9-8c-2-2-4-3-6-3z"/><circle cx="27" cy="38" r="8"/><circle cx="93" cy="38" r="8"/></svg>';

  const ICON_SNOW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M4.9 7l14.2 10M4.9 17 19.1 7M9 4l3 3 3-3M9 20l3-3 3 3"/></svg>';
  const ICON_PLATE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="7" width="19" height="10" rx="2"/><path d="M6.5 12h3M12 12h5.5"/></svg>';

  function carImages(car) {
    return car.images && car.images.length ? car.images : car.image ? [car.image] : [];
  }

  // Lowest per-km rate (used for sorting and "from" prices).
  function fromRate(car) {
    return car.perKm ? Math.min(car.perKm.nonAc, car.perKm.ac) : 0;
  }

  // Media block with graceful fallback when a photo is missing, plus dots to flip between photos.
  function carMedia(car, extra) {
    const images = carImages(car);
    const img = images.length ? `<img src="${encodeURI(images[0])}" alt="${escapeHtml(car.name)}" loading="lazy" onerror="this.remove()">` : '';
    const dots = images.length > 1
      ? `<div class="media-dots">${images.map((src, i) => `<button type="button" data-src="${encodeURI(src)}" aria-label="Photo ${i + 1} of ${images.length}" aria-pressed="${i === 0}"></button>`).join('')}</div>`
      : '';
    return `<div class="car-media">${extra || ''}${CAR_SILHOUETTE}${img}${dots}</div>`;
  }

  document.addEventListener('click', (e) => {
    const dot = e.target.closest('.media-dots button');
    if (!dot) return;
    e.preventDefault();
    const media = dot.closest('.car-media');
    const img = media.querySelector('img');
    if (img) img.src = dot.dataset.src;
    media.querySelectorAll('.media-dots button').forEach((b) => b.setAttribute('aria-pressed', String(b === dot)));
  });

  function carCard(car) {
    const seats = car.seats ? `<span>${ICONS.seats}${escapeHtml(car.seats)} seats</span>` : '';
    return `
      <article class="car-card reveal">
        ${carMedia(car, `<span class="car-badge">${escapeHtml(car.category)}</span>`)}
        <div class="car-body">
          <h3>${escapeHtml(car.name)}</h3>
          <p class="car-tagline">${escapeHtml(car.tagline)}</p>
          <div class="car-specs">
            ${seats}
            <span>${ICON_SNOW}AC / Non-AC</span>
            <span>${ICON_PLATE}${escapeHtml(car.plate)}</span>
          </div>
          <div class="rate-table" aria-label="Per-km rates">
            <div><small>Non-AC</small><strong>${inr.format(car.perKm.nonAc)}</strong><small>/ km</small></div>
            <div><small>AC</small><strong>${inr.format(car.perKm.ac)}</strong><small>/ km</small></div>
          </div>
          <div class="car-foot">
            <span class="car-foot-note">Billed per km after the trip</span>
            <a class="btn btn--forest" href="form.html?car=${encodeURIComponent(car.id)}">Book now</a>
          </div>
        </div>
      </article>`;
  }

  // Fleet: from Firebase when configured (editable in the admin panel), else data/cars.json.
  function loadJsonFleet() {
    return fetch(new URL('../data/cars.json', SCRIPT_URL).href).then((r) => {
      if (!r.ok) throw new Error('Could not load fleet');
      return r.json();
    });
  }

  async function loadFirebaseFleet() {
    const { getDb } = await dbModule();
    const { fs, db } = await getDb();
    const [vehicles, pricing] = await Promise.all([
      fs.getDocs(fs.collection(db, 'vehicles')),
      fs.getDoc(fs.doc(db, 'settings', 'pricing')),
    ]);
    const cars = vehicles.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((c) => c.active !== false && c.perKm)
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
    if (!cars.length) throw new Error('No vehicles in Firebase yet');
    const p = pricing.exists() ? pricing.data() : {};
    return { currency: 'INR', driverPerDay: p.driverPerDay ?? 800, maxDays: p.maxDays ?? 30, cars };
  }

  let fleetPromise;
  function loadFleet() {
    if (!fleetPromise) {
      fleetPromise = window.IBBANI_FIREBASE
        ? loadFirebaseFleet().catch((err) => { console.warn('Using data/cars.json:', err.message); return loadJsonFleet(); })
        : loadJsonFleet();
    }
    return fleetPromise;
  }

  // Saves a website booking to Firebase (no-op when Firebase is not configured).
  async function saveBooking(data) {
    if (!window.IBBANI_FIREBASE) return null;
    const { getDb } = await dbModule();
    const { fs, db } = await getDb();
    const ref = await fs.addDoc(fs.collection(db, 'bookings'), { ...data, status: 'new', createdAt: fs.serverTimestamp() });
    return ref.id;
  }

  // Today's date (local) as YYYY-MM-DD for date inputs.
  function isoDate(d) {
    const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return z.toISOString().slice(0, 10);
  }

  window.Ibbani = { inr, escapeHtml, carCard, carMedia, fromRate, loadFleet, saveBooking, observeReveals, isoDate, ICONS };
})();
