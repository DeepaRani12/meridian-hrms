import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import net from 'node:net';

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = path.resolve(frontendRoot, '../..');
const serverRoot = path.join(repositoryRoot, 'server');
const serverRequire = createRequire(pathToFileURL(path.join(serverRoot, 'package.json')));
const frontendRequire = createRequire(pathToFileURL(path.join(frontendRoot, 'package.json')));
const browserPackage = frontendRequire('playwright-core');
function resolveBrowserExecutable() {
  const configuredPath = process.env.EDGE_EXECUTABLE || process.env.BROWSER_EXECUTABLE;
  if (configuredPath) return existsSync(configuredPath) ? configuredPath : null;

  const candidates = process.platform === 'win32'
    ? [
        path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ]
    : process.platform === 'darwin'
      ? [
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
      : ['msedge', 'microsoft-edge', 'google-chrome', 'chromium', 'chromium-browser']
          .flatMap((name) => (process.env.PATH || '').split(path.delimiter).map((directory) => path.join(directory, name)));

  return candidates.find((candidate) => existsSync(candidate)) || null;
}

const browserExecutable = resolveBrowserExecutable();
const suffix = randomBytes(6).toString('hex');
const databaseName = `meridian_hrms_phase62_browser_test_${suffix}`;
const apiPort = await availablePort();
const webPort = await availablePort();
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const webOrigin = `http://127.0.0.1:${webPort}`;
const testAdminPassword = 'Phase62SyntheticAdmin!2026';
const testHrPassword = 'Phase62SyntheticHR!2026';
const testEmployeePassword = 'Phase62SyntheticEmployee!2026';
const newEmployeePassword = 'Phase62EmployeeChanged!2026';
const evidenceDirectory = path.join(os.tmpdir(), 'meridian-phase62-browser-evidence', suffix);

let mongoose;
let app;
let server;
let vite;
let browser;
let employee;
const report = [];

function record(name, detail = 'PASS') { report.push({ name, detail }); console.log(`${detail}: ${name}`); }
function ensure(condition, message) { assert.ok(condition, message); }

async function availablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function model(relativePath) {
  return (await import(pathToFileURL(path.join(serverRoot, relativePath)))).default;
}

async function fillLogin(page, email, password) {
  await page.goto(`${webOrigin}/login`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(250); // Let TanStack Start hydrate before submitting the React form.
  await page.getByLabel('Email address').fill(email);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function addAttendanceFixtures(employeeId) {
  const Attendance = await model('src/models/Attendance.js');
  const dates = [];
  for (let day = 1; day <= 30; day += 1) {
    const date = `2026-11-${String(day).padStart(2, '0')}`;
    if (new Date(`${date}T00:00:00.000Z`).getUTCDay() === 0) continue;
    dates.push(date);
  }
  await Attendance.insertMany(dates.map((date) => ({
    employee: employeeId,
    date,
    checkIn: new Date(`${date}T03:30:00.000Z`),
    checkOut: new Date(`${date}T12:00:00.000Z`),
    workingHours: 8.5,
    checkInMethod: 'manual',
    checkOutMethod: 'manual',
    method: 'manual',
    status: 'present',
  })));
  return dates;
}

async function main() {
  ensure(databaseName.startsWith('meridian_hrms_phase62_browser_test_') && databaseName !== 'meridian_hrms', 'Unsafe browser test database name');
  ensure(browserExecutable, 'No supported Chromium browser was found. Set EDGE_EXECUTABLE or BROWSER_EXECUTABLE to its executable path.');
  process.chdir(os.tmpdir()); // Keep dotenv from loading server/.env during this run.
  process.env.MONGO_URI = `mongodb://127.0.0.1:27017/${databaseName}`;
  process.env.JWT_SECRET = randomBytes(40).toString('hex');
  process.env.FACE_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  process.env.VITE_API_URL = `${apiOrigin}/api`;
  process.env.CLIENT_URL = webOrigin;
  process.env.CORS_ORIGINS = webOrigin;
  process.env.PORT = String(apiPort);

  const mongooseModule = serverRequire('mongoose');
  mongoose = mongooseModule.default || mongooseModule;
  const bcrypt = serverRequire('bcryptjs');
  await mongoose.connect(process.env.MONGO_URI);
  ensure(mongoose.connection.db.databaseName === databaseName && databaseName !== 'meridian_hrms', 'MongoDB target did not match the isolated test database');

  const User = await model('src/models/User.js');
  const AttendancePolicy = await model('src/models/AttendancePolicy.js');
  const HolidayCalendar = await model('src/models/HolidayCalendar.js');
  const LeavePolicy = await model('src/models/LeavePolicy.js');
  const PayrollSettings = await model('src/models/PayrollSettings.js');
  const LeaveBalance = await model('src/models/LeaveBalance.js');
  const [admin, hr] = await User.create([
    { name: 'Phase 6.2 Browser Admin', email: `admin-${suffix}@example.test`, password: await bcrypt.hash(testAdminPassword, 12), role: 'admin', isActive: true },
    { name: 'Phase 6.2 Browser HR', email: `hr-${suffix}@example.test`, password: await bcrypt.hash(testHrPassword, 12), role: 'hr', isActive: true },
  ]);

  await Promise.all([
    AttendancePolicy.create({ key: 'company', isConfigured: true, timeZone: 'Asia/Kolkata', attendanceMode: 'office_only', maxLocationAccuracyMeters: 100, gracePeriodMinutes: 10, standardDailyHours: 8 }),
    HolidayCalendar.create({ code: `phase62-${suffix}`, name: 'Phase 6.2 browser test calendar', departments: [], locations: [], weeklyOffDays: [0], isDefault: true, isActive: true, createdBy: admin.id }),
    LeavePolicy.create({ key: 'company', isConfigured: true, approvalStatus: 'company_approved', approvedBy: admin.id, approvedAt: new Date(), leaveTypes: [{ code: 'cl', name: 'Casual Leave', isPaid: true, annualEntitlementDays: 12, annualAllowanceDays: 12, monthlyAccrualDays: 1, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: 12, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: true, isStatutory: false, isConfigurable: true, isActive: true }] }),
    PayrollSettings.create({ key: 'default', isConfigured: true, standardDailyHours: 8, workingDaysMode: 'fixed', fixedWorkingDays: 26, weeklyOffDays: [0], missingAttendanceTreatment: 'unpaid', deductionsProration: 'full_month', overtimeEnabled: true, overtimeMinMinutesPerDay: 30, maxOvertimeHoursPerMonth: 60, halfDayDeductionFactor: 0.5, currency: 'INR' }),
  ]);

  const viteModule = await import(pathToFileURL(frontendRequire.resolve('vite')));
  vite = await viteModule.createServer({ root: frontendRoot, configFile: path.join(frontendRoot, 'vite.config.ts'), mode: 'development', resolve: { alias: { '@': path.join(frontendRoot, 'src') } }, server: { host: '127.0.0.1', port: webPort, strictPort: true } });
  await vite.listen();

  const { default: expressApp } = await import(pathToFileURL(path.join(serverRoot, 'src/app.js')));
  app = expressApp;
  server = app.listen(apiPort, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });

  const preflight = await fetch(`${apiOrigin}/api/auth/login`, {
    method: 'OPTIONS',
    headers: {
      Origin: webOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });
  ensure(preflight.status === 204, `Expected CORS preflight 204, received ${preflight.status}`);
  ensure(preflight.headers.get('access-control-allow-origin') === webOrigin, 'CORS preflight did not echo the exact allowed frontend origin');
  ensure(preflight.headers.get('access-control-allow-methods')?.includes('POST'), 'CORS preflight did not allow POST');
  const allowedRequestHeaders = preflight.headers.get('access-control-allow-headers')?.toLowerCase() || '';
  ensure(allowedRequestHeaders.includes('authorization') && allowedRequestHeaders.includes('content-type'), 'CORS preflight did not allow the API client request headers');
  ensure(!preflight.headers.has('access-control-allow-credentials'), 'Bearer-token API unexpectedly enabled credentialed CORS');
  record('Allowed frontend CORS preflight');

  const configuredFrontendPreflight = await fetch(`${apiOrigin}/api/auth/login`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:8080', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  ensure(configuredFrontendPreflight.status === 204 && configuredFrontendPreflight.headers.get('access-control-allow-origin') === 'http://localhost:8080', 'The configured localhost:8080 frontend origin was not allowed');
  record('Configured localhost:8080 origin preflight');

  const rejectedPreflight = await fetch(`${apiOrigin}/api/auth/login`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://unapproved.invalid', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  ensure(rejectedPreflight.status === 204 && !rejectedPreflight.headers.has('access-control-allow-origin'), 'Unapproved origin received a CORS grant or an internal error');
  const rejectedRequest = await fetch(`${apiOrigin}/api/auth/login`, {
    method: 'POST', headers: { Origin: 'https://unapproved.invalid', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'nobody@example.test', password: 'synthetic-invalid' }),
  });
  ensure(rejectedRequest.status === 403, `Unapproved origin request was not rejected safely (${rejectedRequest.status})`);
  ensure((await rejectedRequest.json()).message === 'Origin is not allowed', 'Unapproved origin error was not safe and useful');
  record('Unapproved origin rejected without internal error');

  const unauthenticatedResponse = await fetch(`${apiOrigin}/api/dashboard`);
  ensure(unauthenticatedResponse.status === 401, 'Protected dashboard API accepted a request without a JWT');
  const hrLoginResponse = await fetch(`${apiOrigin}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `hr-${suffix}@example.test`, password: testHrPassword }),
  });
  ensure(hrLoginResponse.status === 200, `Synthetic HR login failed (${hrLoginResponse.status})`);
  const hrLogin = await hrLoginResponse.json();
  ensure(typeof hrLogin.token === 'string' && hrLogin.token.length > 0, 'Synthetic HR login did not return an authentication token');
  const hrAdminUsersResponse = await fetch(`${apiOrigin}/api/users`, { headers: { Authorization: `Bearer ${hrLogin.token}` } });
  ensure(hrAdminUsersResponse.status === 403, `HR was not denied the Admin-only users API (${hrAdminUsersResponse.status})`);
  record('Unauthenticated API denial and HR Admin-only API denial');

  await mkdir(evidenceDirectory, { recursive: true });
  browser = await browserPackage.chromium.launch({ headless: true, executablePath: browserExecutable, args: ['--no-sandbox'] });
  const pageErrors = [];
  const adminContext = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
  const adminPage = await adminContext.newPage();
  adminPage.on('pageerror', (error) => pageErrors.push(`Admin: ${error.message}`));
  adminPage.on('requestfailed', (request) => console.log(`BROWSER_REQUEST_FAILED: ${request.url()} ${request.failure()?.errorText || ''}`));
  adminPage.on('response', (response) => { if (response.status() >= 400) console.log(`BROWSER_HTTP_${response.status()}: ${response.url()}`); });

  await adminPage.goto(`${webOrigin}/login`, { waitUntil: 'networkidle' });
  ensure((await adminPage.title()).includes('Shashwat Hardware'), 'Login page title did not use Shashwat Hardware branding');
  ensure((await adminPage.locator('body').innerText()).includes('Shashwat Hardware'), 'Login page did not show Shashwat Hardware branding');
  ensure(!(await adminPage.locator('body').innerText()).match(/\b(Lovable|Meridian)\b/i), 'Login page exposed previous branding');
  record('Login page title and brand');

  await fillLogin(adminPage, `admin-${suffix}@example.test`, 'wrong synthetic password');
  try { await adminPage.getByRole('alert').waitFor({ timeout: 8000 }); }
  catch { console.log(`ADMIN_LOGIN_PAGE_TEXT: ${(await adminPage.locator('body').innerText()).slice(0, 1000)}`); await adminPage.screenshot({ path: path.join(evidenceDirectory, 'admin-login-failure.png'), fullPage: true }); throw new Error('Invalid Admin login did not render a visible error'); }
  ensure((await adminPage.getByRole('alert').innerText()).length > 0, 'Invalid login did not show a visible error');
  record('Admin login error state');
  await adminPage.locator('input[autocomplete="current-password"]').fill(testAdminPassword);
  await adminPage.getByRole('button', { name: 'Sign in' }).click();
  await adminPage.waitForURL(/workspace\/admin\/overview/);
  ensure((await adminPage.title()).includes('Shashwat Hardware'), 'Authenticated workspace title did not use Shashwat Hardware branding');
  ensure(!(await adminPage.locator('body').innerText()).match(/\b(Lovable|Meridian)\b/i), 'Authenticated workspace exposed previous branding');
  try { await adminPage.getByText('Phase 6.2 Browser Admin').waitFor({ timeout: 10000 }); }
  catch { console.log(`ADMIN_DASHBOARD_TEXT: ${(await adminPage.locator('body').innerText()).slice(0, 1000)}`); throw new Error('Admin dashboard did not identify the authenticated user'); }
  record('Admin login and dashboard identity');

  await adminPage.goto(`${webOrigin}/workspace/admin/employees`);
  await adminPage.getByRole('button', { name: 'Add employee' }).click();
  const employeeDialog = adminPage.getByRole('dialog', { name: 'Add employee' });
  const employeeName = 'Phase 6.2 E2E Employee';
  const employeeEmail = `employee-${suffix}@example.test`;
  await employeeDialog.getByLabel('Full name').fill(employeeName);
  await employeeDialog.getByLabel('Email address').fill(employeeEmail);
  await employeeDialog.getByLabel('Department').fill('Operations');
  await employeeDialog.getByLabel('Designation').fill('Analyst');
  await employeeDialog.getByLabel('Joining date').fill('2026-01-01');
  await employeeDialog.getByRole('button', { name: 'Create employee' }).click();
  const createdDialog = adminPage.getByRole('alertdialog', { name: 'Employee created' });
  await createdDialog.waitFor();
  const temporaryPassword = (await createdDialog.locator('code').innerText()).trim();
  ensure(temporaryPassword.length >= 12, 'Employee creation did not provide a temporary password');
  employee = await User.findOne({ email: employeeEmail });
  ensure(employee?.employeeId && employee.isActive, 'Created employee record was not persisted');
  await LeaveBalance.create({ employee: employee.id, leaveTypeCode: 'cl', year: 2026, balanceDays: 5 });
  await createdDialog.getByRole('button', { name: 'Done' }).click();
  record('Admin creates employee through Employee Directory UI');

  await adminPage.getByRole('button', { name: 'Add employee' }).click();
  const duplicateDialog = adminPage.getByRole('dialog', { name: 'Add employee' });
  await duplicateDialog.getByLabel('Full name').fill('Duplicate Synthetic Employee');
  await duplicateDialog.getByLabel('Email address').fill(employeeEmail);
  await duplicateDialog.getByLabel('Department').fill('Operations');
  await duplicateDialog.getByLabel('Designation').fill('Analyst');
  await duplicateDialog.getByLabel('Joining date').fill('2026-01-01');
  await duplicateDialog.getByRole('button', { name: 'Create employee' }).click();
  await duplicateDialog.getByRole('alert').waitFor();
  record('Duplicate employee form displays API error');
  await adminPage.getByRole('button', { name: 'Close form' }).click();

  const attendanceDates = await addAttendanceFixtures(employee.id);
  ensure(attendanceDates.includes('2026-11-30'), 'Expected synthetic attendance fixture was not created');

  const employeeContext = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
  const employeePage = await employeeContext.newPage();
  employeePage.on('pageerror', (error) => pageErrors.push(`Employee: ${error.message}`));
  await fillLogin(employeePage, employeeEmail, temporaryPassword);
  await employeePage.getByText('A password change is required before you can open the HRMS.').waitFor();
  await employeePage.getByLabel('Temporary password').fill(temporaryPassword);
  await employeePage.getByLabel('New password', { exact: true }).fill(newEmployeePassword);
  await employeePage.getByLabel('Confirm new password').fill(newEmployeePassword);
  await employeePage.getByRole('button', { name: 'Update password' }).click();
  await employeePage.waitForURL(/workspace\/employee\/overview/);
  try { await employeePage.getByText(employeeName).first().waitFor({ timeout: 10000 }); }
  catch { console.log(`EMPLOYEE_DASHBOARD_TEXT: ${(await employeePage.locator('body').innerText()).slice(0, 1200)}`); throw new Error('Employee dashboard identity mismatch'); }
  record('Employee first login and forced password change');
  await employeePage.reload();
  await employeePage.getByText(employeeName).first().waitFor();
  record('Employee session restoration after browser refresh');

  await employeePage.goto(`${webOrigin}/workspace/admin/payroll`);
  await employeePage.waitForURL(/workspace\/employee\/overview/);
  ensure(await employeePage.getByRole('link', { name: 'Employees', exact: true }).count() === 0, 'Employee was shown Admin-only Employee Directory navigation');
  record('Employee role restriction on Admin workspace route');
  await employeePage.goto(`${webOrigin}/workspace/employee/permissions`);
  await employeePage.getByRole('status').getByText('is not available in your workspace').waitFor();
  record('Same-role unsupported Employee route renders an explicit access boundary');

  await employeePage.goto(`${webOrigin}/workspace/employee/attendance`);
  await employeePage.getByText('30 Nov 2026').waitFor();
  record('Employee attendance history loads persisted records');
  const Attendance = await model('src/models/Attendance.js');
  const attendanceBeforeKioskDemo = await Attendance.countDocuments({ employee: employee.id });
  await employeePage.goto(`${webOrigin}/kiosk`);
  await employeePage.getByText('Authenticated account', { exact: true }).waitFor();
  await employeePage.getByRole('button', { name: 'Run simulation' }).click();
  await employeePage.getByRole('button', { name: 'Simulate punch in' }).waitFor();
  await employeePage.getByRole('button', { name: 'Simulate punch in' }).click();
  await employeePage.getByRole('status').getByText('Punch-in simulated').waitFor();
  ensure(await Attendance.countDocuments({ employee: employee.id }) === attendanceBeforeKioskDemo, 'Simulated kiosk changed persisted attendance records');
  record('Kiosk demo clearly labels simulated punches and writes no attendance record');
  await employeePage.goto(`${webOrigin}/workspace/employee/leave`);
  await employeePage.getByLabel('Leave type').selectOption('cl');
  await employeePage.getByLabel('Start date').fill('2026-12-10');
  await employeePage.getByLabel('End date').fill('2026-12-10');
  await employeePage.getByLabel('Reason').fill('Synthetic browser test leave request.');
  await employeePage.getByRole('button', { name: 'Preview working days' }).click();
  await employeePage.getByText(/2026-12-10/).waitFor();
  await employeePage.getByRole('button', { name: 'Submit leave request' }).click();
  await employeePage.getByText(/Leave request submitted for 1 working day/).waitFor();
  record('Employee leave application submitted through UI');
  const LeaveRequest = await model('src/models/LeaveRequest.js');
  const leaveRequest = await LeaveRequest.findOne({ employee: employee.id, startDate: '2026-12-10' });
  ensure(leaveRequest?.status === 'pending', 'Leave request was not persisted as pending');

  const hrContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const hrPage = await hrContext.newPage();
  hrPage.on('pageerror', (error) => pageErrors.push(`HR: ${error.message}`));
  await fillLogin(hrPage, `hr-${suffix}@example.test`, testHrPassword);
  await hrPage.waitForURL(/workspace\/hr\/overview/);
  await hrPage.getByText('Phase 6.2 Browser HR').first().waitFor();
  await hrPage.goto(`${webOrigin}/workspace/hr/leave`);
  const requestCard = hrPage.locator('article').filter({ hasText: employeeName }).filter({ hasText: '2026-12-10' });
  await requestCard.getByRole('button', { name: 'Approve' }).click();
  await hrPage.getByText(/Leave request approved/).waitFor();
  ensure((await LeaveRequest.findById(leaveRequest.id)).status === 'approved', 'HR approval was not persisted');
  record('HR approves employee leave through UI');

  await hrPage.goto(`${webOrigin}/workspace/hr/payroll`);
  ensure(await hrPage.getByRole('button', { name: 'Finalize payroll run' }).count() === 0, 'HR was shown an Admin-only finalization control');
  record('HR does not see Admin-only payroll finalization');

  await adminPage.goto(`${webOrigin}/workspace/admin/payroll`);
  await adminPage.getByLabel('Active employee').selectOption(employee.employeeId);
  await adminPage.getByLabel('Basic salary').fill('52000');
  await adminPage.getByLabel('HRA').fill('26000');
  await adminPage.getByLabel('Professional tax (enter 0 if none)').fill('200');
  await adminPage.getByLabel('Overtime rate per hour (enter 0 if none)').fill('0');
  await adminPage.getByLabel('Effective from').fill('2026-01-01');
  await adminPage.getByLabel('Allowances (Name: amount per line)').fill('Other allowance: 26000');
  await adminPage.getByLabel('Other deductions (Name: amount per line)').fill('');
  await adminPage.getByRole('button', { name: 'Save salary structure' }).click();
  await adminPage.getByText('Effective-dated salary structure saved.').waitFor();
  record('Admin configures salary structure through payroll UI');

  await adminPage.getByLabel('Payroll month').fill('2026-11');
  await adminPage.getByRole('button', { name: 'Calculate monthly payroll' }).click();
  await adminPage.getByText(/Payroll calculation finished/).waitFor();
  await adminPage.getByText(/2026-11 · calculated/).waitFor();
  record('Admin calculates payroll from isolated attendance and salary data');

  await hrPage.goto(`${webOrigin}/workspace/hr/payroll`);
  await hrPage.getByLabel('Payroll month').fill('2026-11');
  await hrPage.getByRole('button', { name: 'Refresh period' }).click();
  await hrPage.getByText(/2026-11 · calculated/).waitFor();
  const payrollCard = hrPage.locator('article').filter({ hasText: employeeName });
  await payrollCard.getByRole('button', { name: 'Mark reviewed' }).click();
  await hrPage.getByText(/2026-11 · reviewed/).waitFor();
  ensure(await hrPage.getByRole('button', { name: 'Finalize payroll run' }).count() === 0, 'HR gained finalization action after review');
  record('HR reviews payroll through UI without finalization permission');

  await adminPage.goto(`${webOrigin}/workspace/admin/payroll`);
  await adminPage.getByLabel('Payroll month').fill('2026-11');
  await adminPage.getByRole('button', { name: 'Refresh period' }).click();
  await adminPage.getByText(/2026-11 · reviewed/).waitFor();
  adminPage.once('dialog', (dialog) => dialog.accept());
  await adminPage.getByRole('button', { name: 'Finalize payroll run' }).click();
  await adminPage.getByText(/2026-11 · finalized/).waitFor();
  const Payroll = await model('src/models/Payroll.js');
  const finalizedPayroll = await Payroll.findOne({ employee: employee.id, month: '2026-11' });
  ensure(finalizedPayroll?.status === 'finalized', 'Payroll finalization was not persisted');
  record('Admin finalizes payroll through UI');
  await adminPage.screenshot({ path: path.join(evidenceDirectory, 'admin-payroll-finalized.png'), fullPage: true });

  await employeePage.goto(`${webOrigin}/workspace/employee/payslips`);
  await employeePage.getByText(/2026-11 · INR/).waitFor();
  const downloadPromise = employeePage.waitForEvent('download');
  await employeePage.getByRole('button', { name: 'Download PDF' }).click();
  const download = await downloadPromise;
  const pdfPath = await download.path();
  ensure(download.suggestedFilename().includes('2026-11'), 'Payslip download filename did not identify the period');
  const pdfContent = (await readFile(pdfPath)).toString('ascii');
  ensure(pdfContent.startsWith('%PDF-'), 'Downloaded payslip is not a PDF');
  ensure(pdfContent.includes('Shashwat Hardware - PAYSLIP') && !pdfContent.includes('MERIDIAN HRMS'), 'Payslip PDF did not use the current company branding');
  record('Employee downloads own finalized payslip PDF');
  await employeePage.screenshot({ path: path.join(evidenceDirectory, 'employee-final-payslip.png'), fullPage: true });

  await employeePage.getByRole('button', { name: 'Log out', exact: true }).click();
  await employeePage.waitForURL(/\/login$/);
  ensure(await employeePage.evaluate(() => !localStorage.getItem('hrms-token')), 'Logout left the JWT in browser storage');
  await employeePage.goto(`${webOrigin}/workspace/employee/overview`);
  await employeePage.waitForURL(/\/login$/);
  record('Employee logout clears the JWT and blocks protected routes');

  ensure(pageErrors.length === 0, `Browser page errors occurred: ${pageErrors.join(' | ')}`);
  record('No uncaught browser page errors');
  console.log(`EVIDENCE_DIR: ${evidenceDirectory}`);
  console.log(`ISOLATED_DATABASE: ${databaseName}`);
}

try {
  await main();
} finally {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(() => resolve()));
  if (vite) await vite.close();
  if (mongoose?.connection?.readyState === 1) {
    ensure(databaseName.startsWith('meridian_hrms_phase62_browser_test_') && mongoose.connection.db.databaseName === databaseName, 'Refusing to drop a non-test browser database');
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}
