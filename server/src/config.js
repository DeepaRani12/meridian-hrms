import dotenv from 'dotenv';
dotenv.config();
const isProduction = process.env.NODE_ENV === 'production';

const configuredFaceThreshold = Number(process.env.FACE_MATCH_THRESHOLD ?? 0.5);
const faceThreshold = Number.isFinite(configuredFaceThreshold)
  ? Math.max(0, Math.min(0.6, configuredFaceThreshold))
  : 0.5;

export const config = {
  port: process.env.PORT || 5000,
  mongoUri: process.env.MONGO_URI || (isProduction ? '' : 'mongodb://127.0.0.1:27017/meridian_hrms'),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  clientUrl: process.env.CLIENT_URL || (isProduction ? '' : 'http://localhost:8080'),
  allowedOrigins: (process.env.CORS_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean),
  desktopCorsOrigin: process.env.DESKTOP_CORS_ORIGIN?.trim() || '',
  webauthnRpId: process.env.WEBAUTHN_RP_ID || (isProduction ? '' : 'localhost'),
  webauthnRpName: process.env.WEBAUTHN_RP_NAME || 'Shashwat Hardware',
  webauthnOrigins: (process.env.WEBAUTHN_ORIGINS || process.env.CLIENT_URL || (isProduction ? '' : 'http://localhost:8080')).split(',').map((origin) => origin.trim()).filter(Boolean),
  attendanceTimezone: process.env.ATTENDANCE_TIMEZONE || 'Asia/Kolkata',
  attendanceLocationPolicyConfigured: process.env.ATTENDANCE_LOCATION_POLICY_CONFIGURED === 'true',
  faceThreshold,
  faceRecognitionEnabled: !['false', '0', 'off'].includes((process.env.FACE_RECOGNITION_ENABLED || 'true').trim().toLowerCase()),
  cooldownMinutes: Number(process.env.FACE_CHECK_COOLDOWN_MINUTES || 5),
  challengeTtl: Number(process.env.CHALLENGE_TTL_SECONDS || 60),
  encryptionKey: process.env.FACE_ENCRYPTION_KEY || '',
  faceConsentVersion: process.env.FACE_CONSENT_VERSION || '2026-12-01-v1',
};
