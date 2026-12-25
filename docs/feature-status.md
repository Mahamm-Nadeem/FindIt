# Feature implementation status

The expanded feature brief of 25 December adds functions beyond the original ADBMS scope. This file distinguishes implemented source from runtime verification.

## Implemented in source

- Public search, category/type/campus/building/date/status filters, date sorting, pagination, public totals, item details.
- Registration, login/logout, bcrypt, JWT, role checks, profile name/status, password change with token invalidation, suspended-account enforcement.
- User dashboard counts, recent notifications/activity, report creation with optional small PNG/JPEG/WebP photo preview, private identifying details, report edit/close/delete, claim submission/withdrawal/status/review notes.
- Admin user filters, report filters and moderation actions, category and claim management, handover confirmation and records, analytics, activity logs.
- Notification dropdown, inbox, read/unread state, mark one/all read and item links.

## Awaiting verification for this revision

The earlier revision built in Docker and passed 22 tests. The expanded feature revision must be rebuilt and tested; the previous result does not certify these new changes. A new API test covers public filtering, image privacy and password rotation. Mobile layout and admin screens also need visual inspection after rebuild.

## Optional enhancements still outside this revision

Dark mode, saved items, recently viewed items, inappropriate-listing reports, contact/about/FAQ pages, and loading skeletons. The core loading/empty/error states remain present. Images are embedded as size-limited data URLs for a simple university demo; production deployment should use object storage and upload scanning.
## Verification status

- UIT-only location validation is implemented in `server/config/locations.js` and enforced by the Item schema.
- JWT configuration is validated before registration persistence; invalid secrets leave no account behind.
- Frontend production build: passed with Vite.
- Local syntax checks: passed.
- Jest without a replica set: 1 suite passed (3 tests), 2 Mongo-backed suites skipped.
- Replica-set tests must be run with the existing Docker Compose MongoDB replica set; Docker was not available to this verification environment.
