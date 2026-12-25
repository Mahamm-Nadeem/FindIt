# REST API

Base path: `/api`. JSON requests and responses; successful deletes return 204. `400` invalid input/ID, `401` missing or invalid authentication, `403` role/ownership, `404` absent resource, `409` duplicate or invalid transition, `500` unexpected error. Lists use `page` (12 public items, 20 private records). Dates are ISO 8601 UTC.

| Method | Endpoint | Access | Purpose / request body | Success |
| --- | --- | --- | --- | --- |
| GET | `/health` | Public | API/DB readiness | Status |
| POST | `/auth/register` | Public | `name,email,password` | 201 user and JWT |
| POST | `/auth/login` | Public | `email,password` | User and JWT |
| GET | `/auth/me` | User | Current identity | User |
| GET | `/categories` | Public | Active categories | Array |
| GET | `/public/stats` | Public | Total, lost, found and recovered counts | Object |
| GET | `/items` | Public | `q,type,categoryId,campus,building,reportedFrom,reportedTo,status,sort,page` | Paginated items |
| GET | `/items/:id` | Public | Public detail | Item |
| GET | `/items/active-view` | Public | Read MongoDB standard view | Public items |
| GET/PATCH | `/users/me` | User | PATCH `name` | Profile |
| GET | `/users/me/summary` | User | Exact report and claim counts | Object |
| GET | `/users/me/activity` | User | Five recent actions | Array |
| POST | `/users/me/password` | User | `currentPassword,newPassword` (12+ characters); revokes existing tokens | Message |
| GET | `/users/me/items` | User | Own reports | Array |
| GET | `/users/me/claims` | User | Own claims | Array |
| POST | `/items` | User | Title, description, type, categoryId, location, occurredAt, expiresAt, optional color/tags/imageUrl | 201 item |
| PATCH/DELETE | `/items/:id` | Owner/admin | PATCH editable fields; DELETE only active unclaimed report | Item / 204 |
| POST | `/items/:id/claims` | User | `ownershipDescription,proofDescription` | 201 claim |
| PATCH | `/claims/:id/withdraw` | Claimant | Pending claim only | Status |
| POST | `/items/:id/handover` | Owner/admin | Optional `note`; approved claim required | Recovered item |
| POST | `/items/:id/close` | Owner/admin | Close unresolved report and reject pending claims | Closed item |
| POST | `/items/:id/recover-lost` | Owner/admin | Confirm independent recovery of active lost report | Recovered item |
| GET | `/notifications` | User | Own inbox | Array |
| PATCH | `/notifications/:id/read` | Recipient | Mark read | Notification |
| PATCH | `/notifications/read-all` | User | Mark own notifications read | Update result |
| GET | `/admin/check` | Admin | Role check | Authorized |
| GET | `/admin/users` | Admin | `q,role,status,page` | Array |
| PATCH | `/admin/users/:id/status` | Admin | `active` or `suspended` | User |
| GET | `/admin/items` | Admin | `q,type,status,page` | Array |
| GET | `/admin/duplicates` | Admin | Possible duplicate reports grouped by title, category and campus | Array |
| GET | `/admin/claims` | Admin | Review queue and private proof | Array |
| GET | `/admin/handovers` | Admin | Confirmed physical handovers | Array |
| PATCH | `/admin/claims/:id` | Admin | `status: approved/rejected`, optional `reviewNote` | Claim |
| GET/POST | `/admin/categories` | Admin | POST `name,slug,description` | Array / 201 category |
| PATCH/DELETE | `/admin/categories/:id` | Admin | PATCH fields; DELETE only unused category | Category / 204 |
| GET | `/admin/analytics` | Admin | Aggregated statistics | Object |
| POST | `/admin/analytics/refresh` | Admin | Recompute `$merge` output | Array |
| GET | `/admin/analytics/materialized` | Admin | Cached category statistics | Array |
| GET | `/admin/activity` | Admin | Audit events | Array |
| POST | `/admin/maintenance/expire` | Admin | `ordered: true/false` bulkWrite | Bulk result |

Public item endpoints exclude reporter email and claim proof. Errors have `{ "error": "message" }`; validation errors may include `details`.
