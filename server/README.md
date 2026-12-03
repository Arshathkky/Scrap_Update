# Scrap & Casting Management — Node.js + MongoDB Backend

This backend replaces Supabase with a **Node.js + Express + MongoDB (Mongoose)** architecture.

## Quick Start

### 1. Configure `server/.env`

```env
PORT=5000
HOST=127.0.0.1
MONGODB_URI=mongodb://localhost:27017/scrap_management
JWT_SECRET=<unique-random-value-at-least-32-characters>

# Required when no management account exists
INITIAL_ADMIN_EMAIL=admin@example.com
INITIAL_ADMIN_PASSWORD=<unique-password-at-least-16-characters>

# Required when HOST is not localhost, 127.0.0.1, or ::1
# Paths are relative to the server directory unless absolute.
# TLS_KEY_PATH=certs/server.key
# TLS_CERT_PATH=certs/server.crt

NODE_ENV=development
```

For MongoDB Atlas, set `MONGODB_URI` to the connection string provided by Atlas.
Generate a JWT secret, for example, with
`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
Do not reuse example values or commit `server/.env`.

### 2. Start the Backend Server

From the `project` root:

```bash
npm run server
```

Or run directly with `node server/index.js`. By default, the API listens on
`http://localhost:5000` and is not exposed to other devices on the network.

Remote access must use HTTPS. To bind the backend to a non-loopback interface,
set `HOST` to the required interface and configure `TLS_KEY_PATH` and
`TLS_CERT_PATH` with a certificate valid for the address clients use. Use an
HTTPS reverse proxy for the frontend as well; do not expose the Vite development
server or send credentials/JWTs over plain HTTP.

### 3. Seed Initial Database

Run `npm run server:seed` to seed scrap materials, suppliers, vehicles, and
casting recipes. If the database has no management user, set `INITIAL_ADMIN_EMAIL` and
`INITIAL_ADMIN_PASSWORD` in `server/.env` before starting the server or running
the seed command. The first management account is created from those values;
unchanged default demo accounts from older versions are removed. Create
additional accounts from the authenticated user-management flow. Rotate
credentials for any other pre-existing accounts before exposing the system.

## MongoDB Collections & Models

1. **`User`** (`models/User.js`): User accounts, bcrypt password hashing, and roles.
2. **`Supplier`** (`models/Supplier.js`): Scrap vendors, phone, address, GSTIN, and notes.
3. **`Vehicle`** (`models/Vehicle.js`): Logistics vehicles, types, and hire rates.
4. **`ScrapItem`** (`models/ScrapItem.js`): Materials catalog with rates and categories.
5. **`Transaction`** (`models/Transaction.js`): Inward load management and weighbridge data.
6. **`StockMovement`** (`models/StockMovement.js`): Inward/outward inventory movements.
7. **`SupplierTarget`** (`models/SupplierTarget.js`): Periodic procurement targets.
8. **`Payment`** (`models/Payment.js`): Payment vouchers and debit/credit ledger entries.
9. **`ProductionUsage`** (`models/ProductionUsage.js`): Furnace scrap consumption tracking.
10. **`CastingRecipe`** (`models/CastingRecipe.js`): Casting formulations.
11. **`CastingBatchRun`** (`models/CastingBatchRun.js`): Melting run logs and stock deductions.

## REST API Endpoints

- **Auth:**
  - `POST /api/auth/register` — Register a user (management access required)
  - `POST /api/auth/login` — Login with email/password (returns JWT)
  - `GET /api/auth/me` — Get the authenticated user profile
- **Suppliers:** `GET`, `POST`, `PUT`, `DELETE` on `/api/suppliers`
- **Vehicles:** `GET`, `POST`, `PUT`, `DELETE` on `/api/vehicles`
- **Scrap Items:** `GET`, `POST`, `PUT`, `DELETE` on `/api/scrap-items`
- **Transactions (Loads):** `GET`, `POST`, `PUT`, `DELETE` on `/api/transactions`
- **Stock:**
  - `GET /api/stock/movements` — Movement history
  - `POST /api/stock/movements` — Record inward/outward movement
  - `GET /api/stock/summary` — Aggregated current stock inventory
- **Targets:** `GET`, `POST`, `PUT`, `DELETE` on `/api/targets`
- **Payments:** `GET`, `POST`, `PUT`, `DELETE` on `/api/payments`
- **Production:**
  - `GET /api/production/recipes` — List casting recipes
  - `POST /api/production/recipes` — Save casting recipe
  - `GET /api/production/batch-runs` — Furnace execution logs
  - `POST /api/production/batch-runs` — Run a casting melt
  - `GET /api/production/usage` — Scrap consumption logs
- **Universal Query Engine:**
  - `GET /api/query/:table` — Query an authorized collection
  - `POST /api/query/:table` — Insert a record
  - `PUT /api/query/:table/:id` — Update a record
  - `DELETE /api/query/:table/:id` — Delete a record
