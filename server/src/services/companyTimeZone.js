export function resolveCompanyTimeZone(policyTimeZone, configuredFallback = 'Asia/Kolkata') {
  return typeof policyTimeZone === 'string' && policyTimeZone.trim() ? policyTimeZone.trim() : configuredFallback;
}
