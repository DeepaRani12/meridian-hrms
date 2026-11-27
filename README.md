# Meridian HRMS

A greenfield MERN people operations app with JWT authentication, employee records, attendance tracking, and privacy-conscious face attendance. The frontend uses React 18, Vite, Tailwind, and `@vladmandic/face-api`; the API uses Express, Mongoose, and MongoDB.

## Setup

Requirements: Node.js 18 or newer and npm. Start a local MongoDB server, or run `docker compose up -d mongo` from this folder.

1. Copy `server/.env.example` to `server/.env`. Replace `JWT_SECRET` with a long random value and `FACE_ENCRYPTION_KEY` with 64 hexadecimal characters (32 random bytes). Example: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
2. Copy `client/.env.example` to `client/.env` if the API is not at `http://localhost:5000/api`.
3. Run `npm run install:all` from the repository root. The client postinstall copies the required face models into `client/public/models`.
4. Run `npm run seed` to create sample users, then `npm run dev` to start the API and Vite client.

Open http://localhost:5173. Seed credentials:

| Role | Email | Password |
|---|---|---|
| Admin | admin@hrms.com | Admin@123 |
| HR | hr@hrms.com | Hr@123456 |
| Employee | aarav@hrms.com | Emp@12345 |

The seed also creates Diya Patel and Kabir Rao, both using `Emp@12345`. Change these demonstration passwords before exposing the app to a network.

## Project structure

```text
server/src/{controllers,middleware,models,services}
client/src/{components,context,hooks,pages,utils}
```

The seed creates admin, HR, and employee accounts. Employee creation returns a one-time temporary password. Employee deactivation is available to admins; HR can create and update employees. Attendance dates use the `Asia/Kolkata` business day.

## API overview

All endpoints except login and health require `Authorization: Bearer <token>`.

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/auth/login` | Public |
| GET | `/api/auth/me` | Signed in |
| POST | `/api/auth/change-password` | Signed in |
| GET/POST | `/api/employees` | Admin/HR |
| PATCH/DELETE | `/api/employees/:employeeId` | Admin/HR (delete admin only) |
| GET | `/api/attendance` | Admin/HR |
| GET | `/api/attendance/me` | Employee |
| POST | `/api/attendance/manual` | Admin/HR |
| GET | `/api/dashboard` | Admin/HR |
| POST | `/api/face/enroll` | Signed in (self) |
| DELETE | `/api/face/enroll/me` | Signed in (self) |
| DELETE | `/api/face/enroll/:employeeId` | Admin/HR |
| GET | `/api/face/status/me` | Signed in |
| GET | `/api/face/status` | Admin/HR |
| POST | `/api/face/challenge` | Signed in |
| POST | `/api/face/verify-attendance` | Signed in |
| GET | `/api/face/attempts?page=1&limit=20` | Admin/HR |

## Checks

Run backend unit tests with `npm test`. Build the browser app with `npm run build --prefix client`.

See [FACE_RECOGNITION.md](FACE_RECOGNITION.md) for enrollment, liveness, tuning, privacy, and troubleshooting guidance.
