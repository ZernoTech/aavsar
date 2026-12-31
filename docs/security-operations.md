# Aavsar security operations for the single-host candidate

These steps apply to the isolated security branch. Leave production closed until the actual environment, rollback process and individual approvals are verified. This guide grants no operating or deployment permission.

## M1 · Sign-in and session boundaries

- Provision an absolute, local, private `AAVSAR_STATE_DIR` for each service account. All starts of the same role must use the same protected directory on the same host, including supervisor restarts. Keep the lock path stable. Do not unlink an active lock or switch working directories to allow more replicas. Separate roles use different lock files. A second instance using the same role and directory must fail startup.
- Keep both services on loopback with the existing TLS checks. Forwarded headers stay disabled. The remote address of a local reverse proxy can group unrelated users under one network limit. At the trusted edge, strip client-supplied forwarding headers, enforce per-client rate limits using the actual connection and test legitimate simultaneous users. Review the aggregate limits before exposing traffic. Do not enable a second host without shared admission counters and session state.
- A restart ends servlet sessions and resets in-memory admission counters. Database-backed OTP limits have a separate lifecycle. Recheck logout, device revocation, reset, cooldown and independent tenant sessions on the final deployment.

## M2 · Manual receipts

1. Reconcile the event, agreed amount, currency, method, transaction reference, date and outstanding balance against cash records or the settlement statement. Record only money already received. Keep payment processing and webhook ingestion disabled.
2. If a response is lost, look up the receipt history before retrying. A client retry uses the original request ID, quotation, previous count, amount, date, method and trimmed reference. An identical submission returns the original receipt. A conflict requires reviewing the refreshed ledger. Each tenant has its own request-ID scope.
3. Preserve the original entry. Hold any discrepancy for a second review, record the reason and evidence separately and escalate it to the authorized venue owner. There is no approved automatic refund or correction path. Never overwrite amounts, edit receipts directly or treat a ledger row as processor confirmation.

## M3 · Closure, retention and restoration

Separate loss of access from a legally approved erasure. The script restricts a whole business. An individual staff departure should use staff revocation. Never deactivate another business or an identity shared with another venue. The procedure is for the internal administrator in an isolated maintenance environment, with the application stopped.

1. Verify the requester and the venue UUID against an independent business record. Obtain a second review, record the decision, hold status, timestamp and minimal case identifier in an access-restricted register outside the database and backup rotation. Record only approved closures. Keep the register available after a restore.
2. Rehearse the restriction in a **disposable** copy. Run `backend/scripts/privacy/restrict-closed-venue.sql` in an explicit PostgreSQL transaction as the isolated maintenance administrator after binding `SET LOCAL aavsar.closed_venue` to that exact UUID. Roll back the rehearsal. The script refuses an unknown UUID. It disables the tenant, rotates the owner session version, clears reset and login challenges and disables staff credentials. The existing reset trigger records a password-reset event when the version changes. Track the actual reason in the case register.
3. An authorized maintenance change requires a separate decision. Afterward verify rejected owner and staff access, expired sessions, unchanged unrelated tenants, retained ledger and held records. Do not reopen automatically. Only process erasure with separately approved scope, identity verification, retention authority and a checked data map.
4. Keep a restore offline with service roles disabled. Compare its creation time and venue inventory against the latest external register. Reapply all applicable restrictions and previously approved deletions before granting access. A missing case register, unmatched closure or unreconciled erasure blocks reopening. Inspect tenant visibility and ledger totals and obtain independent sign-off. The synthetic drill exercises closure replay. It cannot prove historical erasures in a live archive.

| Data | Handling boundary |
| --- | --- |
| Test mail previews | New generated previews become eligible after 24 hours. Cleanup runs at the next preview write. Review older, unprefixed and abandoned test folders separately. Hosted services reject previews. |
| OTPs, pending invitations and authentication history | OTP validity and the most recent 50 events displayed are separate from deletion. Invalidate access on closure. Review pending invitations and obsolete proofs. Approve a retention period and restricted purge process before onboarding customers. |
| Contacts, staff profiles, ledger, receipts, subscription and tax records | Isolate on closure. Determine the purpose, jurisdiction, required retention and hold status per category before removal. Preserve required accounting and legal evidence. No automatic business-data purge is enabled. |
| Exports, notifications and logs | Record recipients and systems, revoke access, remove unneeded copies where authorized, and review mailbox, shared-device and log retention. Never log credentials, raw payment bodies or monitoring URLs. |
| Encrypted archives | Preserve the existing 30-day and minimum-seven verified backup rules. Confirm rejected or held material cannot silently reappear. If a hold applies, arrange separately approved protected preservation before rotation. |

## M4 · Backup and monitoring

Use separate operating-system identities and protected directories for the application, scheduled backup and offline recovery. A shared local Windows account is insufficient evidence of production separation. A hosted app must never inherit database administrator variables, backup secrets, recovery phrases or a ping capability. Keep archived recovery material outside the web root and out of both application identities.

Before each fresh dump the script checks the actual dump login, database, read-only default, membership, privilege flags, write grants, definer functions and required table reads. A mismatch must stop the archive. The backup identity still has cross-tenant read access for forced-RLS tables. Keep it on a dedicated cluster. Verify independent recovery and least privilege again after changes.

Treat previously shared heartbeat URLs as exposed. After separate authorization, replace affected URLs at the provider, update the protected backup setting, verify a successful archive signal and a controlled missed-signal alert, then verify recovery and retire old credentials. Keep the provider URL out of screenshots, Git, terminal history and support messages. No remote monitoring change is performed here.

## M5 · Release evidence and rollback

The local workflow definition is restricted to manual verification on main. It has a read-only repository token, no persisted checkout credentials, no deployment environment, no signing material and no publication step. Its [checkout revision](https://github.com/actions/checkout/commit/d23441a48e516b6c34aea4fa41551a30e30af803) is pinned. Review branch protection, environment approvals, runner configuration and workflow permissions independently. Use a separately approved short-lived identity for any future deployment. Keep signing keys out of builds and untrusted workflows.

1. Use a clean reviewed checkout, run the full local suites, build the normal release JAR and the production web bundle, and compare the packaged migration resources with the reviewed migration set. The manual workflow only runs a subset. Review dependencies and check the JAR contains no test settings. Inspect the final target for untracked files and unexpected links.
2. From the candidate root, run `node backend/scripts/release/verify.mjs manifest <reviewed-40-character-commit>`. Preserve exact stdout bytes including the final newline. Windows PowerShell 5.1 text redirection can change encoding. Use binary-safe capture. This inventory binds the revision supplied by the reviewer, migration-file digest, JAR digest and every file in the web distribution. Independently verify the revision and clean tree. A manifest alone is unsigned.
3. Have an authorized independent signer review the inventory and sign the exact bytes with an offline Ed25519 key. Keep the trusted public key and the verification code outside the mutable candidate. Compare Flyway applied versions and checksums against the approved target and derive the expected migration-file digest from a separately verified copy. Never take the trusted digest or public key from an unverified candidate.
4. Use `node <trusted-verifier-path> check <approved-commit> <approved-schema-digest> <trusted-public-key.pem> <detached-signature.bin>` from the immutable candidate root. A failure blocks promotion. This verifies files against supplied evidence and does not query a live database. Recheck digests at handoff. Use the same process for the previous approved artifact. A schema mismatch blocks this automated check and requires an independently rehearsed recovery or forward fix.
5. Before promotion, rehearse a complete host restore and rollback with synthetic data. Validate both services, cookies, cross-tenant denial, subscriptions, multi-day events, ledger, closures and monitoring. A passing offline signature test alone cannot authorize deployment.

## M6 · New owner passphrases

New owner registration, invitation activation and reset require 15–128 Unicode code points and allow spaces. Existing hashes and the sign-in path are unchanged. The server checks a small offline list and predictable repetitions without transmitting passwords. It preserves the exact input for hashing. This is limited screening. Review a maintained compromised-password corpus and Unicode handling before claiming conformance with [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html). No operator or staff sign-in rule is relaxed.
