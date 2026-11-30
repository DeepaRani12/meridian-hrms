import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import { config } from "./config.js";
import { auth, allow } from "./middleware/auth.js";
import { errors, notFound } from "./middleware/errors.js";
import * as authController from "./controllers/authController.js";
import * as face from "./controllers/faceController.js";
import * as hr from "./controllers/hrController.js";
const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: "32kb" }));
app.use(morgan("tiny"));
const authLimiter = rateLimit({
  windowMs: 60000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
});
app.get("/api/health", (req, res) => res.json({ status: "ok" }));
app.post("/api/auth/login", authLimiter, authController.login);
app.use("/api", auth);
app.get("/api/auth/me", authController.me);
app.post("/api/auth/change-password", authController.changePassword);
app.get("/api/employees", allow("admin", "hr"), hr.employees);
app.post("/api/employees", allow("admin", "hr"), hr.createEmployee);
app.patch("/api/employees/:id", allow("admin", "hr"), hr.updateEmployee);
app.delete("/api/employees/:id", allow("admin"), hr.deleteEmployee);
app.get("/api/attendance", allow("admin", "hr"), hr.attendanceList);
app.post("/api/attendance/manual", allow("admin", "hr"), hr.manualAttendance);
app.get("/api/attendance/me", hr.myAttendance);
app.get("/api/dashboard", allow("admin", "hr"), hr.dashboard);
app.post("/api/face/enroll", face.enroll);
app.delete("/api/face/enroll/me", face.removeMe);
app.delete(
  "/api/face/enroll/:employeeId",
  allow("admin", "hr"),
  face.removeEmployee,
);
app.get("/api/face/status/me", face.statusMe);
app.get("/api/face/status", allow("admin", "hr"), face.statusList);
app.post("/api/face/challenge", authLimiter, face.challenge);
app.post("/api/face/verify-attendance", authLimiter, face.verifyAttendance);
app.get("/api/face/attempts", allow("admin", "hr"), face.attempts);
app.use(notFound);
app.use(errors);
export default app;
