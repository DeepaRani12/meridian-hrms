import { describe, expect, it, vi } from "vitest";
import type * as faceapi from "@vladmandic/face-api";

vi.mock("@vladmandic/face-api", () => ({
  tf: {},
  nets: {
    tinyFaceDetector: { loadFromUri: vi.fn() },
    ssdMobilenetv1: { loadFromUri: vi.fn() },
    faceLandmark68Net: { loadFromUri: vi.fn() },
    faceRecognitionNet: { loadFromUri: vi.fn() },
  },
}));

import { descriptorToNumberArray, detectFaceDescriptorWithSsd } from "@/lib/face-recognition";

describe("face descriptor inference", () => {
  it("uses the same SSD, landmarks, and recognition pipeline for descriptors", async () => {
    const video = document.createElement("video");
    const result = [{ descriptor: new Float32Array(128).fill(0.25) }];
    class FakeSsdMobilenetv1Options {
      constructor(public readonly options: { minConfidence: number }) {}
    }
    const withFaceDescriptors = vi.fn().mockResolvedValue(result);
    const withFaceLandmarks = vi.fn(() => ({ withFaceDescriptors }));
    const detectAllFaces = vi.fn(
      (_video: HTMLVideoElement, _options: FakeSsdMobilenetv1Options) => ({ withFaceLandmarks }),
    );
    const api = {
      detectAllFaces,
      SsdMobilenetv1Options: FakeSsdMobilenetv1Options,
    } as unknown as Pick<typeof faceapi, "detectAllFaces" | "SsdMobilenetv1Options">;

    await expect(detectFaceDescriptorWithSsd(video, api)).resolves.toBe(result);

    expect(detectAllFaces).toHaveBeenCalledWith(video, expect.any(FakeSsdMobilenetv1Options));
    expect(
      (detectAllFaces.mock.calls[0]?.[1] as InstanceType<typeof FakeSsdMobilenetv1Options>).options,
    ).toEqual({ minConfidence: 0.65 });
    expect(withFaceLandmarks).toHaveBeenCalledOnce();
    expect(withFaceDescriptors).toHaveBeenCalledOnce();
  });

  it("serializes a Float32Array descriptor as a plain numeric array", () => {
    const descriptor = new Float32Array([0.1, 0.2, 0.3]);
    const serialized = descriptorToNumberArray(descriptor);

    expect(Array.isArray(serialized)).toBe(true);
    expect(serialized).toEqual(Array.from(descriptor));
    expect(JSON.parse(JSON.stringify({ descriptor: serialized })).descriptor).toEqual(serialized);
  });
});
