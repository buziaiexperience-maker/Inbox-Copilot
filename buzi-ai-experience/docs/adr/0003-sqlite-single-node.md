# ADR-0003: SQLite and single-node operation
Status: accepted (revisit at scale)

**Context.** One video a day needs no cluster. Idempotency and locks must survive restarts.
**Decision.** Use Node's built-in SQLite (WAL) for state, jobs and lease locks on one instance with a persistent disk.
**Consequences.** No extra services and easy backup (one directory). Locks are not safe across multiple instances, so the service must not be scaled horizontally. Moving to Postgres advisory locks is backlog item 9.
