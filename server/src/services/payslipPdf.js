function escapePdf(value) { return String(value ?? '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '?').replace(/[\\()]/g, '\\$&'); }

export function buildPayslipPdf(payroll) {
  const employee = payroll.employee || {};
  const currency = payroll.currency || 'INR';
  const money = (value) => `${currency} ${Number(value || 0).toFixed(2)}`;
  const lines = [
    'Shashwat Hardware - PAYSLIP',
    'TEST / NOT A REAL PAYMENT',
    `Employee: ${employee.name || 'Employee'}`,
    `Employee ID: ${employee.employeeId || 'Not provided'}`,
    `Department: ${employee.department || 'Not provided'}`,
    `Designation: ${employee.designation || 'Not provided'}`,
    `Salary period: ${payroll.month}`,
    `Payslip number: SHW-${payroll.month}-${payroll._id || 'record'}`,
    `Payroll status: ${payroll.status}`,
    'Payment status: Not a salary disbursement',
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
    `Payable days: ${Number(payroll.payableDays ?? payroll.attendanceSummary?.payableDays ?? 0).toFixed(2)}`,
    '', 'EARNINGS',
    ...(payroll.earnings || []).map((item) => `${item.name}: ${money(item.amount)}`),
    `Gross salary: ${money(payroll.gross)}`,
    '', 'DEDUCTIONS',
    ...(payroll.deductions || []).map((item) => `${item.name}: ${money(item.amount)}`),
    `Total deductions: ${money(payroll.totalDeductions)}`,
    '', `NET SALARY: ${money(payroll.net)}`,
  ];
  const commands = ['BT', '/F1 11 Tf', '50 790 Td', '14 TL', ...lines.flatMap((line, index) => [index ? 'T*' : '', `(${escapePdf(line)}) Tj`]).filter(Boolean), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(commands, 'ascii')} >>\nstream\n${commands}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) { offsets.push(Buffer.byteLength(pdf, 'ascii')); pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`; }
  const xref = Buffer.byteLength(pdf, 'ascii'); pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'ascii');
}
