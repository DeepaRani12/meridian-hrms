import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { config } from "./config.js";
import User from "./models/User.js";
await mongoose.connect(config.mongoUri);
const records = [
  [
    "Administrator",
    "admin@hrms.com",
    "Admin@123",
    "admin",
    "Leadership",
    "Administrator",
  ],
  ["Human Resources", "hr@hrms.com", "Hr@123456", "hr", "People", "HR Manager"],
  [
    "Aarav Sharma",
    "aarav@hrms.com",
    "Emp@12345",
    "employee",
    "Engineering",
    "Software Engineer",
  ],
  [
    "Diya Patel",
    "diya@hrms.com",
    "Emp@12345",
    "employee",
    "Design",
    "Product Designer",
  ],
  [
    "Kabir Rao",
    "kabir@hrms.com",
    "Emp@12345",
    "employee",
    "Operations",
    "Operations Associate",
  ],
];
for (let i = 0; i < records.length; i++) {
  const [name, email, password, role, department, designation] = records[i];
  await User.findOneAndUpdate(
    { email },
    {
      name,
      email,
      password: await bcrypt.hash(password, 12),
      role,
      department,
      designation,
      employeeId:
        role === "admin" ? undefined : `EMP${String(i).padStart(3, "0")}`,
      isActive: true,
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
}
console.log(
  records
    .map(([name, email, password, role]) => `${role}: ${email} / ${password}`)
    .join("\n"),
);
await mongoose.disconnect();
