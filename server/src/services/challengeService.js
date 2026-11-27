export function challengeIsValid(challenge, now = new Date()) { return Boolean(challenge && !challenge.used && new Date(challenge.expiresAt).getTime() > now.getTime()); }
export function consumeChallengeState(challenge, now = new Date()) { if (!challengeIsValid(challenge, now)) return false; challenge.used = true; return true; }
