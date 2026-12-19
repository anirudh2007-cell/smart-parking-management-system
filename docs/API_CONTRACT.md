# Smart Parking Management System — API Contract

- **Base URL:** `http://localhost:5000/api`
- **Authentication Header:** `Authorization: Bearer <token>`
- **Content-Type:** `application/json` (except CSV file exports)

## Standard Response Format

**Success:**
```json
{
  "success": true,
  "message": "Optional message",
  "data": {}
}
```

**Error:**
```json
{
  "success": false,
  "message": "Human-readable error message"
}
```

## Architecture Notes

- **MongoDB (primary source of truth):** Stores users, vehicles, parking areas, parking slots, reservations, parking transactions, parking categories, and immutable audit logs.
- **SQLite (relational summary & JOIN layer):** Mirrors `parking_categories`, `parking_areas_mirror`, and `area_slot_summaries` with `PRAGMA foreign_keys = ON` and parameterized `?` queries for 3-table `INNER JOIN` reporting.
- **Route Ordering Rule:** `reservationRoutes` MUST be mounted strictly BEFORE `slotRoutes` in `app.js` so `GET /api/parking-slots/available` is never shadowed by parameterized routes.

## Endpoints

| Method | Path | Role Access | Query Params | Owner | Expected Status |
|---|---|---|---|---|---|
| GET | `/health` | Public | — | Core | 200 |
| POST | `/auth/register` | Public | — | Member 1 | 201, 400, 409 |
| POST | `/auth/login` | Public | — | Member 1 | 200, 400, 401, 403 |
| GET | `/users/profile` | Authenticated | — | Member 1 | 200, 401 |
| GET | `/users` | `admin` | `role`, `accountStatus`, `search`, `sort`, `order`, `page`, `limit` | Member 1 | 200, 401, 403 |
| POST | `/vehicles` | Authenticated | — | Member 2 | 201, 400, 401, 409 |
| GET | `/vehicles` | Authenticated | `vehicleType`, `registrationStatus`, `ownerId` (admin/staff), `search`, `sort`, `order`, `page`, `limit` | Member 2 | 200, 400, 401 |
| PUT | `/vehicles/:id` | Owner or `admin` | — | Member 2 | 200, 400, 401, 403, 404, 409 |
| DELETE | `/vehicles/:id` | Owner or `admin` | — | Member 2 | 200, 400, 401, 403, 404 |
| POST | `/parking-areas` | `admin` | — | Member 2 | 201, 400, 401, 403, 409 |
| GET | `/parking-areas` | Authenticated | `search`, `floor`, `sort`, `order`, `page`, `limit` | Member 2 | 200, 401 |
| POST | `/parking-slots` | `admin` | — | Member 2 | 201, 400, 401, 403, 404, 409 |
| GET | `/parking-slots` | Authenticated | `areaId`, `vehicleCategory`, `status`, `search`, `sort`, `order`, `page`, `limit` | Member 2 | 200, 400, 401 |
| PATCH | `/parking-slots/:id/status` | `admin`, `staff` | — | Member 2 | 200, 400, 401, 403, 404, 409 |
| GET | `/parking-slots/available` | Authenticated | `areaId`, `vehicleCategory`, `search`, `startTime`, `endTime`, `sort`, `order`, `page`, `limit` | Member 3 | 200, 400, 401 |
| POST | `/reservations` | Authenticated | — | Member 3 | 201, 400, 401, 403, 404, 409 |
| GET | `/reservations/my` | Authenticated | `status`, `sort`, `order`, `page`, `limit` | Member 3 | 200, 400, 401 |
| GET | `/reservations/:id` | Owner, `staff`, `admin` | — | Member 3 | 200, 400, 401, 403, 404 |
| PATCH | `/reservations/:id/cancel` | Owner, `staff`, `admin` | — | Member 3 | 200, 400, 401, 403, 404, 409 |
| POST | `/parking/entry` | `admin`, `staff` | — | Member 4 | 201, 400, 401, 403, 404, 409 |
| POST | `/parking/:id/exit` | `admin`, `staff` | — | Member 4 | 200, 400, 401, 403, 404, 409 |
| GET | `/parking/transactions` | Authenticated (users see own vehicles only) | `vehicleId`, `slotId`, `status`, `startDate`, `endDate`, `sort`, `order`, `page`, `limit` | Member 4 | 200, 400, 401 |
| GET | `/parking/transactions/:id` | Owner, `staff`, `admin` | — | Member 4 | 200, 400, 401, 403, 404 |
| GET | `/reports/summary` | `admin`, `staff` | — | Member 5 | 200, 401, 403 |
| GET | `/reports/transactions` | `admin`, `staff` | `status`, `vehicleId`, `slotId`, `startDate`, `endDate`, `sort`, `order`, `page`, `limit` | Member 5 | 200, 400, 401, 403 |
| GET | `/reports/export` | `admin` | `format` (`csv`/`json`), `type` (`transactions`/`summary`), `save` (`true`/`false`), `status`, `startDate`, `endDate` | Member 5 | 200, 400, 401, 403 |
| GET | `/audit-logs` | `admin` (read-only) | `action`, `actorId`, `resourceType`, `outcome`, `startDate`, `endDate`, `sort`, `order`, `page`, `limit` | Member 5 | 200, 400, 401, 403 |
| GET | `/admin/dashboard` | `admin` | — | Member 6 | 200, 401, 403 |
| POST | `/admin/parking-areas` | `admin` | — | Member 6 | 201, 400, 401, 403, 409 |
| PUT | `/admin/parking-slots/:id/status` | `admin` | — | Member 6 | 200, 400, 401, 403, 404, 409 |
| GET | `/admin/parking-categories` | `admin` | — | Member 6 | 200, 401, 403 |
| POST | `/admin/parking-categories` | `admin` | — | Member 6 | 201, 400, 401, 403, 409 |
| PUT | `/admin/parking-categories/:id` | `admin` | — | Member 6 | 200, 400, 401, 403, 404 |
| DELETE | `/admin/parking-categories/:id` | `admin` | — | Member 6 | 200, 400, 401, 403, 404 |
| POST | `/admin/sqlite/summaries` | `admin` | — | Member 6 | 200, 401, 403 |
| GET | `/admin/db-status` | `admin` | — | Member 6 | 200, 401, 403 |
