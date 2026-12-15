# Machine users, device commands and diagnostic capture

This document covers how the HRMS discovers users stored on a ZKTeco attendance
machine, stores their machine credentials, requests a user list from the machine
and captures device traffic for diagnosis. It builds on the ADMS receiver
described in `zkteco-adms.md` and the mappings described in
`attendance-machines.md`.

> **Status:** these flows are verified only against tests that use synthetic
> payloads. They have **not** been verified on the ZAM180 MiniAC
> (serial JYK8250300141, Push Service 3.0.6S). See "Real-device verification"
> below before relying on them.

## What is stored

Each user the machine reports is stored as a `MachineUser` document. The pair
(serial number, device user ID) is unique.

| Field | Meaning |
| --- | --- |
| `deviceUserId` | The machine `PIN`. |
| `name`, `cardNumber`, `privilege`, `group` | Copied from the machine record when present. |
| `encryptedCredential` | The machine password (`Passwd`), encrypted. It is excluded from every query and JSON response by default. |
| `credentialPresent`, `credentialUpdatedAt` | Whether a credential has been received, and when. |
| `firstSeenAt`, `lastSeenAt` | When the machine first and last reported the user. |
| `status` | `pending` (not linked), `linked` or `ignored`. |
| `employee` | The linked HRMS employee, when linked. |

The following are **never** stored:

- Biometric templates. `FP`, `FACE`, `BIODATA`, `BIOPHOTO` and `USERPIC`
  records are counted and discarded.
- Plaintext credentials.

Machine users are never turned into HRMS employees automatically. An Admin has
to create or link each one. A machine password is never used as an HRMS login
password: employees created from a machine user receive a random temporary
password and must change it at first login.

## Credential encryption

- Algorithm: AES-256-GCM with a random 12-byte IV. The serial number and device
  user ID are bound as associated data, so a ciphertext cannot be moved to
  another user.
- Stored format: `v1:<iv>:<tag>:<ciphertext>`, each part base64-encoded.
- Key: the `MACHINE_CREDENTIAL_KEY` environment variable, 64 hexadecimal
  characters (32 bytes). It must differ from `FACE_ENCRYPTION_KEY`.
- Generate a key with:

  ```sh
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```

- Set the key as a secret environment variable on the backend service (for
  example in the Render dashboard). Never commit it.
- If the key is missing, malformed or the same as the face key, the server does
  not store machine credentials. The rest of the user record is still stored,
  and the server logs a count of rejected credentials (never the values). The
  machine users page shows a warning to Admins.
- If an upload has no password, or an empty one, the stored credential is left
  unchanged.
- Changing or losing the key makes existing credentials unreadable. They are
  replaced the next time the machine reports those users.

### Viewing a credential

Only an Admin can view a credential, by calling
`POST /api/attendance-machines/:machineId/users/:userId/credential` with a
`reason` (5–300 characters). Every attempt, successful or not, is written to the
audit log with the reason but never the value. The response is sent with
`Cache-Control: no-store`. HR users receive 403. The UI masks credentials until
an Admin reveals one.

## API

All routes are under `/api/attendance-machines`.

| Method and path | Roles | Purpose |
| --- | --- | --- |
| `GET /:machineId/users` | Admin, HR | List machine users with counts, `lastUserSyncAt` and whether credential encryption is configured. |
| `POST /:machineId/users/refresh` | Admin | Queue a `DATA QUERY USERINFO` command. Returns 409 if a request is already pending. |
| `POST /:machineId/users/:userId/link` | Admin | Link the user to an active employee. Creates the machine mapping and reprocesses stored punches for that device user ID. |
| `POST /:machineId/users/:userId/ignore` | Admin | Mark a pending user as ignored. |
| `POST /:machineId/users/:userId/create-employee` | Admin | Create an employee (the device ID becomes the employee code when it is numeric and free) and link it. |
| `POST /:machineId/users/:userId/credential` | Admin | Reveal a credential (audited, as described above). |
| `GET /:machineId/commands` | Admin | List recent device commands and their status. |
| `GET /:machineId/capture`, `PUT /:machineId/capture` | Admin | Read, or switch on and off, diagnostic capture (`{ "enabled": true }`). |

`GET /api/employees` takes `search`, `department`, `location`, `page` and
`limit` and filters on the server. `GET /api/employees/departments` (Admin and
HR) returns the department names for the filter.

## Device commands

1. An Admin clicks **Refresh users from machine**. The server stores a
   `DeviceCommand` with status `queued`. Only one query-users command can be
   pending per machine.
2. The next time the machine polls `GET /iclock/getrequest`, the server replies
   `C:<id>:DATA QUERY USERINFO` and marks the command `sent`.
3. The machine is expected to upload its users with
   `POST /iclock/cdata?table=OPERLOG` or `table=USERINFO`, and to report the
   result to `POST /iclock/devicecmd` as `ID=<id>&Return=<code>&CMD=DATA`.
   A return code of 0 or more marks the command `acknowledged`; a negative code
   marks it `failed`.
4. A command still `sent` after 10 minutes is marked `failed`.

Commands come only from authenticated Admin requests and a fixed whitelist.
Device payloads never create commands.

## Diagnostic capture

When an Admin starts a capture, the server records the iClock requests that the
machine sends: method, path, `table`, `SN`, body size, response status and a body
preview of up to 2 KB. Before a preview is stored:

- password values are replaced with `[REDACTED]`;
- template lines are replaced with `[biometric template record removed]`.

A capture stops after 30 minutes or 100 requests, whichever comes first, or when
an Admin stops it. Captured records are deleted automatically after 30 days by a
TTL index. Whether or not a capture is running, the server logs one JSON line
per iClock request (`event: iclock.request`) with no body content.

## Indexes created on deployment

The server creates these indexes at startup, through Mongoose autoIndex and
`createIndexes()`:

- `machineusers`: unique `{serialNumber, deviceUserId}` and
  `{machine, status, deviceUserId}`.
- `devicecommands`: unique `commandId`, unique sparse `pendingKey`, and
  `{machine, status, createdAt}`.
- `devicecommandcounters`: `_id` only.
- `machinetrafficcaptures`: `{machine, receivedAt: -1}`, plus a TTL index on
  `receivedAt` (30 days).

All of these collections are new and empty, so building the indexes cannot fail
on existing data. Deployment still needs the usual approval for index changes.

## Real-device verification (not yet done)

1. With a capture running, check whether the machine uploads users as
   `OPERLOG` lines (`USER PIN=...`) or through a `USERINFO` table, and whether the
   parser's tab- or space-separated formats match what it sends.
2. Check whether Push Service 3.0.6S accepts `DATA QUERY USERINFO`, and what it
   sends to `/iclock/devicecmd`. Some firmware only uploads users after a change
   on the machine, or needs a different command.
3. Check whether `Passwd` is sent at all. Some firmware never pushes passwords.
4. Check that uploads containing face templates stay under the 64 KB body
   limit. Larger uploads receive 413 and are not processed.
5. Check whether the machine is in AC-push or TA-push mode. Table names may
   differ between the two.
