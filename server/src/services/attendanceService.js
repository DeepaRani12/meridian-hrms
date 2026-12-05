import Attendance from '../models/Attendance.js';
import { config } from '../config.js';

export const attendanceAction = (attendance) => !attendance
  ? 'check-in'
  : !attendance.checkOut ? 'check-out' : null;

function conflict(message, status = 409) {
  return Object.assign(new Error(message), { status });
}

/** The shared, race-safe write path for device and basic face attendance. */
export async function recordAttendancePunch({ employee, date, action, method, now = new Date(), location, credential }) {
  const current = await Attendance.findOne({ employee, date });
  const required = attendanceAction(current);
  if (!required || required !== action) {
    throw conflict(required ? `Attendance state requires ${required === 'check-in' ? 'Punch In' : 'Punch Out'}; request a new challenge` : 'Attendance is already complete for this workday');
  }

  const previousPunch = current?.checkOut || current?.checkIn;
  if (previousPunch && now - previousPunch < config.cooldownMinutes * 60_000) {
    throw conflict(`Please wait ${config.cooldownMinutes} minutes before your next attendance action`, 429);
  }

  if (action === 'check-in') {
    try {
      const attendance = await Attendance.create({
        employee, date, checkIn: now, method, checkInMethod: method,
        ...(location ? { checkInLocation: location } : {}),
        ...(credential ? { checkInCredential: credential } : {}),
        status: 'present',
      });
      return { attendance, action };
    } catch (error) {
      if (error.code === 11000) throw conflict('Another attendance action was recorded for this workday; refresh and try again');
      throw error;
    }
  }

  const attendance = await Attendance.findOneAndUpdate(
    { _id: current.id, employee, date, $or: [{ checkOut: { $exists: false } }, { checkOut: null }] },
    { $set: {
      checkOut: now,
      workingHours: Math.max(0, (now - current.checkIn) / 3_600_000),
      method,
      checkOutMethod: method,
      ...(location ? { checkOutLocation: location } : {}),
      ...(credential ? { checkOutCredential: credential } : {}),
    } },
    { new: true, runValidators: true },
  );
  if (!attendance) throw conflict('Attendance was already checked out; refresh and try again');
  return { attendance, action };
}
