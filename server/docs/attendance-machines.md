# Attendance machine integration status

The current implementation provides an Admin-managed machine registry, HR read-only
access, work-location and time-zone assignment, per-machine employee mappings, and
setup values sourced from the configured frontend API URL.

The ADMS receiver, raw punch log, unmatched-punch review workflow, duplicate-punch
handling, clock-drift flagging, and simulator are not implemented yet. No machine
request is currently accepted and no terminal template or biometric material is
stored by the HRMS.

Before enabling a receiver, confirm the exact ZKTeco Push Service 3.0.6S payload,
request sequencing, acknowledgement format, and command-polling behavior against
the real ZKTeco MiniAC (platform ZAM180, firmware ZAM180-NF40VA-Ver4.0.9). Validate
face, card, and PIN verification fields on-device. Do not infer the meaning of
protocol fields from another terminal or firmware version.
