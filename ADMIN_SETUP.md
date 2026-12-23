# Ibbani Travels — admin panel & driver app setup

The website, the admin panel (`docs/admin/`) and the **Ibbani Driver** Android app share one free Firebase project.
Do these steps once.

> **Status (23 Dec 2026):** steps 1–3 and the Firebase part of step 4 are done for project **`ibbani-travels`**
> (database in asia-south1, rules published, email login on, web config in `firebase-config.js`,
> vehicles imported, admin account created, `app/google-services.json` downloaded).
> `firebase.json` / `.firebaserc` let you re-publish rules with `firebase deploy --only firestore:rules`.
> Remaining: build the Android app in Android Studio.

## 1. Create the Firebase project
1. Go to https://console.firebase.google.com → **Create a project** → name it `ibbani-travels` (Google Analytics: off).
2. **Build → Firestore Database → Create database** → location **asia-south1 (Mumbai)** → *Start in production mode*.
3. **Firestore → Rules**: replace everything with the contents of [`firestore.rules`](firestore.rules) → **Publish**.
4. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable**.

## 2. Connect the website and admin panel
1. **Project settings (gear) → General → Your apps → Web (`</>`)** → nickname `website` → Register.
2. Copy the `firebaseConfig` values into [`docs/js/firebase-config.js`](docs/js/firebase-config.js)
   (replace `window.IBBANI_FIREBASE = null;` with the filled-in object shown in that file).
3. **Authentication → Settings → Authorized domains**: add the domain the site is served from
   (e.g. `yourname.github.io`; `localhost` is already there).

## 3. Make yourself the admin
1. **Authentication → Users → Add user**: your email + a strong password. Copy the **User UID** shown.
2. **Firestore → Start collection** `users` → Document ID = that UID → fields:
   - `role` (string) = `admin`
   - `name` (string) = your name
   - `email` (string) = your email
   - `active` (boolean) = `true`
3. Open `/admin/` on the site (locally: http://localhost:8000/admin/) and sign in.
4. **Vehicles & rates → Import the website's vehicles** (copies `docs/data/cars.json` into the database).
   From then on, rates edited in the admin panel show on the website.
5. **Drivers → Add a driver** for each driver (email + password they will use in the app).

## 4. Connect the Android app
1. **Project settings → Your apps → Add app → Android** → package name **`com.ibbanitravels.driver`** → Register.
2. Download **`google-services.json`** and put it in the `app/` folder (it is git-ignored).
3. Open the project in Android Studio → Run on a phone, or **Build → Generate App Bundles or APKs → Build APK(s)**
   and install the APK on each driver's phone.
4. On each phone: allow Location and Notifications when asked, and set
   *Settings → Apps → Ibbani Driver → Battery* to **Unrestricted** so tracking never stops with the screen off.

## How it fits together
| Who | Where | What |
| --- | --- | --- |
| Customer | Website → Book | Booking saved to `bookings` + sent on WhatsApp |
| Office | `/admin/` → Bookings | Confirm, assign a driver (driver sees it in the app, without Aadhaar/licence) |
| Driver | App → Start trip | GPS route recorded in `trips/{id}/chunks`, live on the admin Trips map |
| Driver | App → End trip | Bill = km × rate (+ driver ₹/day × days), WhatsApp bill to customer |
| Office | `/admin/` → Trips | See the blue route, override km with the odometer, mark paid |

Free-tier limits (Spark plan): 50,000 reads and 20,000 writes per day. A trip writes about 2 documents per 30 seconds,
so roughly 30 hours of driving per day fits comfortably.
