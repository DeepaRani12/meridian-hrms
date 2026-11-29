# MERIDIAN HRMS frontend demonstration

## Scope
Build the complete navigable frontend described in the supplied specification. Keep all records, sign-in, attendance, payroll, device, and hardware behavior simulated in the browser; do not connect Lovable Cloud or create a database. Label simulations clearly and keep mock records/services separate from UI. Use the existing TanStack Start router rather than adding React Router, and Merriweather throughout with the Meridian navy/blue/teal/green/amber/red palette.

## Experience
- `/` is the public Meridian site with product overview, workflow, security, feature catalogue, and paths into login and kiosk.
- `/login`, `/forgot-password`, and `/reset-password` provide validated simulated access and recovery states; role-specific demo accounts open the appropriate workspace.
- `/workspace/$role/$page` provides role-guarded admin, HR, and employee screens, with employee data scoped to the signed-in demo account.
- `/kiosk` is a distinct touch-friendly attendance simulation with ready, scan, success, failure, punch, and reset states.
- Shared workspace navigation adapts to mobile and exposes search, notifications, profile, role-aware links, and confirmed logout.

## Functional modules
Use centralized mock datasets and browser persistence for suitable demo edits/preferences. Build interactive search, filtering, sorting, pagination, tabs, forms, dialogs, status updates, and exports/previews. Cover workforce overview, employees and profiles, attendance/corrections, devices and locations, users/permissions, leave, shifts, overtime, payroll and payslips, reports, notifications, security/privacy, and company settings. Ensure visible controls have meaningful outcomes and clarify that payroll calculations and biometric/device integrations are not real.

## Technical approach
- Keep the existing TanStack Start/Tailwind v4 stack and shadcn UI controls; add modular route, shared layout, mock service/data, type, and reusable page files as needed.
- Define the palette and Merriweather typography through semantic tokens in `src/styles.css`; load the font with a document-head link.
- Give every content route unique app-specific metadata, including `/`.
- Add tests for role gating and concrete user-facing calculations/status rules where implemented; run relevant tests and inspect build/runtime diagnostics.
- Record the app's module and routing boundary in root `AGENTS.md`; keep `roadmap.md` current through validation.

## Acceptance
Every major role and module is reachable, role access is guarded in the demo, core forms/actions update visible state, mobile layouts avoid horizontal overflow, kiosk and recovery flows are visibly simulated, and `/` no longer shows the template placeholder.
