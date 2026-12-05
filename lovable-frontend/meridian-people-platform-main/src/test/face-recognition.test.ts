import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleQuality } from '@/lib/face-recognition';

const video = { videoWidth: 640, videoHeight: 480 } as HTMLVideoElement;
const detection = { detection: { score: 0.9, box: { x: 200, y: 80, width: 240, height: 300 } } };
const resultList = (...items: unknown[]) => items as Parameters<typeof sampleQuality>[0];

afterEach(() => vi.restoreAllMocks());

describe('browser face sample quality checks', () => {
  it('rejects missing, multiple, low-confidence and poorly framed faces', () => {
    expect(sampleQuality(resultList(), video)).toMatch(/No face detected/);
    expect(sampleQuality(resultList(detection, detection), video)).toMatch(/More than one face/);
    expect(sampleQuality(resultList({ detection: { ...detection.detection, score: 0.2 } }), video)).toMatch(/Hold still/);
    expect(sampleQuality(resultList({ detection: { ...detection.detection, box: { x: 10, y: 80, width: 60, height: 60 } } }), video)).toMatch(/Move closer/);
  });

  it('rejects low-light samples and accepts a centered, sufficiently bright face', () => {
    const pixels = (level: number) => new Uint8ClampedArray(24 * 24 * 4).map((_value, index) => index % 4 === 3 ? 255 : level);
    const context = { drawImage: vi.fn(), getImageData: vi.fn(() => ({ data: pixels(20) })) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as never);
    expect(sampleQuality(resultList(detection), video)).toMatch(/too dark/);
    context.getImageData.mockImplementation(() => ({ data: pixels(120) }));
    expect(sampleQuality(resultList(detection), video)).toBeNull();
  });
});
