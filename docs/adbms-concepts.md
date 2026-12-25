# ADBMS implementation checklist

The original A–X list contains **24** entries. Docker built the React client and API, database setup and seed completed, and `npm test` passed **22/22** tests across three suites on the local replica set. Individual concepts with no corresponding assertion or measured result should not be called fully verified.

| Concept | Purpose / implementation | Demonstrate / expected result |
| --- | --- | --- |
| A Schema | `server/models/index.js` six schemas | Invalid enum/required field rejected |
| B CRUD | `server/routes/api.js`, `server/services/core.js` | Create, read, edit and delete eligible reports |
| C Embedding | Item location, tags, handover; notification metadata | Parent document contains small details |
| D Referencing | ObjectId refs and populate in item/claim routes | Linked names/items loaded |
| E Validation | Schema, route checks, `AppError`, unique indexes | Invalid ID, duplicate claim, bad transition rejected |
| F Indexing | Model indexes | `db.items.getIndexes()` lists text/compound indexes |
| G Aggregation | `getStatistics()` | Live grouped stats |
| H `$lookup` | Category analytics, materialized refresh | Item counts joined to category names |
| I `$match` | Location analytics and view | Only matching reports included |
| J `$group` | Item/claim/month analytics | Counts grouped correctly |
| K `$unwind` | Tag analytics | One item with two tags contributes twice |
| L ACID | Claim approval and handover transactions | Either all critical writes commit or none do |
| M Transactions | `submitClaim`, `reviewClaim`, `confirmHandover` | Rollback and successful transition tests |
| N bulkWrite | `expireReports` ordered/unordered option | Eligible active reports become expired |
| O Standard view | `database/setup.js` activeItemsView | Public fields only, reads current item state |
| P Materialized | `refreshCategoryStatistics()` with `$merge` | Refresh changes count after new report |
| Q Optimization | Filter, select, pagination, compound indexes | Stable limited pages and reduced fields |
| R explain | `database/performance.js` | Record COLLSCAN/IXSCAN and examined counts |
| S Triggers | `server/triggers/streams.js` handlers | Item, claim, approval, rejection, recovery, delete reactions |
| T Hooks | Password, tag normalization, delete guard | Individual assertions in automation tests |
| U Services | `server/services/auth.js`, `core.js` | Routes reuse centralized operations |
| V Security | JWT, bcrypt, role/ownership checks | Admin request by user gets 403 |
| W Change Streams | Watch items/claims, checkpoint, shutdown | Committed insert generates activity |
| X Integrity | Unique partial indexes, state checks, transactions | No double approval or premature recovery |

## Demonstration order

Seed a disposable replica set, register/login, create a found report, claim it, approve it, inspect `handover_pending`, confirm handover, inspect `recovered` and notifications. Refresh materialized statistics, query the standard view, run `npm run db:explain`, then `npm test`. Change Streams react after commit; transactions protect essential states immediately. Mongoose middleware runs during document operations, while Change Streams observe committed database events, including writes outside Mongoose.
