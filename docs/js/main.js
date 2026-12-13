// Ibbani Travels — shared site behaviour
(function () {
  'use strict';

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

  // Media block with graceful fallback when a photo is missing.
  function carMedia(car, extra) {
    const img = car.image ? `<img src="${encodeURI(car.image)}" alt="${escapeHtml(car.name)}" loading="lazy" onerror="this.remove()">` : '';
    return `<div class="car-media">${extra || ''}${CAR_SILHOUETTE}${img}</div>`;
  }

  function carCard(car) {
    const fuelIcon = car.fuel === 'Electric' ? ICONS.bolt : ICONS.fuel;
    return `
      <article class="car-card reveal">
        ${carMedia(car, `<span class="car-badge">${escapeHtml(car.category)}</span>`)}
        <div class="car-body">
          <h3>${escapeHtml(car.name)}</h3>
          <p class="car-tagline">${escapeHtml(car.tagline)}</p>
          <div class="car-specs">
            <span>${ICONS.seats}${car.seats} seats</span>
            <span>${ICONS.gear}${escapeHtml(car.transmission)}</span>
            <span>${fuelIcon}${escapeHtml(car.fuel)}</span>
          </div>
          <div class="car-foot">
            <div class="price">${inr.format(car.pricePerDay)} <small>/ day</small></div>
            <a class="btn btn--forest" href="form.html?car=${encodeURIComponent(car.id)}">Book now</a>
          </div>
        </div>
      </article>`;
  }

  let fleetPromise;
  function loadFleet() {
    if (!fleetPromise) {
      fleetPromise = fetch('data/cars.json').then((r) => {
        if (!r.ok) throw new Error('Could not load fleet');
        return r.json();
      });
    }
    return fleetPromise;
  }

  // Today's date (local) as YYYY-MM-DD for date inputs.
  function isoDate(d) {
    const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return z.toISOString().slice(0, 10);
  }

  window.Ibbani = { inr, escapeHtml, carCard, carMedia, loadFleet, observeReveals, isoDate, ICONS };
})();
