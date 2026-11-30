import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import app from "../src/app.js";
import { config } from "../src/config.js";
import User from "../src/models/User.js";
import Profile from "../src/models/FaceProfile.js";
import Challenge from "../src/models/FaceChallenge.js";
import Attempt from "../src/models/FaceAttemptLog.js";
import Attendance from "../src/models/Attendance.js";

await mongoose.connect(config.mongoUri);
const originalCooldown = config.cooldownMinutes;
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const users = [];
const server = app.listen(0);

async function addUser(label) {
  const user = await User.create({
    employeeId: `FACE-SMOKE-${label}-${suffix}`,
    name: `Face Smoke ${label}`,
    email: `face-smoke-${label}-${suffix}@example.invalid`,
    password: "temporary-smoke-password",
    role: "employee",
    isActive: true,
  });
  users.push(user);
  return { user, token: jwt.sign({ sub: String(user._id) }, config.jwtSecret) };
}

async function call(base, path, method, token, body) {
  return fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

try {
  const base = await new Promise((resolve) => server.once("listening", () => resolve(`http://127.0.0.1:${server.address().port}/api`)));
  const { user, token } = await addUser("enrolled");
  const { token: otherToken } = await addUser("unenrolled");
  const { token: wrongOwnerToken } = await addUser("wrong-owner");
  const samples = Array.from({ length: 5 }, () => Array(128).fill(0));
  const descriptor = Array(128).fill(0);
  descriptor[0] = 0.05;

  const enrollment = await call(base, "/face/enroll", "POST", token, { descriptors: samples, consent: true });
  assert.equal(enrollment.status, 201, "five valid samples enroll successfully");
  console.log("PASS enrollment request/response");

  config.cooldownMinutes = 0;
  const firstChallenge = await call(base, "/face/challenge", "POST", token);
  const firstChallengeBody = await firstChallenge.json();
  assert.equal(firstChallenge.status, 201);
  assert.ok(firstChallengeBody.challengeId);
  const checkIn = await call(base, "/face/verify-attendance", "POST", token, { descriptor, challengeId: firstChallengeBody.challengeId });
  const checkInBody = await checkIn.json();
  assert.equal(checkIn.status, 200);
  assert.equal(checkInBody.action, "check-in");
  console.log("PASS check-in recorded");

  await Attendance.updateOne({ employee: user._id }, { $set: { checkIn: new Date(Date.now() - 60 * 60 * 1000) } });
  const secondChallenge = await call(base, "/face/challenge", "POST", token);
  const secondChallengeBody = await secondChallenge.json();
  const checkOut = await call(base, "/face/verify-attendance", "POST", token, { descriptor, challengeId: secondChallengeBody.challengeId });
  const checkOutBody = await checkOut.json();
  assert.equal(checkOut.status, 200);
  assert.equal(checkOutBody.action, "check-out");
  assert.ok(checkOutBody.attendance.checkOut);
  assert.ok(checkOutBody.attendance.workingHours >= 0.99 && checkOutBody.attendance.workingHours <= 1.01);
  const stored = await Attendance.findOne({ employee: user._id });
  assert.equal(stored.method, "face");
  const myAttendance = await call(base, "/attendance/me", "GET", token);
  const myAttendanceBody = await myAttendance.json();
  assert.ok(myAttendanceBody.items.some((item) => item._id === String(stored._id) && item.method === "face"));
  console.log("PASS check-out updates the same row and /attendance/me returns it");

  const completeChallenge = await call(base, "/face/challenge", "POST", token);
  const completeChallengeBody = await completeChallenge.json();
  const alreadyComplete = await call(base, "/face/verify-attendance", "POST", token, { descriptor, challengeId: completeChallengeBody.challengeId });
  assert.equal(alreadyComplete.status, 409);
  console.log("PASS already-complete guard");

  const mismatchChallenge = await call(base, "/face/challenge", "POST", token);
  const mismatchChallengeBody = await mismatchChallenge.json();
  const farDescriptor = Array(128).fill(1);
  const mismatch = await call(base, "/face/verify-attendance", "POST", token, { descriptor: farDescriptor, challengeId: mismatchChallengeBody.challengeId });
  assert.equal(mismatch.status, 403);
  assert.match((await mismatch.json()).message, /did not match/i);
  console.log("PASS nonmatching descriptor rejected");

  const malformedChallenge = await call(base, "/face/challenge", "POST", token);
  const malformedChallengeBody = await malformedChallenge.json();
  const malformed = await call(base, "/face/verify-attendance", "POST", token, { descriptor: [0, 1], challengeId: malformedChallengeBody.challengeId });
  assert.equal(malformed.status, 400);
  const stillUnused = await Challenge.findById(malformedChallengeBody.challengeId);
  assert.equal(stillUnused.used, false, "malformed request must not consume its valid challenge");
  console.log("PASS malformed descriptor does not burn challenge");

  const crossUserChallenge = await call(base, "/face/challenge", "POST", otherToken);
  const crossUserChallengeBody = await crossUserChallenge.json();
  const wrongOwner = await call(base, "/face/verify-attendance", "POST", wrongOwnerToken, { descriptor, challengeId: crossUserChallengeBody.challengeId });
  assert.equal(wrongOwner.status, 400);
  const unenrolled = await call(base, "/face/verify-attendance", "POST", otherToken, { descriptor, challengeId: crossUserChallengeBody.challengeId });
  assert.equal(unenrolled.status, 403);
  assert.match((await unenrolled.json()).message, /register your face/i);
  console.log("PASS challenge is user-bound and unenrolled user is rejected");
} finally {
  config.cooldownMinutes = originalCooldown;
  await Promise.all(users.map(async (user) => {
    await Promise.all([
      Profile.deleteMany({ employee: user._id }),
      Challenge.deleteMany({ employee: user._id }),
      Attempt.deleteMany({ employee: user._id }),
      Attendance.deleteMany({ employee: user._id }),
      User.deleteOne({ _id: user._id }),
    ]);
  }));
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
}
