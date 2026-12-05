import { config } from '../config.js';

// Keep this identifier synchronized with the pinned @vladmandic/face-api package and recognition weights.
export const FACE_MODEL_VERSION = '@vladmandic/face-api@1.7.15/face-recognition-net';
// Enables basic 1:1 descriptor matching. This is not server-side liveness/PAD.
export function isFaceMatchingOperational() {
  return config.faceRecognitionEnabled;
}

// Kept as a getter for callers that need to inspect the runtime flag. The
// exported value below remains compatible with older diagnostics/tests.
export const FACE_MATCHING_OPERATIONAL = isFaceMatchingOperational();

export function isFaceProfileUsable(profile, consentVersion) {
  return Boolean(
    isFaceMatchingOperational() &&
    profile?.isActive &&
    profile.modelVersion === FACE_MODEL_VERSION &&
    profile.consentVersion === consentVersion,
  );
}
