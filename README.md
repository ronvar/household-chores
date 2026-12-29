# Household Chores

A responsive chore-management app for a shared household, with recurring assignments, effort balancing, preferences, trades, and push reminders.

## Features

- Calendar and list views, with each device remembering its preferred view and person.
- Weekly, biweekly, monthly, every-two-months, and selected-day schedules.
- A Today screen with a direct completion action, plus separate completion windows for repeated chores.
- Effort-based assignment balancing with preferences and recent chore and trade history.
- Fresh schedules generate each turn independently. Missed turns remain in History and stay out of the active queue.
- Confirmed completion, undo, per-person progress, and local-time completion history.
- Trades that require acceptance, identify specific turns, and reject expired windows.
- Administrator-managed people, approvals, chore editing, individual reassignment, and a weekly reset.
- Installable Home Screen app with Web Push reminders.

## Interface

The overview has Simple, People, and Quick Filters layouts. Simple always uses standalone chore cards, even when the device previously selected Calendar. Calendar/List remains available in People and Quick Filters. Layout, Calendar/List, person, and appearance choices are remembered on the device. Appearance follows the system unless Light or Dark is selected in Me or the header.

Chore cards use prominent relative deadlines, background chore icons, and subtle status glows, without point totals. Swipe right to reveal completion or reopening, and left to propose a trade. A full completion swipe still asks for confirmation. Keyboard and screen-reader actions remain available. Ready to do starts expanded; upcoming, missed turns, and completed records are separate collapsible sections. Completion history defaults to this week and can show each of the previous four weeks individually.

Effort values still drive fair allocation and remain editable in Household. Trade pickers show the owner, precise deadline, and completion window for each occurrence. The catalog supports search and schedule filters.

See [the interface implementation notes](docs/interface-notes.md) for the reference-to-production decisions and verification scope.

## Technology

React, TypeScript, Vinext/Vite, Cloudflare Workers, D1, Drizzle, and Web Push. The reminder service is a separate Worker under `reminder-worker/`.

## Local development

Requires Node.js 22.13 or newer.

```sh
npm ci
npm run dev
```

The development server normally starts on port 5173. Copy `.dev.vars.example` to ignored `.dev.vars` and configure the needed values. The development platform integration includes a loopback-only test identity; production administrator access must use a verified identity matching `RON_APPROVER_EMAIL`.

```sh
npm run build
npm run start -- --port 8788
```

Apply the schema migrations in `drizzle/` to a local D1 database before using household data. Local databases and hosted databases are separate. Never replay already-applied migrations.

## Configuration

- `RON_APPROVER_EMAIL`: verified administrator email.
- `VAPID_PUBLIC_KEY`: public Web Push key shared by the app and reminder Worker.
- `REMINDER_WORKER_URL`: deployed reminder Worker URL.
- `REMINDER_WORKER_SECRET`: secret used by the app to authenticate to the reminder Worker.

The reminder Worker also requires `SYNC_SECRET` (matching `REMINDER_WORKER_SECRET`), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `HOUSEHOLD_SITE_URL` pointing to the app's HTTPS origin.

Set secrets through the deployment environment or Worker secret commands, never in tracked files. Create your own D1 databases and replace the placeholder database ID in `reminder-worker/wrangler.jsonc`. The hosting manifest retains the logical `DB` binding but does not contain the original deployment's project ID.

Apply `reminder-worker/schema.sql` to the reminder database before deploying the reminder Worker. Its cron checks every 15 minutes and sends a turn-start notification to each subscribed device when a chore becomes available, beginning at 9am in that device’s timezone and retrying through 8pm. Each notification names the chore and its household-calendar deadline. Completed, future, and locked turns are excluded. Delivery records prevent repeated turn-start messages without affecting due-day reminders; failed pushes can retry on a later check.

## Authentication and hosting

Selecting a person identifies this device's chore view; it is not account authentication. Administrator actions separately require the hosting platform's verified identity. The server-side authentication adapter and reserved sign-in routes are retained so those checks remain intact. Deploying outside the original platform requires integrating an equivalent verified identity provider; do not remove the administrator check.

This repository contains application source only. It does not contain household database contents, profile uploads, push subscriptions, credentials, or the original hosting account's configuration. Importing the repository does not move the existing live site or automatically synchronize future changes to it.

## Scheduling and progress

The household week begins Monday at 9am in America/Los_Angeles, including daylight-saving changes. Missed turns close after their deadlines and stay in History for the current and previous four weeks. Each scheduled turn has its own slot, so a missed or already-generated turn does not block the next one. Anyone who already did the work can use **History → Missed → I covered it** within seven days. The person who did the work gets completion credit and the original assignee keeps the miss. Selected-day occurrences have independent completion windows and can belong to different people. Ron can use **Household → Reassign chores → Reset week** to replace open assignments for the remaining deadlines. Missed turns and completed work remain in history.

Weekly progress includes current-week assignments and older chores completed during that household week, once per assignment. Completion history records the actual completer and displays device-local timestamps. Older records remain in History.

## Reminders

The reminder Worker checks the live board through the secret-authenticated reminder view using the same completion-eligibility rules as the interface. Completed chores, unopened windows, and locked missed turns do not inflate the notification or badge count. If the board cannot be verified, delivery is skipped instead of using stale counts.

Due-day reminders run at 10am, 2pm, and 6pm in each device's timezone. Delivery slots are claimed per subscription to avoid duplicates. The next 15-minute check can retry a rejected send in the same hour. In **Me → Notifications**, you can send a test and see the last scheduled reminder the push service accepted. Device notification and Focus settings control presentation.

For existing deployments, apply `0011_chore-recovery.sql` through the app database’s migration workflow. Reapply the reminder Worker’s idempotent `schema.sql` to create its delivery status table. Deploy the web app with the authenticated reminder view before deploying the updated reminder Worker.

## Apple app

The SwiftUI client lives in [apple/](apple/README.md). It shares the web backend and API contract. Run `npm run sync:swift` after changing the contract. The generator updates Swift models and action payloads. UI behavior belongs in the React and SwiftUI screens, with shared business rules on the server. See [AGENTS.md](AGENTS.md) for the workflow to follow when adding features.

## Project structure

- `app/`: household UI, API routes, and authentication adapter.
- `lib/`: shared scheduling and completion rules.
- `db/` and `drizzle/`: schema and migrations.
- `public/`: app icons, manifest, and service worker.
- `reminder-worker/`: push subscriptions and scheduled reminder delivery.
- `docs/ui-verification.md`: release verification checklist.

Third-party license notices are retained alongside their corresponding files.
