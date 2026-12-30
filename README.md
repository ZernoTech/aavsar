# aavsar

Read the [complete Aavsar project and operations guide](AAVSAR.md) for installation, the booking lifecycle, permissions, testing and remaining work.

Aavsar is ZERNO Technologies’ multi-tenant SaaS for the internal operations of banquet halls and event venues.

Start with the [product vision and operational MVP](docs/product-vision.md). It defines the end-to-end event workflow, tenant boundaries and scope for future work.

Run **Check Aavsar Health.cmd** after startup. See [service checks and monitoring](docs/monitoring.md) for troubleshooting and staging setup.

Run **Check Aavsar Staging.cmd** to rehearse a release privately on Windows. The [staging guide](docs/staging.md) covers the two-business booking test, isolated restore, database outage and remaining checks before hosting.

Run **Configure Aavsar Backup.cmd** once to create and test the first local archive and schedule daily backups. Read the [backup and recovery guide](docs/backup-recovery.md) before setup.

The scheduled backup uses the saved ZERNO Gmail inbox for [backup and OneDrive failure alerts](docs/backup-recovery.md#zerno-failure-alerts). Open **Aavsar Backup.cmd** and press **1** to check status or **A** to send a test notice.

To detect a missed run even when the PC is off, [connect an independent backup monitor](docs/backup-recovery.md#independent-monitoring-for-missed-backups) using menu option **B**.

Use **P** in **Aavsar Backup.cmd** to preview [automatic OneDrive retention](docs/backup-recovery.md#automatic-onedrive-retention). Enable with **R** to keep 30 days and at least seven verified copies, or stop cleanup with **X**.
