import { z } from 'zod';
import AttendanceMachine from '../models/AttendanceMachine.js';
import AttendanceMachineMapping from '../models/AttendanceMachineMapping.js';
import AttendancePolicy from '../models/AttendancePolicy.js';
import User from '../models/User.js';
import WorkLocation from '../models/WorkLocation.js';
import RawPunchEvent from '../models/RawPunchEvent.js';
import { config } from '../config.js';
import { recordAudit } from '../services/auditService.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const machineInput = z.object({
  name: z.string().trim().min(2).max(120),
  serialNumber: z.string().trim().min(1).max(80).transform((value) => value.toUpperCase()),
  workLocation: objectId,
  timeZone: z.string().trim().min(1).max(100).optional(),
  modelNote: z.string().trim().max(1000).optional(),
  isActive: z.boolean().optional(),
});
const mappingInput = z.object({
  employeeId: z.string().trim().min(1).max(80).optional(),
  deviceUserId: z.string().trim().min(1).max(80).optional(),
  numericDeviceUserId: z.preprocess(
    (value) => value === '' ? undefined : value,
    z.string().trim().regex(/^[1-9]\d{0,11}$/).optional(),
  ),
  cardNumber: z.string().trim().max(80).optional(),
  attendanceMode: z.enum(['office_machine', 'onsite_phone', 'either']),
  isActive: z.boolean().optional(),
});
const errorResponse = (res, status, message) => res.status(status).json({ message });
const validId = (value) => objectId.safeParse(value).success;

function isValidTimeZone(value) {
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; }
  catch { return false; }
}

function machineStatus(lastSeenAt, now = Date.now()) {
  if (!lastSeenAt) return 'Never connected';
  const minutes = Math.max(0, Math.floor((now - new Date(lastSeenAt).getTime()) / 60000));
  return minutes < 5 ? 'Online' : `Last seen ${minutes} min ago`;
}

export async function listMachines(_req, res) {
  const items = await AttendanceMachine.find().populate('workLocation', 'name type isActive').sort({ name: 1 }).lean();
  const mappedCounts = await Promise.all(items.map((item) => AttendanceMachineMapping.countDocuments({ machine: item._id, isActive: true })));
  res.json({ items: items.map((item, index) => ({ ...item, mappedEmployeeCount: mappedCounts[index], status: machineStatus(item.lastSeenAt) })) });
}

export async function createMachine(req, res) {
  const parsed = machineInput.safeParse(req.body);
  if (!parsed.success) return errorResponse(res, 400, 'Enter a name, unique serial number and work location.');
  const { timeZone, ...data } = parsed.data;
  const location = await WorkLocation.findOne({ _id: data.workLocation, isActive: true });
  if (!location) return errorResponse(res, 404, 'Choose an active work location.');
  const policy = await AttendancePolicy.findOne({ key: 'company' }).lean();
  const resolvedTimeZone = timeZone || policy?.timeZone || config.attendanceTimezone;
  if (!isValidTimeZone(resolvedTimeZone)) return errorResponse(res, 400, 'Enter a valid time zone.');
  try {
    const item = await AttendanceMachine.create({
      ...data,
      timeZone: resolvedTimeZone,
      modelNote: data.modelNote || '',
      isActive: data.isActive ?? true,
      createdBy: req.user.id,
    });
    await recordAudit({ actor: req.user.id, action: 'attendance-machine.created', entityType: 'attendance-machine', entityId: String(item.id) });
    return res.status(201).json({ item: { ...item.toObject(), status: 'Never connected' } });
  } catch (error) {
    if (error.code === 11000) return errorResponse(res, 409, 'A machine with this serial number is already registered.');
    throw error;
  }
}

export async function updateMachine(req, res) {
  if (!validId(req.params.machineId)) return errorResponse(res, 404, 'Attendance machine not found.');
  const parsed = machineInput.partial().safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data || {}).length === 0) return errorResponse(res, 400, 'Provide valid machine details to update.');
  const updates = { ...parsed.data };
  if (updates.workLocation && !await WorkLocation.exists({ _id: updates.workLocation, isActive: true })) return errorResponse(res, 404, 'Choose an active work location.');
  if (updates.timeZone && !isValidTimeZone(updates.timeZone)) return errorResponse(res, 400, 'Enter a valid time zone.');
  try {
    const item = await AttendanceMachine.findByIdAndUpdate(req.params.machineId, updates, { new: true, runValidators: true }).populate('workLocation', 'name type');
    if (!item) return errorResponse(res, 404, 'Attendance machine not found.');
    const action = updates.isActive === false ? 'attendance-machine.deactivated' : 'attendance-machine.updated';
    await recordAudit({ actor: req.user.id, action, entityType: 'attendance-machine', entityId: String(item.id) });
    return res.json({ item: { ...item.toObject(), status: machineStatus(item.lastSeenAt) } });
  } catch (error) {
    if (error.code === 11000) return errorResponse(res, 409, 'A machine with this serial number is already registered.');
    throw error;
  }
}

export async function listMappings(req, res) {
  if (!validId(req.params.machineId)) return errorResponse(res, 404, 'Attendance machine not found.');
  const machine = await AttendanceMachine.findById(req.params.machineId).select('_id');
  if (!machine) return errorResponse(res, 404, 'Attendance machine not found.');
  const [items, punches] = await Promise.all([
    AttendanceMachineMapping.find({ machine: machine.id }).populate('employee', 'employeeId name department role isActive').sort({ deviceUserId: 1 }).lean(),
    RawPunchEvent.aggregate([
      { $match: { machine: machine._id } },
      { $sort: { deviceTime: -1 } },
      { $group: { _id: '$deviceUserId', lastPunchAt: { $first: '$deviceTime' } } },
    ]),
  ]);
  const latestPunchByDeviceId = new Map(punches.map((item) => [item._id, item.lastPunchAt]));
  res.json({ items: items.map((item) => ({ ...item, lastPunchAt: latestPunchByDeviceId.get(item.deviceUserId) || null })) });
}

export async function listEmployeeMappings(req, res) {
  if (!validId(req.params.employeeId)) return errorResponse(res, 404, 'Employee not found.');
  const employee = await User.findOne({ _id: req.params.employeeId, role: 'employee' }).select('_id');
  if (!employee) return errorResponse(res, 404, 'Employee not found.');
  const items = await AttendanceMachineMapping.find({ employee: employee.id })
    .populate({ path: 'machine', select: 'name serialNumber workLocation', populate: { path: 'workLocation', select: 'name' } })
    .sort({ createdAt: -1 }).lean();
  const punches = await RawPunchEvent.aggregate([
    { $match: { machine: { $in: items.map((item) => item.machine?._id).filter(Boolean) } } },
    { $sort: { deviceTime: -1 } },
    { $group: { _id: { machine: '$machine', deviceUserId: '$deviceUserId' }, lastPunchAt: { $first: '$deviceTime' } } },
  ]);
  const latestPunchByMapping = new Map(punches.map((item) => [`${item._id.machine}:${item._id.deviceUserId}`, item.lastPunchAt]));
  res.json({ items: items.map((item) => ({
    ...item,
    lastPunchAt: latestPunchByMapping.get(`${item.machine?._id}:${item.deviceUserId}`) || null,
  })) });
}

export async function createMapping(req, res) {
  if (!validId(req.params.machineId)) return errorResponse(res, 404, 'Active attendance machine not found.');
  const parsed = mappingInput.safeParse(req.body);
  if (!parsed.success || !parsed.data.employeeId) return errorResponse(res, 400, 'Choose an employee and attendance mode.');
  const machine = await AttendanceMachine.findOne({ _id: req.params.machineId, isActive: true }).select('_id');
  if (!machine) return errorResponse(res, 404, 'Active attendance machine not found.');
  const employee = await User.findOne({ employeeId: parsed.data.employeeId, role: 'employee', isActive: true }).select('_id employeeId');
  if (!employee) return errorResponse(res, 404, 'Choose an active employee with an employee code.');
  const { employeeId: _employeeId, numericDeviceUserId, ...data } = parsed.data;
  try {
    const item = await AttendanceMachineMapping.create({
      ...data,
      deviceUserId: numericDeviceUserId || data.deviceUserId || employee.employeeId,
      cardNumber: data.cardNumber || undefined,
      machine: machine.id,
      employee: employee.id,
      createdBy: req.user.id,
    });
    await recordAudit({ actor: req.user.id, subject: employee.id, action: 'attendance-machine.mapping-created', entityType: 'attendance-machine-mapping', entityId: String(item.id), metadata: { machine: String(machine.id) } });
    return res.status(201).json({ item });
  } catch (error) {
    if (error.code === 11000) return errorResponse(res, 409, 'This device user ID or employee is already mapped on this machine.');
    throw error;
  }
}

export async function updateMapping(req, res) {
  if (!validId(req.params.machineId) || !validId(req.params.mappingId)) return errorResponse(res, 404, 'Machine employee mapping not found.');
  const parsed = mappingInput.partial().safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data || {}).length === 0) return errorResponse(res, 400, 'Provide valid mapping details to update.');
  const updates = { ...parsed.data };
  const numericDeviceUserIdWasProvided = Object.hasOwn(req.body || {}, 'numericDeviceUserId');
  const numericDeviceUserId = updates.numericDeviceUserId;
  delete updates.numericDeviceUserId;
  let employee;
  if (updates.employeeId) {
    employee = await User.findOne({ employeeId: updates.employeeId, role: 'employee', isActive: true }).select('_id employeeId');
    if (!employee) return errorResponse(res, 404, 'Choose an active employee with an employee code.');
    delete updates.employeeId;
    updates.employee = employee.id;
  }
  if (numericDeviceUserIdWasProvided) {
    const resolvedDeviceUserId = numericDeviceUserId || updates.deviceUserId || employee?.employeeId;
    if (!resolvedDeviceUserId) return errorResponse(res, 400, 'Provide an employee code or numeric device user ID.');
    updates.deviceUserId = resolvedDeviceUserId;
  }
  if (updates.cardNumber === '') updates.cardNumber = undefined;
  try {
    const item = await AttendanceMachineMapping.findOneAndUpdate(
      { _id: req.params.mappingId, machine: req.params.machineId },
      updates,
      { new: true, runValidators: true },
    ).populate('employee', 'employeeId name department role isActive');
    if (!item) return errorResponse(res, 404, 'Machine employee mapping not found.');
    const action = updates.isActive === false ? 'attendance-machine.mapping-deactivated' : 'attendance-machine.mapping-updated';
    await recordAudit({ actor: req.user.id, subject: employee?.id, action, entityType: 'attendance-machine-mapping', entityId: String(item.id) });
    return res.json({ item });
  } catch (error) {
    if (error.code === 11000) return errorResponse(res, 409, 'This device user ID or employee is already mapped on this machine.');
    throw error;
  }
}

export { machineStatus };
