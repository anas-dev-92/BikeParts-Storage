# BikeParts Storage

Small Windows desktop app for managing bike-parts inventory, purchases, and sales — runs on **one PC** with logins for a few users (admin / staff).

Stack: **Electron + React (Vite) + SQLite (better-sqlite3) + Express**, all in one process. The API only listens on `127.0.0.1` — it never goes on the network.

## Features

- **Login** — username + password, scrypt-hashed in SQLite. Two roles: `admin` and `staff`.
  - Default seed account: `admin` / `admin` — change it right after first sign-in.
- **Parts** — master list (SKU, name, **Lao name**, **picture**, category, unit, min stock) with on-hand stock.
- **Stock movements** — manual IN / OUT / ADJUST with audit trail (who, when).
- **Purchases (Buy)** — multi-line entry with a **type-to-search part picker**; each line auto-adds to stock; **printable** document.
- **Sales (Sell)** — multi-line entry; auto-removes stock and blocks oversell; **printable receipt**.
  - Sales link to a saved **customer** (or stay walk-in); new customers can be added right from the sale form.
  - **Cash or credit**: record the amount paid now and a due date for the rest; record later payments any time.
- **Customers** — name, **phone**, notes; per-customer totals, open balance, **overdue amount**, sale/payment history.
- **Invoices** — **merge several sales of one customer into a single printable invoice**; pay the invoice and the money is allocated to its sales oldest-first.
- **Returns** — full or partial return against a sale; puts parts back in stock and reduces what the customer owes. Over-returning is blocked.
- **Reports** — **daily** and **monthly** sales (returns netted out) and **per-part** sales (qty sold/returned, revenue), all with date range and **CSV export**.
- **Dashboard** — sales today/MTD, purchases MTD, total customers owing, **overdue total**, low-stock list, **one-click backup** (admin).
- **Settings** (admin only) — shop name, phone, address, and footer line printed on every receipt/invoice.
- **Users** (admin only) — add/disable/delete users, reset passwords.

Due dates are flexible: a sale's due date can be edited later, and when sales are grouped into an
invoice the **invoice's due date wins** while it exists (deleting the invoice restores each sale's own).
Returns on already-paid sales are tracked as **customer credit** — shown separately so a refund can
never hide real debt. The UI adapts to narrow windows (top-bar navigation, scrolling tables).

All money is shown in **Lao Kip (₭)** with thousand separators and no decimals.

Roles:
| Action                       | admin | staff |
|------------------------------|:-----:|:-----:|
| Browse, search, view docs    |  yes  |  yes  |
| Create parts / movements     |  yes  |  yes  |
| Create purchases / sales     |  yes  |  yes  |
| Customers, invoices, returns, payments | yes | yes |
| Delete parts / purchases / sales / invoices / returns / payments | yes | no |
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
  src/pages/       Login, Dashboard, Parts, Movements, Purchases, Sales, Invoices,
                   Returns, Customers, Reports, Settings, Users, ChangePassword
  src/components/  Combobox (type-to-search select), PaymentForm (shared payment entry)
  src/api.js       Fetch wrapper, stores token in localStorage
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

GET    /api/customers               ?q= search (name/phone) — includes owing/credit/overdue per customer
GET    /api/customers/:id           customer + sales + payments + returns
POST   /api/customers               {name, phone?, notes?}
PUT    /api/customers/:id
DELETE /api/customers/:id           admin only — blocked if the customer has sales

GET    /api/sales                   ?customer_id= &uninvoiced=1 — rows include paid/returned/balance/overdue
GET    /api/sales/:id               header + items (+ returned_qty) + payments + returns
POST   /api/sales                    {customer_id?, customer?, doc_date, due_date?, paid_amount?, notes,
                                      items:[{part_id, qty, unit_price}]}
PUT    /api/sales/:id               {due_date?, notes?} — edit credit terms (items are immutable)
DELETE /api/sales/:id               admin only — returns stock, removes its payments/returns

GET    /api/payments                ?sale_id= or ?customer_id=
POST   /api/payments                {sale_id, amount, pay_date?, note?} — capped at the sale balance
DELETE /api/payments/:id            admin only

GET    /api/invoices                rows include total/paid/balance/overdue
GET    /api/invoices/:id            header + member sales + combined items + totals
POST   /api/invoices                {customer_id, sale_ids[], doc_date, due_date?, notes?}
PUT    /api/invoices/:id            {due_date?, notes?} — member sales follow the invoice due date
POST   /api/invoices/:id/pay        {amount, pay_date?, note?} — allocated to sales oldest-first
DELETE /api/invoices/:id            admin only — un-groups the sales (sales stay)

GET    /api/returns
GET    /api/returns/:id             header + items
POST   /api/returns                 {sale_id, doc_date, notes?, items:[{part_id, qty}]} — price from the sale
DELETE /api/returns/:id             admin only — takes the stock back out

GET    /api/reports/daily           ?from=&to= — per day: orders, sales, returns, net
GET    /api/reports/monthly         ?from=&to= — same, grouped by month
GET    /api/reports/parts           ?from=&to= — per part: qty sold/returned, revenue, net

GET    /api/settings               {shop_name, shop_phone, shop_address, receipt_footer}
PUT    /api/settings                admin only — same keys

GET    /api/summary                 {parts, lowStock, purchasesMtd, salesMtd, salesToday, outstanding, overdue}
POST   /api/backup                  admin only — writes a timestamped .db copy, returns its path
GET    /api/health
```
