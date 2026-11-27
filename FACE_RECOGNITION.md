# Face attendance

## Architecture

Face detection and descriptor extraction run in the browser with `@vladmandic/face-api`. The client submits only five 128-number enrollment descriptors; it never submits frames or photos. The API encrypts the JSON descriptor array with AES-256-GCM and stores the ciphertext in `FaceProfile`. During verification it decrypts in memory, compares the submitted descriptor against the five samples using Euclidean distance, and records a `FaceAttemptLog`. Attendance identity always comes from the signed-in JWT.

The API issues a random, user-bound challenge with a configurable expiry and atomically marks it used during verification. The browser prompts for a blink or head turn using the 68 facial landmarks before it sends a descriptor. Since liveness signals are detected on the client, this is a deterrent against casual photo replay, not bank-grade or hardware-backed liveness security. A determined attacker can modify a browser client; use stronger supervised verification for high-risk decisions.

## Setup and configuration

Follow the root [README setup](README.md). Web camera access requires HTTPS in deployed environments; `localhost` is permitted for local development. Configure these server variables:

| Variable | Default | Purpose |
|---|---|---|
| `FACE_MATCH_THRESHOLD` | `0.5` | Maximum Euclidean distance to accept a match |
| `FACE_ENCRYPTION_KEY` | none | 32-byte AES key, represented as 64 hex characters |
| `FACE_CHECK_COOLDOWN_MINUTES` | `5` | Minimum interval between attendance actions |
| `CHALLENGE_TTL_SECONDS` | `60` | Challenge lifetime |

Never reuse the sample key shown in `.env.example` in production. Back up the encryption key securely; encrypted descriptors cannot be decrypted without it.

## API details

- `POST /api/face/enroll`: `{ "consent": true, "descriptors": [[128 finite numbers], ...] }` (exactly five descriptors).
- `DELETE /api/face/enroll/me` deletes the current user's profile. Admin/HR can delete with `DELETE /api/face/enroll/:employeeId`.
- `GET /api/face/status/me` and admin/HR `GET /api/face/status` report enrollment state.
- `POST /api/face/challenge` returns a challenge ID, movement type, and expiry.
- `POST /api/face/verify-attendance`: `{ "descriptor": [128 finite numbers], "challengeId": "..." }`. The server picks check-in or check-out based on today's `Asia/Kolkata` attendance.
- Admin/HR can query `GET /api/face/attempts?page=1&limit=20` for the audit trail.

## Threshold tuning

Lower values are stricter and may reject legitimate users; higher values accept more variation and increase false-match risk. Start at `0.5`, then evaluate in the actual camera and lighting conditions with consented users. A range around `0.45–0.6` is a tuning guide, not a universal guarantee. Check false accepts and false rejects before changing the threshold.

## Privacy and retention

Enrollment requires explicit consent in the UI. Face descriptors are biometric data and should be treated as sensitive personal data. Before deployment, have counsel assess applicability of India's Digital Personal Data Protection Act and related rules, document purpose and retention, provide an accessible withdrawal path, limit access, secure backups, and delete profiles when consent is withdrawn or employment ends. This demo supports deleting enrollment, but the organization remains responsible for retention policies and legal compliance. Audit logs retain attempt metadata, not descriptors.

## Troubleshooting

- **Models do not load:** rerun `npm run install:all`; confirm the model files exist under `client/public/models` and that Vite serves `/models`.
- **No camera or permission denied:** choose a camera in browser settings and grant site access. Camera access needs HTTPS outside localhost.
- **Low confidence or dim video:** face a light source, clean the lens, and center one face.
- **Challenge expired:** start a fresh check; challenges are one use and expire quickly.
- **Encryption key error:** set `FACE_ENCRYPTION_KEY` to 64 hex characters and keep the same key used to encrypt existing profiles.
- **MongoDB unavailable:** start the local service or `docker compose up -d mongo`, and verify `MONGO_URI`.
