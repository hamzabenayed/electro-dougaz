# Database migrations

All database schema changes for every service belong in this directory.

Use monotonically increasing UTC prefixes, for example:

```text
20261015170000_create_catalog.sql
```

Migrations are immutable after reaching a shared environment. Correct an applied migration with a new forward migration rather than editing history.

`_ledger.sql` defines migration-runner bookkeeping and is pinned with infrastructure,
not an ordinary application migration. The runner executes it only during explicit
manual/one-time baseline operations. Normal migrations must use the timestamp naming
convention above; do not edit old SQL to add deployment annotations.

For an automatically deployable migration, add an entry to `_policy.json` containing
the filename, SHA-256 of its **LF-normalized** contents, `backwardCompatible: true`,
and a substantive `review` explanation. Missing approval defaults to manual. Review
must cover the current application's reads/writes AND recovery to its previous image,
existing populated data, privileges, lock duration, and constraints/indexes. This is
a trusted reviewer attestation, not automatic SQL classification. Destructive changes,
incompatible renames/types, long data rewrites, transaction-control statements and
non-transactional DDL must not be approved for the automatic batch runner.

The runner refuses changed/missing history and new migrations inserted before applied
ones, uses an advisory lock and checksums, and executes all pending SQL in one
transaction. For old filename-only ledgers, the operator must explicitly baseline
historical checksums once; automation never guesses them. Keep runner, backup, upgrade
and recovery tests current. See `infrastructure/production/auto-deploy/README.md`.
