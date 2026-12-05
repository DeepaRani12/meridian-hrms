import type {
  Point,
  WithFaceDetection,
  WithFaceDescriptor,
  WithFaceLandmarks,
} from "@vladmandic/face-api";

type DetectedFace = WithFaceLandmarks<WithFaceDetection<object>>;
type DescribedFace = WithFaceDescriptor<DetectedFace>;
type FaceApi = typeof import("@vladmandic/face-api");

let modelLoad: Promise<FaceApi> | undefined;

/** The browser-only engine adapter. Enrollment and attendance use the same model pipeline. */
export async function loadFaceModels(): Promise<FaceApi> {
  if (!modelLoad) {
    modelLoad = (async () => {
      const faceapi = await import("@vladmandic/face-api");
      const tf = faceapi.tf as typeof faceapi.tf & {
        setBackend: (name: "webgl" | "cpu") => Promise<boolean>;
        ready: () => Promise<void>;
      };
      try {
        if (!(await tf.setBackend("webgl"))) throw new Error("WebGL is unavailable");
      } catch {
        if (!(await tf.setBackend("cpu"))) throw new Error("WebGL and CPU backends are unavailable");
      }
      await tf.ready();
      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri("/models"),
        faceapi.nets.faceLandmark68Net.loadFromUri("/models"),
        faceapi.nets.faceRecognitionNet.loadFromUri("/models"),
      ]);
      return faceapi;
    })().catch((error: unknown) => {
      modelLoad = undefined;
      throw error;
    });
  }
  return modelLoad;
}

export async function detectFace(video: HTMLVideoElement): Promise<DetectedFace[]> {
  const faceapi = await loadFaceModels();
  return faceapi
    .detectAllFaces(video, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.62 }))
    .withFaceLandmarks();
}

export function sampleQuality(found: DetectedFace[], video: HTMLVideoElement): string | null {
  if (found.length === 0) return "No face detected. Center your face in the guide.";
  if (found.length !== 1) return "More than one face detected. Make sure you are alone in frame.";
  const box = found[0]!.detection.box;
  if (found[0]!.detection.score < 0.62) return "Hold still and face the camera clearly.";
  if (box.width < video.videoWidth * 0.16) return "Move closer to the camera.";
  if (Math.abs(box.x + box.width / 2 - video.videoWidth / 2) > video.videoWidth * 0.24)
    return "Center your face in the guide.";

  const canvas = document.createElement("canvas");
  canvas.width = 24;
  canvas.height = 24;
  const context = canvas.getContext("2d");
  if (!context) return "Could not check lighting. Try again.";
  context.drawImage(video, 0, 0, 24, 24);
  const pixels = context.getImageData(0, 0, 24, 24).data;
  let luminance = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    luminance += ((pixels[index] ?? 0) + (pixels[index + 1] ?? 0) + (pixels[index + 2] ?? 0)) / 3;
  }
  return luminance / (pixels.length / 4) < 45 ? "The image is too dark. Add more light." : null;
}

/** One full-resolution capture using SSD MobileNet, 68 landmarks and the 128-value descriptor net. */
export async function captureFaceDescriptor(video: HTMLVideoElement): Promise<{ descriptor?: number[]; error?: string }> {
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2)
    return { error: "Camera is still starting. Wait a moment and try again." };
  const faceapi = await loadFaceModels();
  const found = await faceapi
    .detectAllFaces(video, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.62 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
  const quality = sampleQuality(found, video);
  if (quality) return { error: quality };
  const descriptor = found[0]?.descriptor;
  if (!descriptor || descriptor.length !== 128)
    return { error: "Could not create a face sample. Adjust your position and try again." };
  return { descriptor: Array.from(descriptor) };
}

export function eyeAspectRatio(points: Array<Point | undefined>): number {
  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const [p0, p1, p2, p3, p4, p5] = points;
  if (!p0 || !p1 || !p2 || !p3 || !p4 || !p5) return 0;
  return (distance(p1, p5) + distance(p2, p4)) / (2 * distance(p0, p3));
}
