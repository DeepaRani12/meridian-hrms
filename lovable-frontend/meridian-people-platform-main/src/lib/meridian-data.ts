export type WorkspaceRole = "admin" | "hr" | "employee";

export type MeridianEmployee = {
  id: string;
  name: string;
  email: string;
  department: string;
  title: string;
  location: string;
  shift: string;
  status: "Active" | "On leave" | "Probation";
  initials: string;
  salary: number;
  joined: string;
};

export type MeridianRequest = {
  id: string;
  name: string;
  kind: "Leave" | "Attendance" | "Overtime";
  detail: string;
  date: string;
  status: "Pending" | "Approved" | "Rejected";
};

export const roleDetails: Record<WorkspaceRole, { label: string; person: string; email: string; initials: string }> = {
  admin: { label: "Company Administrator", person: "Ananya Mehta", email: "ananya@meridian.demo", initials: "AM" },
  hr: { label: "HR Manager", person: "Rohan Kapoor", email: "rohan@meridian.demo", initials: "RK" },
  employee: { label: "Employee", person: "Priya Nair", email: "priya@meridian.demo", initials: "PN" },
};

export const workspaceNavigation: Record<WorkspaceRole, { label: string; page: string; icon: string; group?: string }[]> = {
  admin: [
    { label: "Dashboard", page: "overview", icon: "layout-dashboard", group: "OVERVIEW" },
    { label: "Reports & analytics", page: "reports", icon: "chart-no-axes-column-increasing", group: "OVERVIEW" },
    { label: "Employees", page: "employees", icon: "users", group: "WORKFORCE" },
    { label: "Locations", page: "locations", icon: "map-pin", group: "WORKFORCE" },
    { label: "Shifts", page: "shifts", icon: "calendar-clock", group: "WORKFORCE" },
    { label: "Attendance", page: "attendance", icon: "clock-3", group: "ATTENDANCE" },
    { label: "Face attendance", page: "face", icon: "scan-face", group: "ATTENDANCE" },
    { label: "Fingerprint attendance · Demo/simulation", page: "fingerprint", icon: "fingerprint", group: "ATTENDANCE" },
    { label: "Attendance machines & devices", page: "devices", icon: "monitor", group: "ATTENDANCE" },
    { label: "Overtime approvals", page: "overtime", icon: "timer", group: "ATTENDANCE" },
    { label: "Leave approvals", page: "leave", icon: "calendar-days", group: "HR OPERATIONS" },
    { label: "Payroll", page: "payroll", icon: "wallet-cards", group: "HR OPERATIONS" },
    { label: "Notifications", page: "notifications", icon: "bell", group: "HR OPERATIONS" },
    { label: "Users & permissions", page: "permissions", icon: "shield-check", group: "SYSTEM" },
    { label: "Security & privacy", page: "security", icon: "lock-keyhole", group: "SYSTEM" },
    { label: "Company settings", page: "settings", icon: "settings-2", group: "SYSTEM" },
  ],
  hr: [
    { label: "Dashboard", page: "overview", icon: "layout-dashboard", group: "OVERVIEW" },
    { label: "Reports & analytics", page: "reports", icon: "chart-no-axes-column-increasing", group: "OVERVIEW" },
    { label: "Employees", page: "employees", icon: "users", group: "WORKFORCE" },
    { label: "Locations", page: "locations", icon: "map-pin", group: "WORKFORCE" },
    { label: "Shift management", page: "shifts", icon: "calendar-clock", group: "WORKFORCE" },
    { label: "Attendance", page: "attendance", icon: "clock-3", group: "ATTENDANCE" },
    { label: "Face attendance", page: "face", icon: "scan-face", group: "ATTENDANCE" },
    { label: "Fingerprint attendance · Demo/simulation", page: "fingerprint", icon: "fingerprint", group: "ATTENDANCE" },
    { label: "Attendance machines & devices", page: "devices", icon: "monitor", group: "ATTENDANCE" },
    { label: "Overtime approvals", page: "overtime", icon: "timer", group: "ATTENDANCE" },
    { label: "Leave management", page: "leave", icon: "calendar-days", group: "HR OPERATIONS" },
    { label: "Payroll preparation", page: "payroll", icon: "wallet-cards", group: "HR OPERATIONS" },
    { label: "Notifications", page: "notifications", icon: "bell", group: "HR OPERATIONS" },
    { label: "Security & privacy", page: "security", icon: "lock-keyhole", group: "SYSTEM" },
    { label: "My profile", page: "profile", icon: "contact-round", group: "SYSTEM" },
  ],
  employee: [
    { label: "My dashboard", page: "overview", icon: "layout-dashboard", group: "MY WORKSPACE" },
    { label: "My attendance", page: "attendance", icon: "clock-3" },
    { label: "Face attendance", page: "face", icon: "scan-face" },
    { label: "My fingerprint attendance · simulation", page: "fingerprint", icon: "fingerprint" },
    { label: "Apply for leave", page: "leave", icon: "calendar-plus" },
    { label: "My shifts", page: "shifts", icon: "calendar-clock" },
    { label: "My overtime", page: "overtime", icon: "timer" },
    { label: "My payslips", page: "payslips", icon: "wallet-cards" },
    { label: "My profile", page: "profile", icon: "contact-round", group: "YOU" },
    { label: "Notifications", page: "notifications", icon: "bell" },
  ],
};

export const employees: MeridianEmployee[] = [
  { id: "MRD-1042", name: "Priya Nair", email: "priya.nair@meridian.demo", department: "Product", title: "Product Designer", location: "Bengaluru", shift: "General · 09:00–18:00", status: "Active", initials: "PN", salary: 92000, joined: "12 Feb 2022" },
  { id: "MRD-1038", name: "Arjun Desai", email: "arjun.desai@meridian.demo", department: "Engineering", title: "Senior Engineer", location: "Mumbai", shift: "General · 09:00–18:00", status: "Active", initials: "AD", salary: 148000, joined: "08 Jun 2021" },
  { id: "MRD-1086", name: "Maya Iyer", email: "maya.iyer@meridian.demo", department: "People", title: "People Partner", location: "Bengaluru", shift: "Early · 07:00–16:00", status: "Active", initials: "MI", salary: 84000, joined: "15 Aug 2023" },
  { id: "MRD-1091", name: "Kabir Shah", email: "kabir.shah@meridian.demo", department: "Finance", title: "Finance Analyst", location: "Pune", shift: "General · 09:00–18:00", status: "Probation", initials: "KS", salary: 68000, joined: "02 Sep 2025" },
  { id: "MRD-1017", name: "Aisha Khan", email: "aisha.khan@meridian.demo", department: "Customer success", title: "Account Lead", location: "Delhi", shift: "Late · 12:00–21:00", status: "On leave", initials: "AK", salary: 78000, joined: "27 Mar 2020" },
  { id: "MRD-1104", name: "Dev Patel", email: "dev.patel@meridian.demo", department: "Engineering", title: "QA Engineer", location: "Hyderabad", shift: "General · 09:00–18:00", status: "Active", initials: "DP", salary: 72000, joined: "10 Jan 2024" },
  { id: "MRD-1079", name: "Ishita Bose", email: "ishita.bose@meridian.demo", department: "Operations", title: "Operations Manager", location: "Mumbai", shift: "Early · 07:00–16:00", status: "Active", initials: "IB", salary: 112000, joined: "05 May 2022" },
  { id: "MRD-1112", name: "Nikhil Rao", email: "nikhil.rao@meridian.demo", department: "Product", title: "Product Analyst", location: "Bengaluru", shift: "General · 09:00–18:00", status: "Active", initials: "NR", salary: 76000, joined: "18 Nov 2024" },
];

export const requests: MeridianRequest[] = [
  { id: "REQ-842", name: "Maya Iyer", kind: "Leave", detail: "Annual leave · 3 days", date: "24–26 Nov", status: "Pending" },
  { id: "REQ-839", name: "Dev Patel", kind: "Attendance", detail: "Missed punch-out · 23 Nov", date: "23 Nov", status: "Pending" },
  { id: "REQ-836", name: "Arjun Desai", kind: "Overtime", detail: "Release support · 2.5 hrs", date: "22 Nov", status: "Pending" },
  { id: "REQ-831", name: "Ishita Bose", kind: "Leave", detail: "Personal leave · 1 day", date: "20 Nov", status: "Approved" },
];

export const attendanceRows = [
  { name: "Priya Nair", id: "MRD-1042", department: "Product", in: "08:54", out: "—", hours: "06h 18m", status: "Present" },
  { name: "Arjun Desai", id: "MRD-1038", department: "Engineering", in: "09:17", out: "—", hours: "05h 55m", status: "Late" },
  { name: "Maya Iyer", id: "MRD-1086", department: "People", in: "08:42", out: "—", hours: "06h 30m", status: "Present" },
  { name: "Kabir Shah", id: "MRD-1091", department: "Finance", in: "—", out: "—", hours: "—", status: "Absent" },
  { name: "Dev Patel", id: "MRD-1104", department: "Engineering", in: "09:03", out: "—", hours: "06h 09m", status: "Present" },
];

export const devices = [
  { name: "Bengaluru reception kiosk", id: "KSK-0094", type: "Attendance kiosk", location: "Bengaluru HQ", status: "Online", sync: "2 min ago", health: "Healthy" },
  { name: "Mumbai entry terminal", id: "BIO-0041", type: "Biometric terminal", location: "Mumbai branch", status: "Online", sync: "8 min ago", health: "Healthy" },
  { name: "Pune webcam station", id: "CAM-0018", type: "Webcam · simulated", location: "Pune branch", status: "Demo only", sync: "Not connected", health: "Unpaired" },
  { name: "Field mobile check-in", id: "MOB-0032", type: "Mobile · simulated", location: "Field teams", status: "Demo only", sync: "Not connected", health: "Unpaired" },
];

export const shifts = [
  { name: "General shift", hours: "09:00 – 18:00", break: "60 min", grace: "10 min", people: 86, color: "blue" },
  { name: "Early shift", hours: "07:00 – 16:00", break: "45 min", grace: "10 min", people: 24, color: "teal" },
  { name: "Late shift", hours: "12:00 – 21:00", break: "60 min", grace: "15 min", people: 18, color: "amber" },
  { name: "Night shift", hours: "21:00 – 06:00", break: "60 min", grace: "10 min", people: 12, color: "slate" },
  { name: "Field shift", hours: "Flexible · 8 hrs", break: "Flexible", grace: "—", people: 7, color: "green" },
];

export const departments = ["Engineering", "Product", "People", "Finance", "Operations", "Customer success"];
export const locations = ["Bengaluru", "Mumbai", "Pune", "Delhi", "Hyderabad"];

export const formatINR = (value: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);

export const pageTitles: Record<string, string> = {
  overview: "Workforce overview",
  employees: "Employee directory",
  devices: "Device management",
  locations: "Work locations",
  permissions: "Users & permissions",
  payroll: "Payroll preparation",
  reports: "Reports & analytics",
  security: "Security & privacy",
  settings: "Company settings",
  attendance: "Attendance monitoring",
  fingerprint: "Fingerprint attendance simulation",
  face: "Face attendance",
  leave: "Leave management",
  shifts: "Shift management",
  overtime: "Overtime requests",
  payslips: "My payslips",
  profile: "My profile",
  notifications: "Notifications",
};
