import User from '../models/User.js';
import EmployeeIdCounter from '../models/EmployeeIdCounter.js';

const COUNTER_ID = 'employee-code';
export const MAX_EMPLOYEE_CODE_SEQUENCE = 999999999;
const numericEmployeeCode = /^\d{1,9}$/;
const FIRST_EMPLOYEE_CODE = 1001;

export function employeeCodeSequence(employeeId) {
  return numericEmployeeCode.test(employeeId || '') ? Number(employeeId) : null;
}

export function formatEmployeeCode(sequence) {
  if (!Number.isSafeInteger(sequence) || sequence < 1 || sequence > MAX_EMPLOYEE_CODE_SEQUENCE) {
    throw new RangeError('Employee code sequence must be between 1 and 999999999.');
  }
  return String(sequence);
}

async function updateCounterAtLeast(value) {
  try {
    await EmployeeIdCounter.updateOne(
      { _id: COUNTER_ID },
      { $max: { value } },
      { upsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    await EmployeeIdCounter.updateOne(
      { _id: COUNTER_ID },
      { $max: { value } },
      { upsert: false },
    );
  }
}

export async function advanceEmployeeCodeCounter(employeeId) {
  const sequence = employeeCodeSequence(employeeId);
  if (sequence !== null) await updateCounterAtLeast(sequence);
}

async function highestExistingEmployeeCodeSequence() {
  const [result] = await User.aggregate([
    { $match: { employeeId: { $regex: '^\\d{1,9}$' } } },
    {
      $project: {
        sequence: {
          $convert: {
            input: '$employeeId',
            to: 'long',
            onError: 0,
            onNull: 0,
          },
        },
      },
    },
    { $group: { _id: null, value: { $max: '$sequence' } } },
  ]);
  return Number(result?.value || 0);
}

export async function allocateNextEmployeeCode() {
  const highest = await highestExistingEmployeeCodeSequence();
  await updateCounterAtLeast(Math.max(highest, FIRST_EMPLOYEE_CODE - 1));
  const counter = await EmployeeIdCounter.findOneAndUpdate(
    { _id: COUNTER_ID },
    { $inc: { value: 1 } },
    { new: true, upsert: false },
  );
  if (!counter) throw new Error('Employee code counter was not initialized.');
  return formatEmployeeCode(counter.value);
}

function effectiveJoiningTime(user) {
  for (const value of [user.joiningDate, user.createdAt]) {
    if (!value) continue;
    const time = new Date(value).getTime();
    if (Number.isFinite(time)) return time;
  }
  return Number.POSITIVE_INFINITY;
}

export function buildEmployeeCodeMigrationPlan(users, highestSequence = 0) {
  const candidates = users
    .filter((user) => employeeCodeSequence(user.employeeId) === null)
    .sort((left, right) => (
      effectiveJoiningTime(left) - effectiveJoiningTime(right)
      || String(left._id).localeCompare(String(right._id))
    ));

  const mappings = candidates.map((user, index) => ({
    userId: String(user._id),
    name: user.name,
    role: user.role,
    joiningDate: user.joiningDate || null,
    oldCode: user.employeeId || null,
    newCode: formatEmployeeCode(Math.max(highestSequence, FIRST_EMPLOYEE_CODE - 1) + index + 1),
  }));
  return {
    mappings,
    rollback: mappings.map(({ userId, name, oldCode, newCode }) => ({
      userId,
      name,
      restoreCode: oldCode,
      codeToRevert: newCode,
    })),
  };
}

export async function getEmployeeCodeMigrationPreview() {
  const [highest, users] = await Promise.all([
    highestExistingEmployeeCodeSequence(),
    User.find({ role: { $in: ['employee', 'hr'] } })
      .select('_id name role employeeId joiningDate createdAt')
      .lean(),
  ]);
  const plan = buildEmployeeCodeMigrationPlan(users, highest);
  return {
    previewOnly: true,
    highestExistingSequence: Math.max(highest, FIRST_EMPLOYEE_CODE - 1),
    mappings: plan.mappings,
    rollback: plan.rollback,
  };
}
