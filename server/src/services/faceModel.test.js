import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { config } from '../config.js';
import { FACE_MODEL_VERSION, isFaceProfileUsable } from './faceModel.js';

let originalEnabled;
beforeEach(() => { originalEnabled = config.faceRecognitionEnabled; config.faceRecognitionEnabled = true; });
afterEach(() => { config.faceRecognitionEnabled = originalEnabled; });

describe('face model availability', () => {
  it('allows compatible consented profiles when the configured matching feature is enabled', () => {
    expect(isFaceProfileUsable({
      isActive: true,
      modelVersion: FACE_MODEL_VERSION,
      consentVersion: 'consent-v1',
    }, 'consent-v1')).toBe(true);
  });

  it('rejects profiles when matching is deliberately disabled', () => {
    config.faceRecognitionEnabled = false;
    expect(isFaceProfileUsable({
      isActive: true,
      modelVersion: FACE_MODEL_VERSION,
      consentVersion: 'consent-v1',
    }, 'consent-v1')).toBe(false);
  });

  it('keeps wrong versions and consent unavailable', () => {
    expect(isFaceProfileUsable({ isActive: true, modelVersion: 'other', consentVersion: 'consent-v1' }, 'consent-v1')).toBe(false);
    expect(isFaceProfileUsable({ isActive: true, modelVersion: FACE_MODEL_VERSION, consentVersion: 'old' }, 'consent-v1')).toBe(false);
    expect(isFaceProfileUsable(null, 'consent-v1')).toBe(false);
  });
});
