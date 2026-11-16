# Scrap & Casting Management — Node.js + MongoDB Backend

This backend replaces Supabase with a high-performance **Node.js + Express + MongoDB (Mongoose)** architecture.

---

## 🚀 Quick Start

### 1. Configuration (`server/.env`)
Edit `server/.env` to configure your MongoDB connection string and JWT secret:

```env
PORT=5000

# Local MongoDB:
MONGODB_URI=mongodb://localhost:27017/scrap_management

# Or MongoDB Atlas Cloud:
# MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.mongodb.net/scrap_management?retryWrites=true&w=majority

JWT_SECRET=scrap_management_secret_key_2026_super_secure
NODE_ENV=development
```

### 2. Start the Backend Server
From the `project` root:
```bash
npm run server
```
Or run directly:
```bash
node server/index.js
```
The server will start on: **`http://localhost:5000`**

### 3. Seed Initial Database
To seed demo users, scrap materials, suppliers, vehicles, and casting recipes:
```bash
npm run server:seed
```

---

## 👤 Default Demo Logins

| Role | Email | Password | Access Rights |
| :--- | :--- | :--- | :--- |
| **Plant Management** | `admin@scrap.com` | `admin123` | Full financial, ledger, and executive access |
| **Scrap Controller** | `controller@scrap.com` | `controller123` | Exclusive permissions to edit weights, advance stages, finalize loads |
| **Foundry Production** | `production@scrap.com` | `production123` | Furnace melts, batch loading, recipe criteria |

---

## 🗄️ MongoDB Collections & Models

1. **`User`** (`models/User.js`): User accounts, bcrypt password hashing, roles (`management`, `scrap_controller`, `production`).
2. **`Supplier`** (`models/Supplier.js`): Scrap vendors, phone, address, GSTIN, notes.
3. **`Vehicle`** (`models/Vehicle.js`): Logistics vehicles, types (`owned`, `hired`, `supplier`), hire rates.
4. **`ScrapItem`** (`models/ScrapItem.js`): Materials catalog (`CEB Cable`, `Profile`, `Bus Plate`, etc.) with rates and category (`supplier` vs `inhouse`).
5. **`Transaction`** (`models/Transaction.js`): Inward load management with 2-scale weighing (Scale 1 weighbridge vs Scale 2 separation), short/dust payment options, and transport hire apportionment.
6. **`StockMovement`** (`models/StockMovement.js`): Inward/outward inventory movements and internal generation.
7. **`SupplierTarget`** (`models/SupplierTarget.js`): Periodic procurement targets with target prices.
8. **`Payment`** (`models/Payment.js`): Standard ERP payment vouchers, debit/credit journal table, and long narrations.
9. **`ProductionUsage`** (`models/ProductionUsage.js`): Furnace scrap consumption tracking.
10. **`CastingRecipe`** (`models/CastingRecipe.js`): Formulations for 8,500 kg batch casting melts.
11. **`CastingBatchRun`** (`models/CastingBatchRun.js`): Melting run logs and stock deductions.

---

## 📡 REST API Endpoints

- **Auth:**
  - `POST /api/auth/register` — Register new user
  - `POST /api/auth/login` — Login with email/password (returns JWT)
  - `GET /api/auth/me` — Get authenticated user profile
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
  - `GET /api/query/:table` — Query any collection with filters and sorting
  - `POST /api/query/:table` — Insert record
  - `PUT /api/query/:table/:id` — Update record
  - `DELETE /api/query/:table/:id` — Delete record

