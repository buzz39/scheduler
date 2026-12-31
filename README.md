# LINKFLOW

**LinkedIn and Facebook scheduling that runs itself.** Plan a week of posts in one sitting, queue
them at 10:00 AM in your timezone, and let the publisher deliver them through the official LinkedIn
and Facebook APIs — with retries, audit logs, and no duplicate posts.

LINKFLOW is a Next.js application on AWS: an Amplify backend (Postgres with Row Level Security,
sign-in, data API), media in S3, and a Lambda publisher woken by EventBridge Scheduler.

---

## Table of contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Database](#database)
- [The 7- and 30-day workflows](#the-7--and-30-day-workflows)
- [Pages and per-page analytics](#pages-and-per-page-analytics)
- [Workspaces and collaborators](#workspaces-and-collaborators)
- [Publishing engine](#publishing-engine)
- [Security model](#security-model)
- [Demo and mock modes](#demo-and-mock-modes)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Documentation](#documentation)
- [Limitations](#limitations)

---

## What it does

- **Connect LinkedIn** through the official OAuth 2.0 Authorization Code flow. Publish as a
  personal profile (`w_member_social`) or an authorized company page (`w_organization_social`).
- **Connect Facebook Pages** through Facebook Login. Meta's Graph API only allows automated posting
  to Pages (never personal profiles), so LINKFLOW imports the Pages your role can publish to and
  publishes with `pages_manage_posts`.
- **Schedule Facebook Reels.** Attach an MP4 or MOV (vertical 9:16, 3–90 seconds, up to 200 MB) in
  the composer and target a Facebook Page; the post text becomes the caption. The weekly/monthly
  planner and LinkedIn take images only.
- **Schedule Instagram Reels** from the composer, through the same Facebook connection. Needs an
  Instagram Business or Creator account linked to a Page, and `INSTAGRAM_ENABLED=true`.
- **Post video to LinkedIn** (MP4, profile or company page) from the composer.
- **Group accounts by brand** and publish or schedule one post to all of them; each account gets
  its own status and retry.
- **Schedule YouTube Shorts** from the composer, after connecting your channel.
- **Add a cover image to a video** in the composer, or with `cover_upload_id` from Claude. It is
  sent to Instagram, Facebook, LinkedIn and YouTube. YouTube only accepts it from a phone-verified
  channel. A cover that a platform refuses is logged and does not stop the post.
- **Write a week or a month in one sitting.** The planner takes either seven or thirty posts, one
  per day, with a shared default time (10:00 AM by default) and per-day overrides.
- **Schedule all of them in one click.** Timestamps are computed in your timezone (Asia/Kolkata by
  default) and stored in UTC.
- **Publish automatically.** The publisher wakes when a post is due, claims it atomically and
  publishes it via the LinkedIn Posts API or the Facebook Graph API.
- **Track everything.** Dashboard charts, status ring, upcoming queue, publishing history, and
  immutable attempt logs.
- **See each page on its own.** The Pages view gives every Facebook Page and LinkedIn company page
  its own dashboard — published, pending and failed counts, lifetime likes/comments/shares, and the
  posts behind those numbers. The dashboard and All posts filter down to one page in a click.
- **Stay in control.** Pause the queue, resume it, reorder slots, retry failures, cancel, duplicate,
  or drag posts to another day on the calendar.
- **Work with collaborators.** Invite teammates by email from Settings. Editors see the same
  accounts, plans, posts, calendar and analytics as the owner — and can publish too. Owners manage
  members and roles; everyone can switch between workspaces they belong to.
- **Premium UI.** Light and dark themes, responsive layout, loading skeletons, empty states, and
  clear error surfaces.

### Status model

| Status | Meaning |
| --- | --- |
| `draft` | Written but not scheduled. |
| `scheduled` | Queued with a UTC `scheduled_for` timestamp (may include a retry `next_retry_at`). |
| `processing` | Atomically claimed by a worker and currently being delivered. |
| `published` | The provider accepted the post; `provider_post_id` and URL are stored. |
| `failed` | Terminal failure after retries or a non-retryable provider error. |
| `cancelled` | Deliberately stopped. Content is kept so it can be duplicated or retried. |

---

## Architecture

```
Browser ── Next.js on Amplify (server components + server actions)
              ├── Amplify auth (email + password, verified addresses)
              ├── Amplify data API → Postgres + RLS
              ├── S3 (presigned uploads and reads)
              └── wakes the publisher when what is due changes

EventBridge Scheduler ── Lambda publisher (functions/publisher)
              ├── claim_due_posts()  (FOR UPDATE SKIP LOCKED, pause-aware)
              ├── decrypt tokens, refresh when near expiry
              ├── LinkedIn Posts API / Facebook Graph API
              ├── mark_post_published() / mark_post_failed() + publishing_logs
              └── books its next wake-up from next_due_at()
```

The browser only ever talks to this app and, for file uploads, to S3. An idle app leaves the
database asleep: there is no every-minute poll, only the next due time and a six-hourly sweep.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 15 (App Router, React 19, server actions) |
| Language | TypeScript (strict) |
| Styling | Tailwind CSS v4 + shadcn/ui-style primitives on Radix |
| Validation / dates | Zod, `date-fns` + `date-fns-tz` |
| Backend | AWS Amplify (auth, Postgres, data API), S3, Lambda, EventBridge Scheduler |
| Tests | Vitest, plus SQL assertions for RLS and the engine |

---

## Quick start

```bash
npm install
```

For a tour with no backend (read-only sample data):

```bash
LINKFLOW_DEMO_MODE=1 npm run dev
```

To run against a real backend, deploy one as described in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md),
or use Amplify's local backend (`aws amplifygen3 local run`, needs Docker).

---

## Environment variables

| Variable | Set by | Purpose |
| --- | --- | --- |
| `AMPLIFY_BACKEND_URL`, `AMPLIFY_BACKEND_PUBLISHABLE_KEY` | Amplify | Where the backend is. |
| `BUCKET_NAME`, `BUCKET_REGION` | Amplify S3 integration | Media storage. |
| `TOKEN_ENCRYPTION_KEY` | `scripts/setup-aws.mjs` | Encrypts provider tokens (app and publisher). |
| `PUBLISHER_URL`, `CRON_SECRET` | `scripts/setup-aws.mjs` | Waking the publisher. |
| `NEXT_PUBLIC_APP_URL` | `scripts/setup-aws.mjs` | Public origin for OAuth redirects and email links. |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | you | LinkedIn app. |
| `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` | you | Meta app (optional). |
| `LINKFLOW_DEMO_MODE`, `LINKEDIN_MOCK_MODE`, `FACEBOOK_MOCK_MODE` | dev only | Fixtures and simulated publishing. Blocked in production. |

Full template with the optional overrides: [`.env.example`](.env.example).

---

## Database

The schema is in [`migrations/`](migrations). Change it by adding a new migration file, never by
editing an applied one. There is no sign-up trigger: a user's profile and personal workspace are
created by `ensure_personal_workspace()` on their first visit.

---

## The 7- and 30-day workflows

1. **Connect** — `/accounts` → *Connect LinkedIn*. Tokens are encrypted by the server before they
   are stored; the browser never sees them.
2. **Plan** — `/planner` for seven days or `/planner/month` for thirty. Choose target, start date
   (defaults to next Monday), plan name, and default time (10:00 AM). Write up to seven or thirty
   posts; empty days are skipped.
3. **Schedule all** — one server action validates every entry, converts each wall-clock time to UTC,
   and inserts the posts as `scheduled`.
4. **Publish** — the publisher wakes at the next due time. Failures retry with exponential backoff.
5. **Track** — `/dashboard`, `/queue`, `/calendar`, and `/posts` show status.

Other entry points:

- `/composer` — single post with preview, media upload, alt text, draft/schedule/publish-now.
- `/queue` — next open slots, pause/resume, reorder, promote drafts, up to four daily slots.
- `/calendar` — month/week/day views with drag-and-drop day rescheduling.
- `/settings` — profile, timezone, default time and days, theme, queue pause, members and invites.

---

## Pages and per-page analytics

A workspace can connect several Facebook Pages and LinkedIn company pages. Each page gets its own
row in `posts.social_page_id`, so the numbers never mix:

- **Pages** (`/pages`) — every page with published, pending and failed counts, lifetime
  likes/comments/shares, role and "ready to publish" state. Click through for the full view.
- **Page dashboard** (`/pages/[pageId]`) — the page's stats, 7-day activity, engagement totals,
  queued posts, recent publishing and the complete post history.
- **Filters** — the main dashboard and All posts accept `?target=accountId|pageId` and remember the
  choice in the URL. The same value is a valid `?target=` for the composer, so "New post" from a page
  dashboard opens with that page already selected.

Engagement is written only by the publishing worker through the service role: it refreshes
recently published posts whenever it runs (at least every six hours) with the LinkedIn Social Actions API or the Facebook Graph
API. The database trigger keeps `like_count`, `comment_count` and `share_count` engine-owned, so a
browser cannot fake its own metrics. Impressions and reach are not fetched — they require Meta's
`read_insights` permission and LinkedIn's page analytics products.

---

## Workspaces and collaborators

Everything in LINKFLOW belongs to a **workspace**, not to a single account:

- Every user gets a personal workspace on signup.
- Inviting someone from **Settings → Members & collaborators** adds them to your workspace. Existing
  users join immediately; a new email is accepted automatically when that person signs up with it.
- Members with the **editor** role see and edit the same accounts, plans, posts, media, queue and
  analytics as the owner, and can publish. **Viewers** are read-only.
- Only the **owner** can invite people, change roles, or remove members.
- The workspace switcher in the sidebar moves a user between their personal workspace and any
  workspace they have joined.

Workspace roles are enforced by Row Level Security (`is_workspace_member`, `can_edit_workspace`,
`is_workspace_owner`). The publisher uses the **account owner's** token and page, so a collaborator
can publish to an account the owner connected. Invites are accepted only for a verified address.

---

## Publishing engine

- The app wakes the publisher (its function URL, with the `x-cron-secret` header) after anything that
  changes what is due. That call only books the next run; publishing happens on the scheduled,
  IAM-authorised invocation.
- `claim_due_posts(worker, limit)` selects at most 20 due posts with `FOR UPDATE SKIP LOCKED`,
  increments `attempt_count`, sets `status = 'processing'`, and stamps `locked_at` / `locked_by`.
  Paused queues are skipped. Posts abandoned by a crashed worker for more than 15 minutes are
  requeued or terminally failed.
- The worker refreshes the access token when it is within five minutes of expiry, using the refresh
  token and the LinkedIn token endpoint.
- **Success** is recorded only if the post is still `processing`
  (`mark_post_published` returns row count 1). Provider post ids are unique per account, so a second
  worker cannot create a duplicate row.
- **Failure** is classified:
  - Non-retryable: `invalid_token`, `expired_token`, `app_access_blocked`, `missing_permissions`,
    `duplicate_post`, `invalid_content` → `status = 'failed'`.
  - Retryable: `rate_limited`, `network_error`, `linkedin_server_error`, image upload failures →
    back to `scheduled` with `next_retry_at = now + min(2^(attempt-1) × 60s, 1h)`.
- Every attempt writes a `publishing_logs` row. See [docs/publishing-model.md](docs/publishing-model.md)
  for the full state machine and error table.

---

## Security model

- **RLS everywhere.** Signed-in users only reach their workspaces' rows. The full-access client
  (requests signed with the server's AWS role) is used only in server code and the publisher.
- **Tokens encrypted.** AES-256-GCM before storage, bound to the account id. `social_tokens` has no
  grants for signed-in users, and its RPCs are for server code only.
- **OAuth hardening.** A random `state` stored server-side with an expiry, and a strict callback that
  validates and consumes it before exchanging the code. LinkedIn's token endpoint rejects the
  exchange with `invalid_client` whenever a PKCE `code_verifier` is sent, so LINKFLOW deliberately
  does not use PKCE; the client secret stays server-side and the state row makes the code single-use.
- **Engine fields are protected.** A trigger blocks browser clients from writing
  `provider_post_id`, `published_at`, `attempt_count`, `locked_at`, retry fields, or creating posts
  directly in `processing`/`published`.
- **Private media.** The S3 bucket is private; uploads go under `${userId}/…` through a presigned
  POST with a size and type limit, and reads use one-hour signed URLs.
- **No fake success.** Mock results are recorded with `is_mock = true` and a `mock_` provider id, and
  the UI labels them. Production + mock is a hard error.

---

## Demo and mock modes

| Mode | Env | What it does | Safety |
| --- | --- | --- | --- |
| Demo | `LINKFLOW_DEMO_MODE=1` | Read-only fixtures for the whole dashboard without a backend. Actions return a clear demo error. | Disabled when `NODE_ENV=production`. |
| Mock publishing | `LINKEDIN_MOCK_MODE=true` | Full workflow against a real backend, but LinkedIn calls are simulated. Posts are marked `is_mock`. | Disabled in production and refused by the publisher when `LINKFLOW_ENV=production`. |
| Mock Facebook | `FACEBOOK_MOCK_MODE=true` | Same workflow, but Facebook Graph calls are simulated. Posts are marked `is_mock`. | Disabled in production and refused by the publisher when `LINKFLOW_ENV=production`. |

With mock mode on and no `LINKEDIN_CLIENT_ID` / `LINKEDIN_CLIENT_SECRET`, `/accounts` shows
**Connect mock LinkedIn**. It writes a clearly labelled `mock_member_…` account and a dummy token
through the real `store_social_tokens` RPC, so scheduling, the queue, the publisher can
be tested end-to-end without a LinkedIn app. The **Mock** badge and banner stay visible.

Facebook works the same way: `FACEBOOK_MOCK_MODE=true` adds **Connect mock Facebook**, which creates
a mock member plus a mock Page. Mock publishing is decided per post provider, so one platform can be
simulated while the other publishes for real.

Mock *accounts* are recognised by their `mock_member_…` / `mock_facebook_…` id, so a post aimed at
one is always simulated — even on the hosted worker, where the env flags above are refused. That
makes a local UI against a hosted database usable for testing without ever touching Meta or
LinkedIn.

Neither mode ever claims to be real publishing. The UI shows a banner in both cases.

---

## Scripts

```bash
npm run dev              # Next.js dev server
npm run build            # Production build
npm run start            # Serve the production build
npm run lint             # ESLint (next/core-web-vitals + typescript)
npm run typecheck        # tsc --noEmit
npm run test             # Vitest unit/integration suite
npm run test:watch       # Vitest in watch mode
npm run test:coverage    # Coverage report
npm run build:publisher  # Bundle the Lambda publisher
npm run verify:workflow  # End-to-end workflow verification script
```

---

## Project structure

```
src/
  app/                    # Pages and API routes
  components/
  lib/
    actions/  auth/       # Server actions
    backend/              # Amplify auth and data clients
    data/                 # Server-side read layer
    tokens/               # Token encryption
    storage.ts            # S3
migrations/               # Database schema
functions/
  publisher/              # Lambda publisher and the shared provider code
  template.yaml           # Its AWS resources
scripts/                  # setup-aws.mjs, verify-workflow.ts
tests/                    # Vitest, and SQL checks in tests/db
docs/
```

---

## Documentation

- [Deployment](docs/DEPLOYMENT.md) — AWS setup, operations and limits.
- [Testing](docs/TESTING.md) — unit, SQL, and workflow checks.
- [LinkedIn app approval](docs/LINKEDIN_APPROVAL.md) — scopes, products, and company page access.
- [Facebook setup](docs/FACEBOOK_SETUP.md) — Meta app, redirect URI, App Review, and troubleshooting.
- [Publishing model](docs/publishing-model.md) — state machine, retries, idempotency.

---

## Limitations

- Real publishing requires an approved LinkedIn app. Company page publishing additionally requires
  the Community Management API and an Administrator or Content Admin role on the page.
- Facebook publishing is **Pages only** — Meta's Graph API cannot post to personal profiles. Live
  publishing needs `pages_manage_posts` through App Review + business verification, and a Page role
  that allows creating content.
- LinkedIn access tokens are long-lived (typically 60 days); refresh tokens are used when available.
  When both expire, the account must reconnect.
- Sign-in is email and password only; social sign-in is not set up.
- No impression or reach analytics: LINKFLOW syncs likes, comments and shares per published post, but
  not LinkedIn/Facebook impressions, reach or audience demographics.

## Showing posts in another dashboard

`GET /api/feed` with the same `Authorization: Bearer lf_…` key returns failed, scheduled and recently
published posts and engagement per profile. Give a dashboard a **read-only** key (Settings): it reads
this feed and is refused by the MCP server, so it can't post. Keep keys on a server, never in a web
page.

## Posting from Claude

`/api/mcp` is a remote MCP server. Create a key under **Settings, Post from Claude**, then add the
address as a custom connector with the request header `Authorization: Bearer <key>`, or run
`claude mcp add --transport http linkflow <app-url>/api/mcp --header "Authorization: Bearer <key>"`.
A key acts as its owner in the workspace it was made in. Claude can upload a file it can read with
`upload_media`, if it can run commands and reach the media bucket. Otherwise save the file as a draft
in the app and ask Claude to reuse that draft.
