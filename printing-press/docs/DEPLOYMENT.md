# Installation

Not installed anywhere yet. Basic steps, settings and restore are in the [README](../README.md).

## What the server needs

- A small VPS with Docker or Node.js 22.13+, and a disk that is kept (plan for the mockups: 100 MB each adds up)
- A domain with HTTPS in front, `TRUST_PROXY=1`, uploads allowed up to 160 MB
- One copy of the program running. Not Vercel or similar: their disk is not kept
- No separate queue, scheduler or cache: the program itself looks once a minute for alerts and messages to send. That is one more reason to run only one copy

## Accounts for sending

Without them everything works except sending by itself; staff can still send with their own WhatsApp or email program. Set them as environment variables
on the server, never in the program or its settings pages.

| Variable | Meaning |
|---|---|
| `SMTP_HOST`, `SMTP_PORT` | Mail server; port 465 or 587 (default) |
| `SMTP_USER`, `SMTP_PASS` | Login of the mail account |
| `MAIL_FROM` | Sender, such as `My Press <info@example.com>` |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | From a WhatsApp Business account at Meta |
| `WHATSAPP_VERSION` | Version of Meta's service, default `v26.0`. Meta retires old versions, so check it once a year |

Then open Automatic messages: enter the internet address of the system, send a test email, and switch on what should go out. WhatsApp also needs a
[template approved by Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview) for each message.

`SMTP_PLAIN=1` sends without encryption. It is only for a test server on the same machine.

## Upgrading

1. Download a backup from Settings.
2. Stop the program, install the new version, start it. The database upgrades itself.
3. Before upgrading it saves `press.db.v2.bak` next to the database (the number is the old version).

To go back: stop the program, delete `press.db`, `press.db-wal` and `press.db-shm`, rename the `.bak` file to `press.db`, and start the old version. Work saved after the upgrade is lost.

## Before going live

- Set the real press details, TRN and rates. Do not use the demo folder
- Keep daily backups on another machine, and test restoring one
- Watch free disk space and that the login page answers
