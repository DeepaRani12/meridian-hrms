import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import mongoose from 'mongoose';
import { config } from "./config.js";
import { auth, allow } from "./middleware/auth.js";
import { errors, notFound } from "./middleware/errors.js";
import * as authControllerModule from "./controllers/authController.js";
import * as faceModule from "./controllers/faceController.js";
import * as hrModule from "./controllers/hrController.js";
import * as employeeManagementModule from "./controllers/employeeManagementController.js";
import * as usersModule from "./controllers/userController.js";
import * as devicesModule from "./controllers/deviceController.js";
import * as locationsModule from "./controllers/locationController.js";
import * as auditModule from "./controllers/auditController.js";
import * as profileModule from "./controllers/profileController.js";
import * as payrollModule from "./controllers/payrollController.js";
import * as workforceModule from "./controllers/workforceController.js";
import * as shiftsModule from "./controllers/shiftController.js";
import * as notificationsModule from './controllers/notificationController.js';
import * as paymentModule from './controllers/paymentController.js';
import * as setupModule from './controllers/setupController.js';
import * as reportModule from './controllers/reportController.js';
import * as attendanceMachineModule from './controllers/attendanceMachineController.js';
import * as iclockModule from './controllers/iclockController.js';
import * as privacySettingsModule from './controllers/privacySettingsController.js';
import { iclockRateLimiters } from './middleware/iclockRateLimit.js';
import * as machineUserModule from './controllers/machineUserController.js';
import { iclockTrafficRecorder } from './services/iclockTrafficCapture.js';

// Express 4 does not forward rejected async-handler promises to error middleware.
const withAsyncErrors = (controller) => Object.fromEntries(Object.entries(controller).map(([name, handler]) => [name,
  typeof handler === 'function' ? (req, res, next) => Promise.resolve().then(() => handler(req, res, next)).catch(next) : handler,
]));
const authController = withAsyncErrors(authControllerModule);
const face = withAsyncErrors(faceModule);
const hr = withAsyncErrors(hrModule);
const employeeManagement = withAsyncErrors(employeeManagementModule);
const users = withAsyncErrors(usersModule);
const devices = withAsyncErrors(devicesModule);
const locations = withAsyncErrors(locationsModule);
const audit = withAsyncErrors(auditModule);
const profile = withAsyncErrors(profileModule);
const payroll = withAsyncErrors(payrollModule);
const workforce = withAsyncErrors(workforceModule);
const shifts = withAsyncErrors(shiftsModule);
const notifications = withAsyncErrors(notificationsModule);
const payments = withAsyncErrors(paymentModule);
const setup = withAsyncErrors(setupModule);
const reports = withAsyncErrors(reportModule);
const attendanceMachines = withAsyncErrors(attendanceMachineModule);
const iclock = withAsyncErrors(iclockModule);
const machineUsers = withAsyncErrors(machineUserModule);
const privacySettings = withAsyncErrors(privacySettingsModule);
const app = express();

console.log('BOOT iclock-debug v2', new Date().toISOString());
app.use('/iclock', (req, res, next) => {
  console.log('ICLOCK IN', req.method, req.originalUrl, 'ip=' + req.ip);
  next();
});


app.use(helmet());
// Keep local development origins explicit and exact. Production origins must be
// configured through CLIENT_URL/CORS_ORIGINS; wildcard credentialed CORS is not used.
const isProduction = process.env.NODE_ENV === 'production';
app.set('trust proxy', isProduction ? 1 : false);
if (isProduction) {
  let frontendOrigin;
  try {
    const parsed = new URL(config.clientUrl);
    if (parsed.protocol !== 'https:' || parsed.origin !== config.clientUrl) throw new Error();
    frontendOrigin = parsed.origin;
  } catch {
    throw new Error('Set CLIENT_URL to the exact HTTPS origin of the deployed frontend.');
  }
  if (config.allowedOrigins.some((origin) => origin !== frontendOrigin)) {
    throw new Error('In this test deployment, CORS_ORIGINS must contain only CLIENT_URL.');
  }
  if (config.webauthnRpId !== new URL(frontendOrigin).hostname || config.webauthnOrigins.length !== 1 || config.webauthnOrigins[0] !== frontendOrigin) {
    throw new Error('Set WebAuthn RP ID and origin to the deployed frontend hostname and HTTPS origin.');
  }
}
const allowedOrigins = new Set(isProduction
  ? [config.clientUrl]
  : ['http://localhost:8080', 'http://127.0.0.1:8080', config.clientUrl, ...config.allowedOrigins].filter(Boolean));
app.use(cors({
  origin(origin, callback) {
    // For a disallowed origin, omit CORS headers instead of raising an internal
    // error. The browser will reject it, and the request guard below returns a
    // safe 403 for non-preflight requests.
    callback(null, Boolean(origin && allowedOrigins.has(origin)));
  },
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type', 'X-File-Name'],
  exposedHeaders: ['Content-Disposition'],
  optionsSuccessStatus: 204,
  preflightContinue: false,
  maxAge: 600,
}));
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (req.method !== 'OPTIONS' && origin && !allowedOrigins.has(origin)) {
    return res.status(403).json({ message: 'Origin is not allowed' });
  }
  // cors() intentionally omits grant headers for an unknown origin and calls
  // next(). Terminate that preflight here so JWT middleware never treats it as
  // an unauthenticated API request. Without Access-Control-Allow-Origin the
  // browser still rejects access to the actual response.
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  return next();
});

app.use('/iclock', express.raw({ type: () => true, limit: '2mb' }), (req, res, next) => {
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  console.log(JSON.stringify({
    evt: 'iclock.in',
    method: req.method,
    path: req.path,
    query: req.query,
    bytes: body.length,
    preview: body.toString('utf8', 0, 300).replace(/[^\x20-\x7E\t\r\n]/g, '?'),
  }));
  next();
});


// Razorpay signs the original bytes. This route must run before express.json().
app.post('/api/payments/razorpay/webhook', express.raw({ type: 'application/json', limit: '1mb' }), payments.razorpayWebhook);
const iclockLimits = [iclockRateLimiters.byIp, iclockRateLimiters.bySerial];
// One concise log line per iClock request; sanitized capture only when an Admin enabled it.
app.use('/iclock', iclockTrafficRecorder);
app.get('/iclock/cdata', ...iclockLimits, iclock.handshake);
app.post('/iclock/cdata', ...iclockLimits, express.raw({ type: () => true, limit: '64kb' }), iclock.receiveAttlog);
app.get('/iclock/getrequest', ...iclockLimits, iclock.getRequest);
app.get('/iclock/devicecmd', ...iclockLimits, iclock.deviceCommand);
app.post('/iclock/devicecmd', ...iclockLimits, express.raw({ type: () => true, limit: '64kb' }), iclock.deviceCommand);
app.use(express.json({ limit: "32kb" }));
app.use(morgan("tiny"));

app.all('/iclock/*', (req, res) => {
  console.log(JSON.stringify({ evt: 'iclock.unhandled', method: req.method, url: req.originalUrl }));
  res.status(200).type('text/plain').send('OK');
});

const authLimiter = rateLimit({
  windowMs: 60000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
});
app.get("/api/health", (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  return res.status(connected ? 200 : 503).json({ status: connected ? 'ok' : 'unavailable', database: connected ? 'connected' : 'disconnected' });
});
app.post("/api/auth/login", authLimiter, authController.login);
app.use("/api", auth);
app.use("/api", (req, res, next) => {
  if (req.user.mustChangePassword && !['/auth/me', '/auth/change-password'].includes(req.path)) {
    return res.status(403).json({ message: 'Change your temporary password before continuing', code: 'PASSWORD_CHANGE_REQUIRED' });
  }
  return next();
});
app.get("/api/auth/me", authController.me);
app.post("/api/auth/change-password", authController.changePassword);
app.get('/api/profile/me', profile.getMyProfile);
app.patch('/api/profile/me', profile.updateMyProfile);
app.get("/api/employees/id-migration-preview", allow("admin"), hr.employeeIdMigrationPreview);
app.get("/api/employees/setup-readiness", allow("admin", "hr"), employeeManagement.listSetupReadiness);
app.get("/api/employees/:employeeId/360", allow("admin", "hr"), employeeManagement.employee360);
app.patch("/api/employees/:id/primary-location", allow("admin"), hr.setPrimaryWorkLocation);
app.put("/api/employees/primary-location/department", allow("admin"), hr.setDepartmentPrimaryWorkLocation);
app.get("/api/employees/departments", allow("admin", "hr"), hr.employeeDepartments);
app.get("/api/employees", allow("admin", "hr"), hr.employees);
app.post("/api/employees", allow("admin", "hr"), hr.createEmployee);
app.patch("/api/employees/:id", allow("admin", "hr"), hr.updateEmployee);
app.delete("/api/employees/:id", allow("admin", "hr"), hr.deleteEmployee);
app.get("/api/users", allow("admin"), users.listUsers);
app.patch("/api/users/:userId/role", allow("admin"), users.updateRole);
app.get("/api/attendance", allow("admin", "hr"), hr.attendanceList);
app.post("/api/attendance/manual", allow("admin", "hr"), hr.manualAttendance);
app.get("/api/attendance/me", hr.myAttendance);
app.post('/api/attendance/corrections', hr.createCorrection);
app.get('/api/attendance/corrections/me', hr.listMyCorrections);
app.get('/api/attendance/corrections', allow('admin', 'hr'), hr.listCorrections);
app.post('/api/attendance/corrections/:correctionId/decision', allow('admin', 'hr'), hr.decideCorrection);
app.get("/api/dashboard", allow("admin", "hr"), hr.dashboard);
app.post('/api/devices/webauthn/registration-options', devices.registrationOptions);
app.post('/api/devices/webauthn/registration-verify', devices.verifyRegistration);
app.get('/api/devices', devices.listDevices);
app.get('/api/admin/devices', allow('admin'), devices.listAllDevices);
app.delete('/api/devices/:deviceId', devices.revokeDevice);
app.post('/api/devices/:deviceId/report-lost', devices.reportLostDevice);
app.delete('/api/admin/devices/:employeeId/:deviceId', allow('admin'), devices.revokeEmployeeDevice);
app.post('/api/attendance/device/options', authLimiter, devices.attendanceOptions);
app.post('/api/attendance/device/verify', authLimiter, devices.verifyAttendance);
app.get('/api/attendance/policy', locations.getPolicy);
app.patch('/api/attendance/policy', allow('admin'), locations.updatePolicy);
app.get('/api/setup/status', allow('admin'), setup.status);
app.get('/api/reports/attendance', allow('admin', 'hr'), reports.attendanceReport);
app.get('/api/company/privacy', privacySettings.getPrivacySettings);
app.patch('/api/company/privacy', allow('admin'), privacySettings.updatePrivacySettings);
app.get('/api/attendance-machines', allow('admin', 'hr'), attendanceMachines.listMachines);
app.post('/api/attendance-machines', allow('admin'), attendanceMachines.createMachine);
app.patch('/api/attendance-machines/:machineId', allow('admin'), attendanceMachines.updateMachine);
app.get('/api/attendance-machines/employees/:employeeId/mappings', allow('admin', 'hr'), attendanceMachines.listEmployeeMappings);
app.get('/api/attendance-machines/:machineId/mappings', allow('admin', 'hr'), attendanceMachines.listMappings);
app.post('/api/attendance-machines/:machineId/mappings', allow('admin'), attendanceMachines.createMapping);
app.patch('/api/attendance-machines/:machineId/mappings/:mappingId', allow('admin'), attendanceMachines.updateMapping);
app.get('/api/attendance-machines/review', allow('admin', 'hr'), iclock.listPunchReview);
app.get('/api/attendance-machines/:machineId/punches', allow('admin', 'hr'), iclock.listMachinePunches);
app.post('/api/attendance-machines/events/:eventId/retry', allow('admin', 'hr'), iclock.retryPunch);
app.post('/api/attendance-machines/events/:eventId/dismiss', allow('admin', 'hr'), iclock.dismissPunch);
app.get('/api/attendance-machines/:machineId/users', allow('admin', 'hr'), machineUsers.listMachineUsers);
app.post('/api/attendance-machines/:machineId/users/refresh', allow('admin'), machineUsers.refreshMachineUsers);
app.post('/api/attendance-machines/:machineId/users/:userId/link', allow('admin'), machineUsers.linkMachineUser);
app.post('/api/attendance-machines/:machineId/users/:userId/ignore', allow('admin'), machineUsers.ignoreMachineUser);
app.post('/api/attendance-machines/:machineId/users/:userId/create-employee', allow('admin'), machineUsers.createEmployeeFromMachineUser);
app.post('/api/attendance-machines/:machineId/users/:userId/credential', allow('admin'), machineUsers.revealMachineUserCredential);
app.get('/api/attendance-machines/:machineId/commands', allow('admin'), machineUsers.listMachineCommands);
app.get('/api/attendance-machines/:machineId/capture', allow('admin'), machineUsers.getTrafficCapture);
app.put('/api/attendance-machines/:machineId/capture', allow('admin'), machineUsers.setTrafficCapture);
app.get('/api/locations', allow('admin', 'hr'), locations.listLocations);
app.post('/api/locations', allow('admin'), locations.createLocation);
app.patch('/api/locations/:locationId', allow('admin'), locations.updateLocation);
app.delete('/api/locations/:locationId', allow('admin'), locations.deactivateLocation);
app.get('/api/work-assignments', locations.listAssignments);
app.post('/api/work-assignments', allow('admin', 'hr'), locations.createAssignment);
app.get('/api/audit', allow('admin'), audit.listAuditEvents);
app.get('/api/payroll/settings', allow('admin', 'hr'), payroll.getSettings);
app.patch('/api/payroll/settings', allow('admin'), payroll.updateSettings);
app.get('/api/salary-structures/me', allow('employee'), payroll.myStructures);
app.get('/api/salary-structures', allow('admin', 'hr'), payroll.listStructures);
app.post('/api/salary-structures', allow('admin'), payroll.createStructure);
app.patch('/api/salary-structures/:structureId/end-date', allow('admin'), payroll.endStructure);
app.get('/api/payroll/precheck', allow('admin', 'hr'), payroll.payrollPrecheck);
app.post('/api/payroll/preview', allow('admin', 'hr'), payroll.preview);
app.post('/api/payroll/generate', allow('admin', 'hr'), payroll.generateRun);
app.get('/api/payroll', allow('admin', 'hr'), payroll.listPayroll);
app.post('/api/payroll/:payrollId/review', allow('admin', 'hr'), payroll.reviewPayroll);
app.patch('/api/payroll/:payrollId/adjustments', allow('admin', 'hr'), payroll.adjustPayroll);
app.post('/api/payroll/:month/finalize', allow('admin'), payroll.finalizeRun);
app.post('/api/payroll/:payrollId/reverse', allow('admin'), payroll.reversePayroll);
app.get('/api/payroll/:payrollId/revisions', allow('admin', 'hr'), payroll.payrollRevisions);
app.get('/api/payroll/:payrollId/payslip', payroll.downloadPayslip);
app.get('/api/payroll/me', allow('employee', 'hr'), payroll.myPayslips);
app.get('/api/leave/policy', allow('admin', 'hr', 'employee'), workforce.getLeavePolicy);
app.patch('/api/leave/policy', allow('admin'), workforce.updateLeavePolicy);
app.post('/api/leave/policy/approve', allow('admin'), workforce.approveLeavePolicy);
app.post('/api/leave/attachments', allow('employee', 'hr'), express.raw({ type: ['application/pdf', 'image/jpeg', 'image/png'], limit: '5mb' }), workforce.createLeaveAttachment);
app.get('/api/leave/attachments/:attachmentId', workforce.downloadLeaveAttachment);
app.get('/api/leave/calendar/days', allow('employee', 'hr'), workforce.previewLeaveDays);
app.get('/api/leave/balances/me', allow('employee', 'hr'), workforce.myLeaveBalance);
app.get('/api/leave/balances', allow('admin', 'hr'), workforce.listLeaveBalances);
app.get('/api/leave/ledger/me', allow('employee', 'hr'), workforce.myLeaveLedger);
app.get('/api/leave/balances/:employeeId/ledger', allow('admin', 'hr'), workforce.employeeLeaveLedger);
app.post('/api/leave/balances/:employeeId/adjustments', allow('admin'), workforce.adjustLeaveBalance);
app.post('/api/leave/accruals', allow('admin'), workforce.runLeaveAccrual);
app.post('/api/leave/requests', allow('employee', 'hr'), workforce.createLeaveRequest);
app.get('/api/leave/requests/me', allow('employee', 'hr'), workforce.listMyLeave);
app.post('/api/leave/requests/:requestId/cancel', allow('employee', 'hr'), workforce.cancelMyLeave);
app.get('/api/leave/requests', allow('admin', 'hr'), workforce.listLeave);
app.post('/api/leave/requests/:requestId/decision', allow('admin', 'hr'), workforce.decideLeave);
app.get('/api/leave/calendars', allow('admin', 'hr'), workforce.listHolidayCalendars);
app.post('/api/leave/calendars', allow('admin'), workforce.createHolidayCalendar);
app.patch('/api/leave/calendars/:calendarId', allow('admin'), workforce.updateHolidayCalendar);
app.delete('/api/leave/calendars/:calendarId', allow('admin'), workforce.deactivateHolidayCalendar);
app.get('/api/leave/holidays', allow('admin', 'hr'), workforce.listHolidays);
app.post('/api/leave/holidays', allow('admin'), workforce.createHoliday);
app.patch('/api/leave/holidays/:holidayId', allow('admin'), workforce.updateHoliday);
app.delete('/api/leave/holidays/:holidayId', allow('admin'), workforce.deactivateHoliday);
app.post('/api/overtime/requests', allow('employee', 'hr'), workforce.createOvertimeRequest);
app.get('/api/overtime/requests/me', allow('employee', 'hr'), workforce.listMyOvertime);
app.get('/api/overtime/requests', allow('admin', 'hr'), workforce.listOvertime);
app.post('/api/overtime/requests/:requestId/decision', allow('admin', 'hr'), workforce.decideOvertime);
app.get('/api/shifts/me', allow('employee'), shifts.myAssignments);
app.get('/api/shifts/available', allow('employee'), shifts.listAvailableShiftsForEmployee);
app.get('/api/shifts', allow('admin', 'hr'), shifts.listShifts);
app.post('/api/shifts', allow('admin', 'hr'), shifts.createShift);
app.delete('/api/shifts/:shiftId', allow('admin', 'hr'), shifts.deactivateShift);
app.get('/api/shift-assignments/me', allow('employee'), shifts.myAssignments);
app.get('/api/shift-assignments', allow('admin', 'hr'), shifts.listAssignments);
app.post('/api/shift-assignments', allow('admin', 'hr'), shifts.createAssignment);
app.post('/api/shift-change-requests', allow('employee'), shifts.createShiftChangeRequest);
app.get('/api/shift-change-requests/me', allow('employee'), shifts.listMyShiftChangeRequests);
app.post('/api/shift-change-requests/:requestId/cancel', allow('employee'), shifts.cancelMyShiftChangeRequest);
app.get('/api/shift-change-requests', allow('admin', 'hr'), shifts.listShiftChangeRequests);
app.post('/api/shift-change-requests/:requestId/decision', allow('admin', 'hr'), shifts.decideShiftChangeRequest);
app.get('/api/notifications', notifications.listMyNotifications);
app.patch('/api/notifications/:notificationId/read', notifications.markNotificationRead);
app.post('/api/notifications/read-all', notifications.markAllNotificationsRead);
app.get('/api/announcements', allow('admin', 'hr'), notifications.listAnnouncements);
app.post('/api/announcements', allow('admin', 'hr'), notifications.createCompanyAnnouncement);
app.get('/api/payments/me', allow('employee'), payments.listMyPayments);
app.get('/api/payroll-payment-batches', allow('admin', 'hr'), payments.listPaymentBatches);
app.post('/api/payroll-payment-batches', allow('admin'), payments.createPaymentBatch);
app.get('/api/payroll-payment-batches/:batchId', allow('admin', 'hr'), payments.getPaymentBatch);
app.post('/api/payroll-payment-batches/:batchId/reconcile', allow('admin'), payments.reconcileBatch);
app.post('/api/payroll-payments/:paymentId/order', allow('admin'), payments.createPaymentOrder);
app.post('/api/payroll-payments/:paymentId/verify', allow('admin'), payments.verifyPaymentCheckout);
app.post("/api/face/enroll", authLimiter, face.enroll);
app.delete("/api/face/enroll/me", face.removeMe);
app.delete(
  "/api/face/enroll/:employeeId",
  allow("admin"),
  face.removeEmployee,
);
app.get("/api/face/status/me", face.statusMe);
app.get("/api/face/status", allow("admin", "hr"), face.statusList);
app.get("/api/face/summary", allow("admin", "hr"), face.summary);
app.post("/api/face/challenge", authLimiter, face.challenge);
app.post("/api/face/verify-attendance", authLimiter, face.verifyAttendance);
app.get("/api/face/attempts", allow("admin", "hr"), face.attempts);
app.use(notFound);
app.use(errors);
export default app;
