# Database design — approved revision

Collections: `users`, `categories`, `items`, `claims`, `notifications`, `activityLogs`. All use ObjectId primary keys and UTC timestamps. `items.location`, `items.tags`, `items.handover`, `notifications.metadata`, and `activityLogs.metadata` are embedded. Users, categories, items, and claims are referenced because they have independent lifecycles. Full field definitions and indexes are in `server/models/index.js`.

```mermaid
erDiagram
  USERS ||--o{ ITEMS : reports
  CATEGORIES ||--o{ ITEMS : classifies
  USERS ||--o{ CLAIMS : submits
  ITEMS ||--o{ CLAIMS : receives
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ ACTIVITY_LOGS : acts
```

## Item transitions

| From | To | Event |
| --- | --- | --- |
| new | active | report created |
| active | claim_pending | first pending claim on found item |
| claim_pending | active | last pending claim rejected or withdrawn, with no approved claim |
| claim_pending | handover_pending | admin approves one claim |
| handover_pending | recovered | physical handover confirmed |
| active | recovered | owner confirms independent recovery of lost item |
| active, claim_pending | closed | unresolved report closed with pending claims resolved |
| active | expired | expiry maintenance, no pending claim |

`recovered`, `closed`, and `expired` are terminal. The approval transaction changes the selected claim to `approved`, rejects other pending claims, changes the item to `handover_pending`, and records the decision. It does **not** set `recoveredAt`.

The handover confirmation transaction verifies an approved claim for that found item, changes the item from `handover_pending` to `recovered`, sets `recoveredAt`, and embeds `handover.confirmedAt`, `confirmedBy`, and optional `note`. It records an activity event. The report owner or an admin may confirm the physical handover; the claimant cannot self-confirm. A separate lost-item owner recovery needs no claim. Notifications follow the committed change asynchronously and must be idempotent.

## Claim transitions

| From | To | Event |
| --- | --- | --- |
| new | pending | eligible claimant submits on found item |
| pending | approved | admin approves; item becomes handover_pending |
| pending | rejected | admin rejects or competing claim approved |
| pending | withdrawn | claimant withdraws |

Final claim statuses do not change during handover. The item and its approved claim together represent the full outcome: `approved` + `handover_pending` means awaiting exchange; `approved` + `recovered` means exchange confirmed. At most one approved claim per item is enforced by a partial unique index. Approval and handover each recheck states inside a MongoDB transaction. Concurrent approval conflicts are retried or reported safely; a unique index also guards against double approval.

Physical handover is recorded as an embedded event on the item because this first version permits one confirmed handover per recovered item. A separate handover collection would be warranted only if multiple attempts or a full custody chain become requirements.

## Concept tracking

The source prompt lists A–X, **24** compulsory concepts. Phase 3 implements model schemas, validation, indexes, password middleware, JWT foundation, and basic access control. CRUD, aggregation, transactions, views, bulkWrite, Change Streams, individual hook/trigger tests, and measured explain results remain pending until their planned phases. A schema or documentation entry alone does not count as a verified implementation.
