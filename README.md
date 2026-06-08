# BikeParts Storage

Small Windows desktop app for managing bike-parts inventory, purchases, and sales — runs on **one PC** with logins for a few users (admin / staff).

Stack: **Electron + React (Vite) + SQLite (better-sqlite3) + Express**, all in one process. The API only listens on `127.0.0.1` — it never goes on the network.

## Features

- **Login** — username + password, scrypt-hashed in SQLite. Two roles: `admin` and `staff`.
  - Default seed account: `admin` / `admin` — change it right after first sign-in.
- **Parts** — master list (SKU, name, **Lao name**, **picture**, category, unit, min stock) with on-hand stock.
- **Stock movements** — manual IN / OUT / ADJUST with audit trail (who, when).
- **Purchases (Buy)** — multi-line entry; each line auto-adds to stock; **printable** document.
- **Sales (Sell)** — multi-line entry; auto-removes stock and blocks oversell; **printable receipt**.
- **Dashboard** — counts, low-stock list, month-to-date purchase/sale totals, **one-click backup** (admin).
- **Users** (admin only) — add/disable/delete users, reset passwords.

All money is shown in **Lao Kip (₭)** with thousand separators and no decimals.

Roles:
| Action                       | admin | staff |
|------------------------------|:-----:|:-----:|
| Browse, search, view docs    |  yes  |  yes  |
| Create parts / movements     |  yes  |  yes  |
| Create purchases / sales     |  yes  |  yes  |
| Delete parts / purchases / sales | yes | no |
| Manage users                 |  yes  |  no   |

Stock on hand is computed as the signed sum of all `stock_movements` rows, so deleting a purchase or sale reverses its stock effect automatically.

## First-time setup

Open PowerShell in this folder and run:

```powershell
npm install
```

`better-sqlite3` is a native module. If install fails, install **Desktop development with C++** from Visual Studio Build Tools, then re-run `npm install`.

## Run in dev mode

```powershell
npm run dev
```

Sign in with `admin` / `admin`, then go to **Users** → edit the admin user → set a new password.

## Build the installer

```powershell
npm run build
```

Produces a Windows installer (NSIS) in `dist/`. Double-click to install. The app runs from the Start menu like any normal Windows app.

## Where data lives

`%APPDATA%\BikeParts Storage\data\bikeparts.db`

Alongside it:
- `data\images\` — part pictures
- `data\backups\` — copies made by the **Backup now** button (Dashboard, admin)

Back up the `data` folder regularly — `bikeparts.db` is the entire database (users + parts + movements + purchases + sales) and `images` holds the pictures.

## Project layout

```
electron/
  main.js        Electron entry; starts the local Express API on 127.0.0.1:4317
  preload.js     IPC bridge
  server.js      REST endpoints + auth
  db.js          SQLite schema, scrypt password hashing, seed admin
renderer/
  src/pages/     Login, Dashboard, Parts, Movements, Purchases, Sales, Users, ChangePassword
  src/api.js     Fetch wrapper, stores token in localStorage
```

## API quick reference

All `/api/*` routes except `/api/auth/login` require `Authorization: Bearer <token>`.

```
POST   /api/auth/login              {username, password} -> {token, user}
POST   /api/auth/logout
GET    /api/auth/me
POST   /api/auth/change-password    {old_password, new_password}

GET    /api/users                   admin only
POST   /api/users                   admin only — {username, display_name, password, role}
PUT    /api/users/:id               admin only — {display_name?, role?, active?, password?}
DELETE /api/users/:id               admin only

GET    /api/parts                   ?q= search (matches sku, name, Lao name, category)
POST   /api/parts                   {sku, name, name_lao, category, unit, min_stock, notes}
PUT    /api/parts/:id
DELETE /api/parts/:id               admin only
POST   /api/parts/:id/image         {data: "data:image/...;base64,..."} — replaces the picture
DELETE /api/parts/:id/image         removes the picture
GET    /img/<file>                  serves a part picture (no auth; 127.0.0.1 only)

GET    /api/movements               ?part_id= filter
POST   /api/movements               {part_id, kind:IN|OUT|ADJUST, qty, unit_price?, note?}

GET    /api/purchases
GET    /api/purchases/:id           header + items
POST   /api/purchases                {supplier, doc_date, notes, items:[{part_id, qty, unit_cost}]}
DELETE /api/purchases/:id           admin only — reverses stock-in

GET    /api/sales
GET    /api/sales/:id               header + items
POST   /api/sales                    {customer, doc_date, notes, items:[{part_id, qty, unit_price}]}
DELETE /api/sales/:id               admin only — returns stock

GET    /api/summary                 {parts, lowStock, purchasesMtd, salesMtd}
POST   /api/backup                  admin only — writes a timestamped .db copy, returns its path
GET    /api/health
```
