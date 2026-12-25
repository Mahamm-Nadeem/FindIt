# Database automation test matrix

Run `TEST_MONGODB_URI=<disposable replica-set URI> npm test`. Tests in `server/tests/automation.test.js` query the database after each handler; `handleEvent` is called twice for idempotency. The suite also opens a real Change Stream and waits for an insert reaction.

| Trigger / hook | Event | Expected database result | Test |
| --- | --- | --- | --- |
| Item insertion | insert | Activity log once | `new item trigger` |
| Claim submission | insert | Owner notification and log | `new claim trigger` |
| Claim approval | status update | Claimant notified; item still awaiting handover | `approval keeps item` |
| Recovery | item status update | Claimant notification; handover stored | `handover transaction` |
| Item deletion | delete | Audit log | `delete event` |
| Password middleware | validation | bcrypt hash, valid comparison | `password pre-validation` |
| Tags middleware | validation | Lowercase deduplicated tags | `item pre-validation` |
| Delete middleware | deleteOne | Claimed report retained | `item delete middleware` |
| Duplicate event | replay | Single eventKey record | `new item trigger` |
| Handler error | malformed event | Error propagated | `delete event` |
| Actual stream | committed insert | Activity log appears | `actual change stream` |

Actual result on the local Docker replica set: **3 suites passed, 22 tests passed** after correcting an assertion that expected `Owner Tester` while the fixture registered `owner Tester`. The suite includes a real Change Stream insert reaction and database-state assertions. The Node VM Modules warning is informational.

`server/tests/api.test.js` additionally runs the HTTP workflow from report creation through claim approval and separate handover. It verifies actual item and claim documents after each transition and checks role and ownership failures.
