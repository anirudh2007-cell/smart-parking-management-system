# Smart Parking Management System

A software-only backend REST API for managing smart parking operations with **Node.js**, **Express 5**, **MongoDB (Mongoose + native driver)**, and **SQLite** (relational summaries & 3-table `INNER JOIN`s).

> **Scope Note:** This system is strictly software-only (no physical sensor, camera, barrier, or payment-gateway hardware assumptions). Reservation `qrToken` values are opaque UUIDs requiring authenticated staff/admin lookup.

## Setup Instructions

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment:**
   Copy `.env.example` to `.env` (already created if you followed Step 1) and set:
   - `PORT=5000`
   - `MONGODB_URI=mongodb://127.0.0.1:27017/smart_parking` (or your MongoDB Atlas connection string)
   - `JWT_SECRET=<long-random-secret>`
   - `JWT_EXPIRES_IN=1d`
   - `SQLITE_DB_PATH=./parking_relational.sqlite`
3. **Seed demo data (idempotent, requires MongoDB running):**
   ```bash
   node scripts/seed.js
   ```
4. **Start the server:**
   ```bash
   npm run dev
   ```
   Verify health at `GET http://localhost:5000/api/health`.
5. **Import Postman Collection:**
   Import `docs/Smart_Parking_API.postman_collection.json` into Postman to run Test Cases 1–10.

## Folder Structure

- `config/` — MongoDB (Mongoose + native driver) and SQLite initialization
- `models/` — Mongoose schemas (`User`, `Vehicle`, `ParkingArea`, `ParkingSlot`, `Reservation`, `ParkingTransaction`, `AuditLog`, `ParkingCategory`)
- `controllers/` — Request handlers for all 6 modules
- `services/` — Availability, parking entry/exit, reporting, and SQLite relational services
- `routes/` — Express route definitions
- `middleware/` — Auth (`verifyToken`, `authorizeRoles`), validation, and sanitized error handler
- `utils/` — Constants, file handler, and stream handler (CSV/JSON transforms + byte counter)
- `scripts/` — Idempotent seed script (`seed.js`)
- `docs/` — API contract (`API_CONTRACT.md`) and Postman collection
- `exports/` — Generated report exports (gitignored)
- `logs/` — Application error logs (gitignored)

## 6-Member Module Summary

| Member | Module | Key Files |
|---|---|---|
| **Member 1** | Authentication & User Management | `models/User.js`, `middleware/authMiddleware.js`, `controllers/authController.js`, `routes/authRoutes.js` |
| **Member 2** | Vehicles & Parking Inventory | `models/Vehicle.js`, `models/ParkingArea.js`, `models/ParkingSlot.js`, `controllers/vehicleController.js`, `controllers/slotController.js`, `routes/vehicleRoutes.js`, `routes/slotRoutes.js` |
| **Member 3** | Availability & Reservations | `models/Reservation.js`, `services/availabilityService.js`, `controllers/reservationController.js`, `routes/reservationRoutes.js` |
| **Member 4** | Vehicle Entry, Exit & Transactions | `models/ParkingTransaction.js`, `services/parkingService.js`, `controllers/transactionController.js`, `routes/transactionRoutes.js` |
| **Member 5** | Reports, Audit Logs & Streams | `models/AuditLog.js`, `utils/fileHandler.js`, `utils/streamHandler.js`, `services/reportService.js`, `controllers/reportController.js`, `controllers/auditController.js`, `routes/reportRoutes.js` |
| **Member 6** | Admin & SQLite Integration | `models/ParkingCategory.js`, `services/sqliteService.js`, `controllers/adminController.js`, `routes/adminRoutes.js` |

See [docs/API_CONTRACT.md](docs/API_CONTRACT.md) for the complete endpoint table and architecture notes.
