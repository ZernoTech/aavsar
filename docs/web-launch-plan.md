# Aavsar web launch plan for 1–8 January 2027

The target is a secure sign-in site for venue owners and employees. Venue discovery and public venue pages stay outside this release. ZERNO administration stays private. Start Android work after the web deployment is proven. January 8 is a decision date. There is no approval to publish, merge, spend money, change DNS or use client data in this plan.

## How much remains

The local MVP covers the two-day venue workflow, including staff assignments, stock, negotiated pricing, receipts and reporting. [Local security evidence](SECURITY_AUDIT.md) covers six review steps with outstanding operational checks. The remaining work is measured by the six launch gates below. None has complete evidence on a hosting account. Counting code or tests as a percentage of launch readiness would obscure this distinction.

| Target date in India | Gate | Completion evidence |
| --- | --- | --- |
| Jan 1–2 | 1. Confirm hosting and budget | Check the current Free plan, usable balance, expiry and EC2 eligibility in Mumbai. Verify MFA, select a private staging boundary and record a sustainable hosting decision. List expected recurring costs and the response to expiring credits. |
| Jan 2–3 | 2. Build private staging | A reviewed build starts on a patched host and isolated PostgreSQL with fresh credentials and no real customers. Verify secure restarts, resource limits and that the database, logs, ZERNO console and metrics are inaccessible to the public. |
| Jan 3–4 | 3. Connect the owner site | Test a trusted HTTPS endpoint, renewal, cookies, proxy restrictions, operator client certificate and controlled OTP and reset email delivery. Test from a second network. Confirm there is no public admin route or cached private API response. |
| Jan 4–5 | 4. Prove privacy and recovery | Review the retention and deletion procedure with an owner. Restore an encrypted off-host copy to an isolated host, reapply closures and confirm the other business and its ledger are intact. Time recovery, verify alerts and rehearse returning to an approved release. |
| Jan 5–6 | 5. Complete client acceptance with sample data | Run the two-venue checklist below. Verify staff permissions, competing bookings, receipt retries, settlement and performance on the selected hardware. Record who tested each item and any rejected results. |
| Jan 7–8 | 6. Approve or defer public web access | Review remaining security and privacy risks, host cost after credits, final signed artifacts, clean production database, DNS plan and rollback decision with the owner. Proceed only with separate release authorization. Check sign-in, error rate, readiness and logs after cutover. |

If a gate fails, keep the site private. Demonstrate the same workflow locally with sample data if hosting is delayed. Do not onboard paying clients or promise an uptime target until the hosting and recovery plans are funded and verified.

## Evidence needed before opening access

The [30-category checklist](SECURITY_AUDIT.md#all-30-application-security-categories) has 20 pending categories, five unverified, four outside the current system and one fixed locally. A pending category can include successful tests and a remaining operational check. These counts describe review coverage and cannot be used to count defects or estimate a percentage complete.

For gates 1–3, record the exact build, host patch level, database privileges, operator authentication and network controls. In parallel, complete the outstanding reviews for release secrets, browser rendering, database query handling, cross-origin policy and imported object data. For gates 4–6, link each remaining applicable audit item to dated results, a reviewer and a decision. Keep the site private if there is an unresolved high-risk issue, a missing critical check or no tested way to restore service.

## First hosting check

1. In the AWS project settings, open **Billing**. Recheck the plan, amount due, remaining credits and end date. An earlier screenshot showed the Free plan with $100 available and June 30, 2027 as the end date. Billing can change.
2. From the staging project, open **AWS Console → EC2 → Instance Types** in **Asia Pacific (Mumbai)**. Search for `m7i-flex.large`. Verify the Free Tier eligibility flag, regional availability and current Linux On-Demand price. Review estimated compute, storage, network and backup costs before launching anything.
3. Prefer a time-limited private rehearsal on an 8 GiB instance for the two Java services and PostgreSQL. Build elsewhere. An alternative 4 GiB instance needs memory and load validation. Close the review if AWS requires a paid upgrade or the costs do not fit the approved limit. A budget alert only reports spending. The project target is ₹0 out of pocket for testing.
4. When approved, isolate staging from the business website, local Windows database and production. Verify service-stop behavior. Disk and retained public addresses can keep consuming credits while compute is stopped. Record all retained resources and the date for a cost review.

### Estimated credit use

[AWS Mumbai price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv) dated 29 December 2026, shared Linux On-Demand. Both estimates assume one [public IPv4](https://aws.amazon.com/vpc/pricing/) at $0.005/hour and 30 GB of gp3 storage at $0.0912/GB-month prorated using 730 hours. Actual billing and credit eligibility depend on the account. These figures exclude data transfer, off-site backups, snapshots, email, logs, taxes, extra services and any second host.

| Instance | RAM | Compute per hour | 168 hours all three items | 730 hours all three items |
| --- | ---: | ---: | ---: | ---: |
| m7i-flex.large | 8 GiB | $0.10075 | $18.40 | $79.93 |
| c7i-flex.large | 4 GiB | $0.08479 | $15.71 | $68.28 |

[EC2 eligibility](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html) allows credits to be used. Under the [AWS Free plan](https://aws.amazon.com/free/free-tier-faqs/) the earlier of credit exhaustion and plan expiry can suspend access. With exactly $100 available and no other usage, the 8 GiB estimate lasts about 38 days of continuous use. Before real onboarding, agree on a sustainable plan and test an exit or migration before expiry.

## Deployment boundaries

- Preserve GoDaddy nameservers, the existing company site, `www` and email records. The proposed production hostname is `aavsar.zernotechnologies.com`. Keep the first rehearsal private. Review current records before changing any DNS entry.
- Serve the approved web bundle over HTTPS. Proxy only the intended owner API routes under `/api/` to the loopback runtime using verified backend TLS. Keep ZERNO, database, management paths and metrics private. Serve the operator interface separately with the required client certificate and individual account. Never use a preview server or local test sign-in on the host.
- Use separate service identities and protected state directories. Apply all reviewed migrations once with the maintenance identity. Start the runtime and platform with their respective restricted database accounts. Recheck grants and isolation after a restart. The current guard expects PostgreSQL on the same host at loopback. A different database topology needs separate design and testing.
- Use dedicated staging mail settings with controlled recipients. Keep real payment processing disabled. Do not copy developer secrets, test customers or local recovery material into a production database. Rehearse an empty production initialization.
- Provision an independent hosted backup job. The Windows task and OneDrive tests cover the configured local source only. Verify approved retention, off-host storage and independent recovery credentials. Rotate previously disclosed monitoring endpoints privately and test missed-run and recovery delivery. Follow [security operations](security-operations.md) and [hosted pilot checks](staging.md#before-a-hosted-pilot).
- If migration, readiness, access or ledger checks fail, stop public traffic, preserve the data and consult the rollback owner. Check schema compatibility and reconcile any writes made after the backup before restoring. A signed package alone cannot restore customer data. The earlier checkpoint used for the local file test predates the Step 5 validation fix and is unsuitable as a production fallback.

## Client walkthrough

1. Use two synthetic businesses. In the first, register an owner, sign in, create a restricted employee and record a two-day wedding enquiry. Reserve both dates after agreeing a ₹90,000 quote and recording a ₹30,000 advance. Confirm ₹60,000 outstanding.
2. Demonstrate that an overlapping booking on day two is refused while the other venue remains available. Log in as the employee, complete assigned work and return equipment. Confirm the restricted role cannot access unrelated money or personal records.
3. Enter the remaining ₹60,000 once. Refresh payment history and confirm two receipts, zero balance and the original advance balance at issue. Check the report against both sample collection records and confirm the second venue and ZERNO subscription are unchanged.
4. Repeat on a phone browser and desktop. Check print, exports, sign-out and the recovery procedure. Record defects and use only sanitized evidence.

## Android after successful hosting

The owner reports Google Play production access. Confirm the package identity and its production status in Play Console when mobile work starts. No Android project or signed bundle was found in the current repository. Plan a separate build, API/session integration, Android permission and storage review, signed bundle inspection, emulator tests and physical device testing.

Before store submission, review the privacy policy, Data safety declaration, reviewer access and [account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en). If account creation is offered, implement an in-app deletion request path and an outside-the-app web resource. Distinguish closing one person's account from closing an entire business. Document what must be retained, why and for how long. Check [Google's review schedule](https://support.google.com/googleplay/android-developer/answer/9859654?hl=en) separately. Existing production access does not guarantee a publishing date.
