# ZKTeco ADMS push receiver

The receiver accepts registered, active serial numbers only:

- `GET /iclock/cdata` validates the serial and records `lastSeenAt` as a successful handshake.
- `POST /iclock/cdata?SN=...&table=ATTLOG` accepts bounded UTF-8 tab-separated attendance rows.
- `GET /iclock/getrequest` and `/iclock/devicecmd` return an empty acknowledgement. No payload or stored command is executed.

The parser currently handles the common six-column `PIN / Time / Status / Verify / Workcode / Reserved` ATTLOG layout. Its code explicitly marks the exact Push Service 3.0.6S format and verification-code meanings as requiring confirmation on the ZAM180. The simulator verifies this implementation's expected format, not the terminal's firmware behavior.

The unique serial/user/device-time key prevents duplicate raw rows. On a repeated delivery, an already-processed row is marked `duplicate` while its immutable raw line and attendance link are retained; an unprocessed or review row stays in its current state. Rate-limit counters use per-process memory stores, so horizontally scaled deployments need a shared rate-limit store.

## What the automated tests confirm

All receiver tests use mocked models, in-memory Express requests, or local loopback HTTP; they do not connect to Atlas or a real device. They cover serial rejection, handshake-only connection timestamps, deduplication, chronological processing of late batches, mapped attendance through `recordAttendancePunch`, unmapped review and retry, clock drift, PIN confidence flags, payload-size/field validation, rate limits, absence of face-template fields, and Admin/HR versus employee route access.

## What still needs the real device

Before production attendance is trusted, test the ZAM180 (serial `JYK8250300141`, firmware 4.0.9, Push Service 3.0.6S) with a test employee and location. Confirm its actual handshake/acknowledgement exchange, ATTLOG column order and line endings, check-in/check-out status codes, face/card/PIN verification codes, configured device timezone, offline batch and retry behavior, and whether the device can connect over HTTPS. The receiver deliberately does not collect fingerprint or face templates.

## Render HTTP/HTTPS risk

Use the public HTTPS Render URL and port 443 only if the device validates and supports the TLS certificate. Render terminates public TLS at its edge; the terminal must still initiate HTTPS to that public endpoint. Do not expose this receiver over plain public HTTP: serial numbers are identifiers, not credentials, so an unencrypted connection permits attendance data disclosure or spoofed punches. If this firmware cannot use HTTPS, use a secured private network/VPN or a trusted on-premises gateway that forwards over TLS; do not make an unencrypted public endpoint the workaround. Confirm Render's redirect and path behavior with the terminal before enabling it.

To send a local test batch, use a registered serial and mapped device user ID:

```powershell
node server/scripts/simulate-zk-device.js --url http://127.0.0.1:5000 --serial JYK8250300141 --user-id 1001 --duplicate --late-batch
```

The simulator refuses non-local URLs unless `--allow-remote` is explicitly supplied.
