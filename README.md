# Shashwat Hardware HRMS

Shashwat Hardware HRMS uses the existing Express and MongoDB backend with a JWT-authenticated React/TanStack frontend. The original React application under `client/` is preserved and is not the active HRMS interface.

## Project layout

- `server/` — Express API and Mongoose models.
- `lovable-frontend/meridian-people-platform-main/` — TanStack Start frontend.
- `client/` — original React frontend; retained and not changed by this integration.

## Local development

Run MongoDB and configure `server/.env` from `server/.env.example`. Set a private random `JWT_SECRET` of at least 32 characters and a private 64-hex-character `FACE_ENCRYPTION_KEY`. Keep these values out of source control and logs. The default MongoDB database is `meridian_hrms`.

Start the API from the `server/` directory:

```powershell
npm run dev
```

Set `VITE_API_URL=http://localhost:5000/api` in the React/TanStack frontend environment, then start the frontend from `lovable-frontend/meridian-people-platform-main/`:

```powershell
npm run dev -- --host 0.0.0.0 --port 8080
```

The API allows the configured `CLIENT_URL` and `CORS_ORIGINS`; configure both for deployed origins. WebAuthn requires HTTPS in deployed environments. Localhost is suitable for local browser testing.

Do not run `server/src/seed.js` or the root `npm run seed` against `meridian_hrms`. The seed script creates synthetic accounts and sample records. The one-time Admin bootstrap has been removed; use the existing Admin account and the authenticated employee-creation workflow.

## Current integration status

| Area | Status |
|---|---|
| JWT login, current-user restore, password change and logout | Connected to Express |
| Employee directory and employee account creation/edit/deactivation | Connected; HR and Admin access enforced by the API |
| User listing and role changes | Admin API-backed |
| Attendance list, employee history, manual entry and correction review | Connected; configured company timezone is required for date-sensitive operations |
| Device authentication | WebAuthn API foundation exists; real platform authenticator and production-origin testing are still required |
| Face enrollment | Existing browser descriptor enrollment remains; consent versioning and production model controls are incomplete |
| Face attendance verification | Paused. `POST /api/face/verify-attendance` returns HTTP 503 until reviewed server-side matching and presentation-attack detection are available |
| Fingerprint attendance | Explicitly simulated only; it does not read a fingerprint or write attendance |
| Shifts, leave and overtime | API-backed foundations exist; leave accrual, holiday rules and full attendance integration remain incomplete |
| Payroll | Configurable salary structures and draft preview exist; statutory rules, approval/finalization and payslip generation are not enabled |
| Reports and notifications | Some operational summaries are API-backed; unsupported reports and notifications are marked unavailable |
| Native Android/iOS apps | Not implemented |

Unconfigured policies intentionally block the associated operation. Do not treat a successful build or unit test as a live integration test.

## Checks

Run backend tests from `server/`:

```powershell
npm test
```

Run frontend tests, type checking and production build from `lovable-frontend/meridian-people-platform-main/`:

```powershell
npm test
npx tsc --noEmit
npm run build
```

For end-to-end verification, use a dedicated, empty test database and test-only accounts. Do not point test workflows at `meridian_hrms`.
