// Server-side booking + Razorpay logic.
// Shared by the local dev server (server.js) and the Netlify functions.
// The price is ALWAYS computed here from docs/data/cars.json — never trusted from the browser.

const crypto = require('crypto');
const fleet = require('../docs/data/cars.json');

const RAZORPAY_API = 'https://api.razorpay.com/v1';
const DAY_MS = 24 * 60 * 60 * 1000;

function json(status, body) {
  return { status, body };
}

function getKeys() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return { keyId, keySecret };
}

// "Today" in India (IST, UTC+5:30) as YYYY-MM-DD.
function todayIST() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const check = new Date(t);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return t;
}

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

// Validates a booking request and returns the authoritative quote.
function quote(input) {
  const car = fleet.cars.find((c) => c.id === input.carId);
  if (!car) return { error: 'Please choose a car.' };

  const location = fleet.locations.find((l) => l.id === input.location);
  if (!location) return { error: 'Please choose a pickup location.' };

  const pickup = parseDate(input.pickup);
  const ret = parseDate(input.return);
  if (pickup === null || ret === null) return { error: 'Please choose valid pickup and return dates.' };
  if (pickup < parseDate(todayIST())) return { error: 'Pickup date cannot be in the past.' };

  const days = Math.round((ret - pickup) / DAY_MS);
  if (days < 1) return { error: 'Return date must be after the pickup date.' };
  if (days > fleet.maxDays) return { error: `Online bookings are limited to ${fleet.maxDays} days. Please call us for longer rentals.` };

  const withDriver = input.withDriver === true;
  const dailyRate = car.pricePerDay + (withDriver ? fleet.driverPerDay : 0);
  const total = dailyRate * days;

  return { car, location, days, withDriver, dailyRate, total };
}

async function createOrder(input) {
  if (!input || typeof input !== 'object') return json(400, { error: 'Invalid request.' });

  const name = clean(input.name, 80);
  const email = clean(input.email, 120);
  const phone = clean(input.phone, 20);
  if (name.length < 2) return json(400, { error: 'Please enter your full name.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: 'Please enter a valid email address.' });
  if (!/^\+?[0-9\s-]{10,16}$/.test(phone)) return json(400, { error: 'Please enter a valid phone number.' });

  const q = quote(input);
  if (q.error) return json(400, { error: q.error });

  const keys = getKeys();
  if (!keys) {
    return json(503, {
      error: 'Online payments are not set up yet. Please call +91 96114 15368 to book.',
      code: 'PAYMENTS_NOT_CONFIGURED',
    });
  }

  const receipt = `ibn_${Date.now().toString(36)}`;
  const res = await fetch(`${RAZORPAY_API}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Basic ' + Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64'),
    },
    body: JSON.stringify({
      amount: q.total * 100, // paise
      currency: fleet.currency,
      receipt,
      // Notes show up on the order in your Razorpay dashboard — this is your booking record.
      notes: {
        car: q.car.name,
        pickup: input.pickup,
        return: input.return,
        days: String(q.days),
        location: q.location.name,
        driver: q.withDriver ? 'Yes' : 'No',
        customer: name,
        phone,
        email,
        requests: clean(input.requests, 250),
      },
    }),
  });

  const order = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('Razorpay order creation failed:', res.status, order);
    return json(502, { error: 'Could not start the payment. Please try again in a moment.' });
  }

  return json(200, {
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
    keyId: keys.keyId,
    summary: {
      car: q.car.name,
      days: q.days,
      dailyRate: q.dailyRate,
      total: q.total,
      location: q.location.name,
      withDriver: q.withDriver,
    },
  });
}

function verifyPayment(input) {
  const keys = getKeys();
  if (!keys) return json(503, { error: 'Online payments are not set up yet.' });

  const orderId = clean(input && input.razorpay_order_id, 64);
  const paymentId = clean(input && input.razorpay_payment_id, 64);
  const signature = clean(input && input.razorpay_signature, 128);
  if (!orderId || !paymentId || !signature) return json(400, { error: 'Missing payment details.' });

  const expected = crypto.createHmac('sha256', keys.keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  const valid = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!valid) return json(400, { verified: false, error: 'Payment could not be verified.' });
  return json(200, { verified: true, paymentId, orderId });
}

module.exports = { createOrder, verifyPayment, quote };
