# Installation

Not installed anywhere yet. Basic steps, settings and restore are in the [README](../README.md).

## What the server needs

- A small VPS with Docker or Node.js 22.13+, and a disk that is kept (plan for the mockups: 100 MB each adds up)
- A domain with HTTPS in front, `TRUST_PROXY=1`, uploads allowed up to 160 MB
- One copy of the program running. Not Vercel or similar: their disk is not kept
- No separate queue, scheduler or cache is needed today

## Upgrading

1. Download a backup from Settings.
2. Stop the program, install the new version, start it. The database upgrades itself.
3. Before upgrading it saves `press.db.v2.bak` next to the database (the number is the old version).

To go back: stop the program, delete `press.db`, `press.db-wal` and `press.db-shm`, rename the `.bak` file to `press.db`, and start the old version. Work saved after the upgrade is lost.

## Before going live

- Set the real press details, TRN and rates. Do not use the demo folder
- Keep daily backups on another machine, and test restoring one
- Watch free disk space and that the login page answers
