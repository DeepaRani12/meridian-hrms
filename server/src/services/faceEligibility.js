import User from '../models/User.js';

/** Resolve the account from the authenticated JWT subject; client-supplied IDs are never used. */
export async function resolveFaceEmployee(authenticatedUser) {
  const accountId = authenticatedUser?._id || authenticatedUser?.id;
  if (!accountId) return { ok: false, status: 401, code: 'account-not-found', message: 'The authenticated account could not be resolved. Sign in again.' };

  const account = await User.findById(accountId).select('employeeId role isActive');
  if (!account) return { ok: false, status: 401, code: 'account-not-found', message: 'The authenticated account no longer exists. Sign in again.' };
  if (!['employee', 'hr'].includes(account.role)) return { ok: false, status: 403, code: 'employee-role-required', message: 'Face enrollment and attendance are available only to employee and HR accounts.' };
  if (account.isActive !== true) return { ok: false, status: 403, code: 'inactive-account', message: 'This employee account is inactive. Contact an Admin.' };
  if (typeof account.employeeId !== 'string' || !account.employeeId.trim()) {
    return { ok: false, status: 403, code: 'employee-id-missing', message: 'This active account has no employee ID. Contact an Admin to complete the employee profile before using face attendance.' };
  }
  return { ok: true, employee: account };
}
