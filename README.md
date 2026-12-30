# Yuevaan POS

Point of sale and business management for shops, restaurants, pharmacies, clinics, salons, repair centres and hotels in Bhutan. An Express server keeps every record in one SQLite database; the screens run in the browser.

## Start

Node 20 or newer.

```
npm install
npm start
```

Open http://localhost:4000 and register a business. To try it with practice data, run `npm run demo` first: it adds one practice business of each type and prints their sign-in details once.

| Command | What it does |
|---|---|
| `npm start` | Starts the server |
| `npm test` | Runs the automated tests on a temporary database |
| `npm run admin` | Creates a platform administrator (approves subscriptions, manages plans) or resets the password |
| `npm run backup` | Saves and checks a copy of the database. The server also does this at start and every 6 hours, keeping 28 |
| `npm run restore -- <file>` | Puts a copy back. Stop the server first; the current database is kept beside it |
| `npm run demo` | Adds practice businesses |
| `npm run build` | Minified browser files in `dist/` |

## Settings (environment variables)

| Name | Default | Use |
|---|---|---|
| `PORT` | `4000` | |
| `HOST` | `127.0.0.1` | `0.0.0.0` lets other tills on the network connect |
| `POS_DB` | `server-data/pos.db` | Database file |
| `POS_BACKUPS` | `backups` beside the database | Put this on another disk |
| `POS_HTTPS` | off | `1` when served over HTTPS (secure cookies) |
| `POS_PROXY` | off | `1` behind a reverse proxy |

Before real use on a network or the internet: serve it over HTTPS through a reverse proxy, set `POS_HTTPS=1` and `POS_PROXY=1`, and copy the backups to another machine.

## Where things are

| Path | What it is |
|---|---|
| `server/migrations/` | Database tables. Add a new numbered file for a change; never edit one that has run |
| `server/routes/` | API under `/api/v1`, one file per area |
| `server/services/` | Stock, sales and payments. All stock and money changes go through here |
| `shared/catalog.js` | Business types, screens, roles and permissions |
| `shared/pricing.js` | Price, discount and GST sums, used by both the server and the till |
| `app.html`, `script.js`, `js/`, `style.css` | The screens |
| `tests/` | Automated tests |
| `index.html`, `bg.js` | The earlier landing page, at `/index.html` |
| `server.js`, `data/` | The earlier demo API (`npm run start:api`, port 3000). The app no longer uses it |

## Rules the server enforces

* The browser says what was picked; the server works out prices, GST and discounts. If a price changed, the sale is refused until the cashier sees the new total.
* A sale, its payments and its stock changes are saved together or not at all. Repeating a checkout after a lost connection returns the first sale.
* Stock can't go below zero, and expired batches can't be sold.
* Every query is limited to the signed-in person's business, and to their branch where records are kept per branch.
* Patient records need their own permission, and every record opened is logged.
* Money is stored in whole chhertum. Dates use Bhutan time.

## Payments

mBoB, mPay, other wallets, bank transfers and cards are recorded by hand and marked "Unchecked" until someone in the business confirms the money arrived (Payments > To check). There is no live connection to any bank. Adding one needs a merchant agreement and API credentials from the provider, and code for that provider in `server/services/payments.js`.

## GST

New businesses with a GST number start with a 5% standard and a 0% rate, dated 2026-01-01. Check the rates, the registration threshold and the invoice rules with the Department of Revenue and Customs, then set them in Settings.

## Moving from the old version

The old version kept records in the browser. Download a backup there, then use Settings > Backup > "Bring in a backup from the old version". It adds products, customers and suppliers. Old sales, staff and unpaid customer balances are not brought in.

## Registration map

The registration form has a location picker (Leaflet + OpenStreetMap, loaded on demand): search a place, tap the map, drag the pin, or use your current location. The address field fills in automatically and the pin is saved as `business.location = {lat, lng}`. Offline, the map is replaced by a note and the address can be typed.
