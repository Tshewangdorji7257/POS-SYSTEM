# Yuevaan POS

A point-of-sale and GST platform for grocery stores and restaurants, with a marketing landing page and a small Express back-end.

| File | What it is |
|---|---|
| `index.html` + `bg.js` | Landing page; `bg.js` is the animated WebGL2 hero background |
| `app.html` + `script.js` + `style.css` | The POS application |
| `server.js` + `data/*.json` | Express back-end (customers and kitchen orders) |
| `build.js` | Minifies the UI into `dist/` with esbuild |

## Install (once)

```
npm install
```

## Build the UI

```
npm run build && python -m http.server 8000 --directory dist
```

Then open http://localhost:8000 (landing page) or http://localhost:8000/app.html (the POS).

## Start the back-end

In a second terminal:

```
npm run start:api
```

The API runs on http://localhost:3000.

| Method | Path | Returns |
|---|---|---|
| GET | `/api/health` | `{ "status": "ok" }` |
| GET | `/api/customers` | `data/customers.json` |
| GET | `/api/orders` | `data/orders.json` |
| POST | `/api/orders` | echoes the posted order and appends it to `data/orders.json` |

## How the UI and back-end work together

* The POS **never waits for the back-end**. It runs fully from the browser's storage, and the "Waiting for back-end service…" overlay has been removed.
* The API is contacted quietly in the background, and only when it can exist (the page is on `localhost`, or `window.API_BASE` is set before `script.js`). If it is down, nothing is shown and the check retries every 15 seconds.
* When reachable, customers and kitchen orders from `/api/customers` and `/api/orders` are merged into the matching business (rows carry a `"business"` field with the business name). New kitchen orders are also posted to `POST /api/orders`.

## Signing in

* **Company login** uses the **business email or Business ID** (not the company name) plus the password. **Continue** signs you straight in to the company dashboard as the administrator. "Staff member? Sign in with your employee ID" opens the employee sign-in instead.
* Demo logins (password `1234`): `pemastore.bt@gmail.com`, `norbugeneralstore.bt@gmail.com`, `testrestaurant.bt@gmail.com`, `menjongkitchen.bt@gmail.com`.
* Default layout: **grid** for Restaurant & Café, **table** for Grocery / General store (Products and POS). The toggle button still switches either way.

## Registration map

The registration form has a location picker (Leaflet + OpenStreetMap, loaded on demand): search a place, tap the map, drag the pin, or use your current location. The address field fills in automatically and the pin is saved as `business.location = {lat, lng}`. Offline, the map is replaced by a note and the address can be typed.

## Branches

The head-office administrator gets a **Branches** screen and an outlet switcher in the top bar:

* Add a branch: it gets its own Business ID (`<HQ id>-B01`), stock, sales and staff, and is covered by the head office's subscription. A branch manager can sign in directly with the branch's Business ID.
* Compare outlets: sales today / this month, invoices, expenses, low stock and stock value for all outlets, with company totals.
* Transfer stock between outlets (updates both stock levels and inventory movements, kept in a transfer history).
* Sync catalogue: push new products and name/price/category changes from head office to every branch without touching branch stock.
* Edit, deactivate or reactivate a branch.

## Interface

* `style.css` starts with the design tokens (colours, radii, shadows, fonts). Change `--brand` to re-colour the app.
* Icons are inline SVGs in the `ICONS` map in `script.js`; `icon('name')` draws one.
* **POS:** one box searches and scans. Tap a payment method to cover the full bill; to split, lower that amount and tap another method.
* **Deleting a product** that has sales or stock history archives it (restore it from Products > Archived). Unused products are removed.
* **Log out** returns to the app's sign-in screen.

## Notes

* The UI and API run on different ports, so the API sends CORS headers.
* On a hosted HTTPS site the app simply stays offline-first unless you set `window.API_BASE` to an HTTPS API.
