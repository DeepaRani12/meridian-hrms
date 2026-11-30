import * as faceapi from "@vladmandic/face-api";

let modelsPromise: Promise<void> | undefined;
let ssdModelPromise: Promise<void> | undefined;
export async function loadFaceModels() {
  if (!modelsPromise)
    modelsPromise = (async () => {
      const tf = faceapi.tf as typeof faceapi.tf & {
        setBackend: (name: "webgl" | "cpu") => Promise<boolean>;
        ready: () => Promise<void>;
      };
      try {
        if (!(await tf.setBackend("webgl"))) throw new Error("WebGL unavailable");
      } catch {
        if (!(await tf.setBackend("cpu")))
          throw new Error("WebGL and CPU backends are unavailable");
      }
      await tf.ready();
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri("/models"),
        faceapi.nets.faceLandmark68Net.loadFromUri("/models"),
        faceapi.nets.faceRecognitionNet.loadFromUri("/models"),
      ]);
    })().catch((error) => {
      modelsPromise = undefined;
      throw error;
    });
  await modelsPromise;
  return faceapi;
}

export async function loadSsdFaceModel() {
  if (!ssdModelPromise)
    ssdModelPromise = faceapi.nets.ssdMobilenetv1.loadFromUri("/models").catch((error) => {
      ssdModelPromise = undefined;
      throw error;
    });
  await ssdModelPromise;
}

export function detectFaceDescriptorWithSsd(
  video: HTMLVideoElement,
  api: Pick<typeof faceapi, "detectAllFaces" | "SsdMobilenetv1Options"> = faceapi,
) {
  return api
    .detectAllFaces(video, new api.SsdMobilenetv1Options({ minConfidence: 0.65 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
}

export function descriptorToNumberArray(descriptor: ArrayLike<number>): number[] {
  return Array.from(descriptor);
}

export function sampleQuality(
  found: faceapi.WithFaceDescriptor<faceapi.WithFaceLandmarks<faceapi.WithFaceDetection<object>>>[],
  video: HTMLVideoElement,
): string | null {
  if (found.length === 0) return "No face detected. Center your face in the guide.";
  if (found.length !== 1) return "More than one face detected. Make sure you are alone in frame.";
  const detection = found[0]!.detection;
  const box = detection.box;
  if (detection.score < 0.62) return "Hold still and face the camera clearly.";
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
  for (let index = 0; index < pixels.length; index += 4)
    luminance += ((pixels[index] ?? 0) + (pixels[index + 1] ?? 0) + (pixels[index + 2] ?? 0)) / 3;
  return luminance / (pixels.length / 4) < 45 ? "The image is too dark. Add more light." : null;
}

export function eyeAspectRatio(points: Array<faceapi.Point | undefined>) {
  const distance = (a: faceapi.Point, b: faceapi.Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const [p0, p1, p2, p3, p4, p5] = points;
  if (!p0 || !p1 || !p2 || !p3 || !p4 || !p5) return 0;
  return (distance(p1, p5) + distance(p2, p4)) / (2 * distance(p0, p3));
}
