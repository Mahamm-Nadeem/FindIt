# FindIt project report

## Problem and objective
Lost and found reports are scattered across informal channels. FindIt provides searchable reports, private ownership claims, admin review, and a separate physical handover confirmation.

## Architecture
React/Vite frontend, Express REST API, Mongoose models, MongoDB replica set. The six domain collections are users, categories, items, claims, notifications, and activityLogs. A streamCheckpoints collection stores resume tokens; categoryStatistics is a materialized result collection; activeItemsView is a MongoDB standard view.

## Database rationale
Location, tags and a single handover record belong to an item and are embedded. Users, categories, items and claims have independent lifecycles and are referenced. Partial unique indexes limit active duplicate and approved claims. See `database-schema.md`.

## Transactions and ACID
Claim submission, review and handover use sessions. Approval changes one claim to approved, rejects competing pending claims and moves the item to handover_pending in one transaction. Handover later updates the item, recovery timestamp, embedded confirmation and audit log in another. Atomicity is the all-or-none write set; consistency is enforced by state and unique-index rules; isolation keeps concurrent decisions from observing partial changes; durability is the replica set's committed write persistence. Integration tests must demonstrate rollback against a real replica set.

## Automation
Change Streams observe committed item and claim inserts/updates/deletes. A unique eventKey prevents duplicate reactions on replay, and resume tokens are stored in streamCheckpoints. Mongoose hooks hash passwords, normalize tags and block prohibited deletes. See `trigger-testing.md`.

## Analytics and performance
Aggregation operators `$match`, `$group`, `$lookup`, `$unwind`, `$merge` supply live and materialized statistics. The public standard view is computed on read. The `explain()` comparison on 600 seeded reports changed `COLLSCAN` (23 documents examined, 0 ms) to `IXSCAN` (12 documents and 12 keys examined, 2 ms). The index reduced documents examined but was slower in this small timed run; see `performance-analysis.md`.

## Security
JWT protected APIs, bcrypt password hashes, role checks, ownership checks, restricted projections, input rules, and environment variables. Claim proof is restricted to admin claim review and never returned by public item endpoints.

## Testing, challenges and future work
The local Docker build, database setup and seed completed. Jest/Supertest passed 22 tests in three suites against the replica set. The landing, browse and item-detail pages were also checked against the live API. Challenge: asynchronous notifications cannot be relied on for critical state changes, so transactions handle business-critical updates. Future work: image upload, report matching, rate limiting, and a full custody history.
