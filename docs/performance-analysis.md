# Query plan measurement

Run `npm run seed` against a disposable replica set, followed by `npm run db:explain`. The script copies the three query fields into a temporary `performanceItems` collection, measures the filter **before creating an index**, creates `{ status: 1, type: 1, createdAt: -1 }`, then measures the same query again and drops the temporary collection. Record the printed dataset count, winning plans, execution time, documents examined, keys examined and returned documents here for the evaluation environment.

## Measured result on the seeded local Docker replica set

The user ran `docker compose exec api npm run db:explain` after seeding 600 reports. Both queries returned 12 documents for `{ status: 'active', type: 'found' }` with a limit of 12.

| Plan | Documents examined | Index keys examined | Returned | Execution time |
| --- | ---: | ---: | ---: | ---: |
| Before index: `COLLSCAN` | 23 | 0 | 12 | 0 ms |
| After index: `IXSCAN` → `FETCH` | 12 | 12 | 12 | 2 ms |

The new index was `{ status: 1, type: 1, createdAt: -1 }`, named `status_1_type_1_createdAt_-1`. It reduced documents examined by 11 (about 48%) for this query, but **did not improve measured elapsed time** in this run: the indexed query took 2 ms and the scan took 0 ms. At 600 documents and a 12-result limit, timing is too small and noisy to infer a speedup. A larger dataset and repeated trials would be needed for a reliable latency claim. The script uses a temporary collection so it measures before and after index creation without dropping a production index.
