import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  Check,
  LoaderCircle,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  employeeApi,
  faceApi,
  type ApiUser,
  type BackendEmployee,
  type FaceAttempt,
  type FaceAttendanceResult,
} from "@/lib/api";
import {
  detectFaceDescriptorWithSsd,
  descriptorToNumberArray,
  eyeAspectRatio,
  loadFaceModels,
  loadSsdFaceModel,
  sampleQuality,
} from "@/lib/face-recognition";
import { runOnce } from "@/lib/face-attendance-flow";

type FaceDetection = import("@vladmandic/face-api").WithFaceLandmarks<
  import("@vladmandic/face-api").WithFaceDetection<object>
>;
type FaceFrame = FaceDetection | import("@vladmandic/face-api").WithFaceDescriptor<FaceDetection>;

const views = [
  "Look straight ahead",
  "Turn slightly to your left",
  "Turn slightly to your right",
  "Tilt your chin slightly up",
  "Tilt your chin slightly down",
];
const errorText = (cause: unknown) =>
  cause instanceof Error ? cause.message : "The face request failed. Please try again.";
const faceNames = {
  blink: "Blink once",
  turn_left: "Turn your head slightly left",
  turn_right: "Turn your head slightly right",
};

function CameraPanel({
  active,
  onDetection,
  onClose,
  onCameraReady,
  withDescriptors = false,
}: {
  active: boolean;
  onDetection: (found: FaceFrame[], video: HTMLVideoElement) => void;
  onClose: () => void;
  onCameraReady?: (ready: boolean) => void;
  withDescriptors?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [cameraError, setCameraError] = useState("");
  const [modelState, setModelState] = useState("Loading face models…");
  const [faceApiModule, setFaceApiModule] = useState<typeof import("@vladmandic/face-api") | null>(
    null,
  );
  useEffect(() => {
    let alive = true;
    loadFaceModels()
      .then((api) => {
        if (alive) {
          setFaceApiModule(api);
          setModelState("");
        }
      })
      .catch((error: unknown) => {
        if (alive) setModelState(`Face models could not load: ${errorText(error)}`);
      });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    let stream: MediaStream | undefined;
    let alive = true;
    const videoElement = videoRef.current;
    setCameraError("");
    onCameraReady?.(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("This browser does not support camera access.");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user" }, audio: false })
      .then((result) => {
        stream = result;
        if (!alive) {
          result.getTracks().forEach((track) => track.stop());
          return;
        }
        if (videoElement) {
          videoElement.srcObject = result;
          void videoElement
            .play()
            .then(() => {
              if (!alive) return;
              onCameraReady?.(true);
              void loadSsdFaceModel().catch(() => undefined);
            })
            .catch(() => {
              setCameraError(
                "The camera opened but could not start video. Close the camera and try again.",
              );
            });
        }
      })
      .catch((error: unknown) => {
        const name = error instanceof DOMException ? error.name : "";
        setCameraError(
          name === "NotAllowedError"
            ? "Camera permission was denied. Allow camera access in browser settings."
            : name === "NotFoundError"
              ? "No camera was found on this device."
              : "Could not start camera. Check browser permissions and use HTTPS or localhost.",
        );
      });
    return () => {
      alive = false;
      stream?.getTracks().forEach((track) => track.stop());
      if (videoElement) videoElement.srcObject = null;
      onCameraReady?.(false);
    };
  }, [active, onCameraReady]);
  useEffect(() => {
    if (!active || !faceApiModule) return;
    let alive = true;
    let frame = 0;
    let last = 0;
    let lastDescriptorAttempt = 0;
    let busy = false;
    let emptyFrames = 0;
    const loop = async (now: number) => {
      frame = requestAnimationFrame(loop);
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || now - last < 180 || busy) return;
      if (withDescriptors && now - lastDescriptorAttempt < 700) return;
      last = now;
      if (withDescriptors) lastDescriptorAttempt = now;
      busy = true;
      try {
        let found: FaceFrame[];
        if (withDescriptors) {
          await loadSsdFaceModel();
          found = await detectFaceDescriptorWithSsd(video);
        } else {
          found = await faceApiModule
            .detectAllFaces(
              video,
              new faceApiModule.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 }),
            )
            .withFaceLandmarks();
        }
        if (!withDescriptors && found.length === 0) {
          emptyFrames += 1;
          if (emptyFrames >= 3 && (emptyFrames - 3) % 8 === 0) {
            onDetection([], video);
            await loadSsdFaceModel();
            found = await faceApiModule
              .detectAllFaces(
                video,
                new faceApiModule.SsdMobilenetv1Options({ minConfidence: 0.65 }),
              )
              .withFaceLandmarks();
            if (found.length > 0) emptyFrames = 0;
          }
        } else emptyFrames = 0;
        if (!alive) return;
        const canvas = overlayRef.current;
        if (canvas) {
          const width = video.clientWidth;
          const height = video.clientHeight;
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
          const context = canvas.getContext("2d");
          const first = found[0];
          if (context) {
            context.clearRect(0, 0, width, height);
            if (first) {
              const box = first.detection.box;
              context.strokeStyle = found.length === 1 ? "#3fb89c" : "#dc6670";
              context.lineWidth = 3;
              context.strokeRect(
                (box.x / video.videoWidth) * width,
                (box.y / video.videoHeight) * height,
                (box.width / video.videoWidth) * width,
                (box.height / video.videoHeight) * height,
              );
            }
          }
        }
        onDetection(found, video);
      } catch (error) {
        setCameraError(`Face detection could not finish: ${errorText(error)}`);
      } finally {
        busy = false;
      }
    };
    frame = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, [active, faceApiModule, onDetection, withDescriptors]);
  return (
    <div className="space-y-3">
      <div className="relative mx-auto aspect-[4/3] w-full max-w-xl overflow-hidden rounded-md border border-border bg-slate-950">
        <video
          ref={videoRef}
          data-face-camera="true"
          muted
          playsInline
          className="absolute inset-0 size-full -scale-x-100 object-cover"
        />
        <canvas
          ref={overlayRef}
          className="pointer-events-none absolute inset-0 size-full -scale-x-100"
        />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[65%] w-[52%] -translate-x-1/2 -translate-y-1/2 rounded-[48%] border-2 border-white/70" />
        <span className="absolute left-3 top-3 rounded-sm bg-black/55 px-2 py-1 text-[10px] font-bold tracking-wider text-white">
          LIVE CAMERA
        </span>
        {active && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Stop camera"
            className="absolute right-3 top-3 rounded-sm bg-black/55 p-2 text-white"
          >
            <X className="size-4" />
          </button>
        )}
        {!active && (
          <div className="absolute inset-0 grid place-items-center bg-muted/60 text-sm text-muted-foreground">
            Camera is off
          </div>
        )}
      </div>
      {modelState && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" />
          {modelState}
        </p>
      )}
      {cameraError && (
        <p role="alert" className="text-sm text-meridian-red">
          {cameraError}
        </p>
      )}
    </div>
  );
}

export function FaceRecognition({ user }: { user: ApiUser }) {
  const manager = user.role === "admin" || user.role === "hr";
  const [tab, setTab] = useState<"attendance" | "enrollment" | "attempts">("attendance");
  const [active, setActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [message, setMessage] = useState("Camera is off until you start a face check.");
  const [error, setError] = useState("");
  const [consent, setConsent] = useState(false);
  const [samples, setSamples] = useState<number[][]>([]);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [enrolled, setEnrolled] = useState<boolean | null>(null);
  const [enrolledAt, setEnrolledAt] = useState<string | null>(null);
  const [employees, setEmployees] = useState<BackendEmployee[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState("");
  const [attempts, setAttempts] = useState<FaceAttempt[]>([]);
  const [challenge, setChallenge] = useState<Awaited<ReturnType<typeof faceApi.challenge>> | null>(
    null,
  );
  const [descriptor, setDescriptor] = useState<number[] | null>(null);
  const [livenessPassed, setLivenessPassed] = useState(false);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [result, setResult] = useState<FaceAttendanceResult | null>(null);
  const blinkClosed = useRef(false);
  const verificationLock = useRef(false);
  const activeRef = useRef(false);
  const tabRef = useRef(tab);
  const challengeRequesting = useRef(false);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);
  useEffect(() => {
    let alive = true;
    loadFaceModels()
      .then(() => {
        if (alive) setModelsReady(true);
      })
      .catch((cause: unknown) => {
        if (alive) setError(`Face models could not load: ${errorText(cause)}`);
      });
    return () => {
      alive = false;
    };
  }, []);
  const loadEnrollment = useCallback(() => {
    if (manager && selectedEmployee) {
      faceApi
        .statusList()
        .then((response) => {
          const record = response.items.find((item) => item.employeeId === selectedEmployee);
          setEnrolled(record?.enrolled ?? false);
          setEnrolledAt(record?.enrolledAt ?? null);
        })
        .catch((cause) => setError(errorText(cause)));
    } else
      faceApi
        .statusMe()
        .then((status) => {
          setEnrolled(status.enrolled);
          setEnrolledAt(status.enrolledAt);
        })
        .catch((cause) => setError(errorText(cause)));
  }, [manager, selectedEmployee]);
  useEffect(() => {
    loadEnrollment();
  }, [loadEnrollment]);
  useEffect(() => {
    if (!manager) return;
    employeeApi
      .list({ limit: 100 })
      .then(({ items }) =>
        setEmployees(items.filter((item) => item.isActive && item.role === "employee")),
      )
      .catch((cause) => setError(errorText(cause)));
  }, [manager]);
  useEffect(() => {
    if (manager && !selectedEmployee && employees[0]?.employeeId)
      setSelectedEmployee(employees[0].employeeId);
  }, [employees, manager, selectedEmployee]);
  useEffect(() => {
    if (tab !== "attempts" || !manager) return;
    faceApi
      .attempts()
      .then(({ items }) => setAttempts(items))
      .catch((cause) => setError(errorText(cause)));
  }, [manager, tab]);
  const onDetection = useCallback(
    (
      found: Parameters<React.ComponentProps<typeof CameraPanel>["onDetection"]>[0],
      video: HTMLVideoElement,
    ) => {
      if (found.length === 0) {
        setMessage("No face detected. Center your face in the guide.");
        setDescriptor(null);
        return;
      }
      if (found.length > 1) {
        setMessage("More than one face detected. Make sure you are alone in frame.");
        setDescriptor(null);
        return;
      }
      const face = found[0];
      if (!face) {
        setDescriptor(null);
        return;
      }
      if (face.detection.score < 0.5 || face.detection.box.width < video.videoWidth * 0.16) {
        setMessage("Move closer, face the camera, and hold still.");
        setDescriptor(null);
        return;
      }
      if ("descriptor" in face) setDescriptor(descriptorToNumberArray(face.descriptor));
      if (challenge && !livenessPassed) {
        const points = face.landmarks.positions;
        if (challenge.type === "blink") {
          const ratio =
            (eyeAspectRatio(points.slice(36, 42)) + eyeAspectRatio(points.slice(42, 48))) / 2;
          if (ratio < 0.19) blinkClosed.current = true;
          if (blinkClosed.current && ratio > 0.23) setLivenessPassed(true);
        } else {
          const turn = (points[30]!.x - points[0]!.x) / (points[16]!.x - points[0]!.x);
          if (
            (challenge.type === "turn_left" && turn < 0.39) ||
            (challenge.type === "turn_right" && turn > 0.61)
          )
            setLivenessPassed(true);
        }
        setMessage(
          livenessPassed ? "Liveness confirmed. Ready to verify." : faceNames[challenge.type],
        );
      } else if (challenge && livenessPassed) {
        setMessage(
          "descriptor" in face
            ? "Liveness passed. The face sample is ready; verify attendance."
            : "Liveness passed. Hold still while your face is matched.",
        );
      } else setMessage("One face detected. You are in the guide.");
    },
    [challenge, livenessPassed],
  );
  const onEnrollmentDetection = useCallback(
    (found: Parameters<React.ComponentProps<typeof CameraPanel>["onDetection"]>[0]) => {
      if (!active) return;
      const next =
        found.length === 0
          ? "No face detected. Center your face in the guide and improve lighting if needed."
          : found.length > 1
            ? "More than one face detected. Make sure you are alone in frame."
            : "One face detected. Follow the pose prompt and capture when ready.";
      setMessage((current) => (current === next ? current : next));
    },
    [active],
  );
  const onAttendanceCameraReady = useCallback((ready: boolean) => {
    setCameraReady(ready);
    if (
      !ready ||
      !activeRef.current ||
      tabRef.current !== "attendance" ||
      challengeRequesting.current
    )
      return;
    challengeRequesting.current = true;
    setMessage("Camera ready. Requesting liveness challenge…");
    void faceApi
      .challenge()
      .then((next) => {
        if (!activeRef.current || tabRef.current !== "attendance") return;
        setChallenge(next);
        setMessage(faceNames[next.type]);
      })
      .catch((cause: unknown) => {
        if (!activeRef.current) return;
        setError(errorText(cause));
        activeRef.current = false;
        setActive(false);
      })
      .finally(() => {
        challengeRequesting.current = false;
      });
  }, []);
  async function beginCheck() {
    setError("");
    setResult(null);
    setDescriptor(null);
    setChallenge(null);
    setLivenessPassed(false);
    blinkClosed.current = false;
    activeRef.current = true;
    setMessage("Starting camera…");
    setActive(true);
  }
  async function verify() {
    if (!descriptor || !challenge || !livenessPassed) return;
    await runOnce(verificationLock, async () => {
      setVerificationBusy(true);
      try {
        const response = await faceApi.verifyAttendance(descriptor, challenge.challengeId);
        setResult(response);
        setMessage(`Attendance ${response.action} recorded.`);
        activeRef.current = false;
        setActive(false);
      } catch (cause) {
        setError(errorText(cause));
        activeRef.current = false;
        setActive(false);
        setChallenge(null);
      } finally {
        setVerificationBusy(false);
      }
    });
  }
  async function capture() {
    if (!modelsReady || sampleBusy || samples.length >= 5) return;
    setSampleBusy(true);
    setError("");
    try {
      const video = document.querySelector<HTMLVideoElement>("video[data-face-camera='true']");
      if (!video) throw new Error("Camera preview is unavailable. Close the camera and reopen it.");
      if (video.readyState < 2 || !video.videoWidth) {
        await Promise.race([
          new Promise<void>((resolve) =>
            video.addEventListener("loadeddata", () => resolve(), { once: true }),
          ),
          new Promise<void>((_, reject) =>
            window.setTimeout(
              () =>
                reject(
                  new Error(
                    "Camera is taking too long to start. Check browser permissions and try again.",
                  ),
                ),
              10000,
            ),
          ),
        ]);
      }
      await loadFaceModels();
      await loadSsdFaceModel();
      const found = await detectFaceDescriptorWithSsd(video);
      const quality = sampleQuality(found, video);
      if (quality) throw new Error(quality);
      const first = found[0];
      if (!first) throw new Error("No face detected. Center your face in the guide.");
      setSamples((current) => [...current, descriptorToNumberArray(first.descriptor)]);
      setMessage(
        samples.length < 4
          ? (views[samples.length + 1] ?? "Five samples ready. Save your enrollment.")
          : "Five samples ready. Save your enrollment.",
      );
    } catch (cause) {
      setError(errorText(cause));
      setMessage(errorText(cause));
    } finally {
      setSampleBusy(false);
    }
  }
  async function saveEnrollment() {
    if (!consent || samples.length !== 5 || saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await faceApi.enroll(
        samples,
        true,
        manager && selectedEmployee ? selectedEmployee : undefined,
      );
      setMessage(response.message);
      setActive(false);
      setSamples([]);
      setConsent(false);
      loadEnrollment();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSaving(false);
    }
  }
  async function removeEnrollment() {
    try {
      await faceApi.remove(manager && selectedEmployee ? selectedEmployee : undefined);
      setEnrolled(false);
      setEnrolledAt(null);
      setMessage("Face enrollment reset.");
    } catch (cause) {
      setError(errorText(cause));
    }
  }
  const statusLabel = useMemo(
    () =>
      enrolled === null ? "Checking enrollment…" : enrolled ? "Face enrolled" : "Not enrolled",
    [enrolled],
  );
  const employeesForSelect = employees.filter((item) => item.employeeId);
  const selectedName = employeesForSelect.find(
    (employee) => employee.employeeId === selectedEmployee,
  )?.name;
  return (
    <div className="space-y-5">
      <section className="rounded-md border border-meridian-blue/20 bg-meridian-blue-soft/50 p-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-meridian-blue" />
          <div>
            <p className="font-bold">Your camera stays on this device</p>
            <p className="mt-1 text-sm text-muted-foreground">
              The browser sends face descriptors for verification; camera frames are not uploaded.
              Enrollment asks for your consent before saving descriptors.
            </p>
          </div>
        </div>
      </section>
      <div
        role="tablist"
        aria-label="Face recognition"
        className="flex flex-wrap gap-2 rounded-md border border-border bg-card p-2"
      >
        {(
          [
            ["attendance", "Mark attendance"],
            ["enrollment", "Face enrollment"],
            ...(manager ? [["attempts", "Verification attempts"]] : []),
          ] as Array<[typeof tab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`min-h-10 rounded-sm px-3 text-sm font-bold ${tab === id ? "bg-meridian-blue text-white" : "text-muted-foreground hover:bg-muted"}`}
            onClick={() => {
              setTab(id);
              activeRef.current = false;
              setActive(false);
              setChallenge(null);
              setError("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-meridian-red/30 bg-meridian-red/5 p-4 text-sm text-meridian-red"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {error}
        </div>
      )}
      {tab === "attendance" && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
          <section className="rounded-md border border-border bg-card p-5">
            <div className="mb-4 flex items-center gap-3">
              <ScanFace className="size-5 text-meridian-blue" />
              <div>
                <h2 className="font-bold">Face verification</h2>
                <p className="text-sm text-muted-foreground">
                  Liveness check before recording a real attendance action.
                </p>
              </div>
            </div>
            <CameraPanel
              active={active}
              onDetection={onDetection}
              onClose={() => {
                activeRef.current = false;
                setActive(false);
                setChallenge(null);
              }}
              withDescriptors={livenessPassed && !descriptor}
              onCameraReady={onAttendanceCameraReady}
            />
            <p role="status" className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
              <span
                className={`size-2 rounded-full ${livenessPassed ? "bg-meridian-green" : active ? "animate-pulse bg-meridian-teal" : "bg-muted-foreground/50"}`}
              />
              {message}
            </p>
            {active ? (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  disabled={!livenessPassed || !descriptor || verificationBusy}
                  onClick={() => void verify()}
                >
                  {verificationBusy
                    ? "Recording attendance…"
                    : livenessPassed && !descriptor
                      ? "Preparing face match…"
                      : livenessPassed
                        ? "Verify attendance"
                        : "Complete liveness step"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    activeRef.current = false;
                    setActive(false);
                    setChallenge(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button className="mt-4" disabled={!modelsReady} onClick={() => void beginCheck()}>
                {modelsReady ? (
                  <>
                    <ScanFace className="size-4" />
                    {error ? "Try face check again" : "Start face check"}
                  </>
                ) : (
                  <>
                    <LoaderCircle className="size-4 animate-spin" />
                    Loading face models…
                  </>
                )}
              </Button>
            )}
          </section>
          <section className="rounded-md border border-border bg-card p-5">
            <h2 className="font-bold">Enrollment status</h2>
            <p className="mt-1 text-sm text-muted-foreground">{statusLabel}</p>
            {enrolledAt && (
              <p className="mt-3 text-xs text-muted-foreground">
                Enrolled {new Date(enrolledAt).toLocaleString()}
              </p>
            )}
            {result && (
              <div
                role="status"
                className="mt-5 rounded-sm border border-meridian-green/30 bg-meridian-green/5 p-4"
              >
                <p className="flex items-center gap-2 font-bold text-meridian-green">
                  <Check className="size-4" />
                  {result.action === "check-in" ? "You’re checked in" : "You’re checked out"}
                </p>
                <p className="mt-2 text-sm">Attendance {result.action} recorded.</p>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Date</dt>
                    <dd className="mt-1 font-semibold">{result.attendance.date}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Status</dt>
                    <dd className="mt-1 font-semibold capitalize">{result.attendance.status}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Check-in</dt>
                    <dd className="mt-1 font-semibold">
                      {result.attendance.checkIn
                        ? new Date(result.attendance.checkIn).toLocaleTimeString()
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Check-out</dt>
                    <dd className="mt-1 font-semibold">
                      {result.attendance.checkOut
                        ? new Date(result.attendance.checkOut).toLocaleTimeString()
                        : "In progress"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Working hours</dt>
                    <dd className="mt-1 font-semibold">
                      {result.attendance.workingHours.toFixed(2)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Match distance</dt>
                    <dd className="mt-1 font-semibold">{result.distance.toFixed(3)}</dd>
                  </div>
                </dl>
              </div>
            )}
            {enrolled === false && (
              <Button variant="outline" className="mt-4" onClick={() => setTab("enrollment")}>
                Set up face enrollment
              </Button>
            )}
          </section>
        </div>
      )}
      {tab === "enrollment" && (
        <section className="rounded-md border border-border bg-card p-5">
          <div className="mb-5">
            <h2 className="font-bold">Register your face</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Five views improve matching across ordinary changes in angle and lighting.
            </p>
          </div>
          {manager && (
            <label className="mb-4 grid max-w-md gap-2 text-sm font-bold">
              Employee
              <select
                className="meridian-input"
                value={selectedEmployee}
                onChange={(event) => setSelectedEmployee(event.target.value)}
              >
                <option value="">Select an employee</option>
                {employeesForSelect.map((employee) => (
                  <option key={employee._id} value={employee.employeeId}>
                    {employee.name} · {employee.employeeId}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
            <div>
              <CameraPanel
                active={active && tab === "enrollment"}
                onDetection={onEnrollmentDetection}
                onClose={() => {
                  activeRef.current = false;
                  setActive(false);
                }}
                onCameraReady={setCameraReady}
              />
              <p role="status" className="mt-3 text-sm text-muted-foreground">
                {message}
              </p>
            </div>
            <div className="space-y-4">
              <div className="rounded-sm border border-border bg-muted/40 p-4">
                <p className="font-bold">
                  {active
                    ? (views[samples.length] ?? "All five views captured")
                    : "Your face descriptor"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Consent is required. Only numeric descriptors are sent to Meridian; camera images
                  stay in the browser.
                </p>
              </div>
              {!consent && (
                <label className="flex items-start gap-3 rounded-sm border border-border p-4 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1 accent-[var(--meridian-blue)]"
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                  />
                  <span>
                    {manager
                      ? `The selected employee${selectedName ? `, ${selectedName},` : ""} has read this and explicitly consents to use their face descriptor for attendance verification.`
                      : "I explicitly consent to use my face descriptor for attendance verification."}
                  </span>
                </label>
              )}
              {!active && consent && samples.length < 5 && (
                <Button
                  disabled={!modelsReady || (manager && !selectedEmployee)}
                  onClick={() => {
                    setError("");
                    setActive(true);
                    setMessage(views[samples.length] ?? views[0] ?? "Look at the camera");
                  }}
                >
                  {modelsReady ? (
                    <>
                      <Camera className="size-4" />
                      Start camera
                    </>
                  ) : (
                    <>
                      <LoaderCircle className="size-4 animate-spin" />
                      Loading models…
                    </>
                  )}
                </Button>
              )}
              {active && samples.length < 5 && (
                <Button disabled={sampleBusy || !cameraReady} onClick={() => void capture()}>
                  {sampleBusy || !cameraReady ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <Camera className="size-4" />
                  )}
                  {sampleBusy
                    ? "Checking sample…"
                    : !cameraReady
                      ? "Starting camera…"
                      : `Capture sample ${samples.length + 1} of 5`}
                </Button>
              )}
              <div className="space-y-2">
                {views.map((view, index) => (
                  <div key={view} className="flex items-center gap-2 text-sm">
                    <span
                      className={`grid size-6 place-items-center rounded-full ${index < samples.length ? "bg-meridian-green/10 text-meridian-green" : "bg-muted text-muted-foreground"}`}
                    >
                      {index < samples.length ? <Check className="size-3.5" /> : index + 1}
                    </span>
                    {view}
                  </div>
                ))}
              </div>
              {samples.length === 5 && (
                <div className="flex flex-wrap gap-2">
                  <Button disabled={saving || !consent} onClick={() => void saveEnrollment()}>
                    {saving ? "Saving…" : "Save enrollment"}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSamples([]);
                      setMessage(views[0] ?? "Look straight ahead");
                    }}
                  >
                    Retake samples
                  </Button>
                </div>
              )}
              {enrolled && (
                <Button variant="outline" onClick={() => void removeEnrollment()}>
                  <RefreshCw className="size-4" />
                  Reset face enrollment
                </Button>
              )}
            </div>
          </div>
        </section>
      )}
      {tab === "attempts" && manager && (
        <section className="overflow-hidden rounded-md border border-border bg-card">
          <div className="border-b border-border px-5 py-4">
            <h2 className="font-bold">Face verification attempts</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Audit records from the backend, including failed attempts.
            </p>
          </div>
          {attempts.length ? (
            <div className="overflow-x-auto">
              <table className="meridian-table min-w-[700px]">
                <thead>
                  <tr>
                    <th>EMPLOYEE</th>
                    <th>TIME</th>
                    <th>RESULT</th>
                    <th>DISTANCE</th>
                    <th>REASON</th>
                    <th>IP</th>
                  </tr>
                </thead>
                <tbody>
                  {attempts.map((attempt) => (
                    <tr key={attempt._id}>
                      <td className="font-bold">{attempt.employee?.name ?? "Unknown"}</td>
                      <td>{new Date(attempt.createdAt).toLocaleString()}</td>
                      <td>{attempt.success ? "Passed" : "Failed"}</td>
                      <td>{attempt.distance?.toFixed(3) ?? "—"}</td>
                      <td>{attempt.reason ?? "—"}</td>
                      <td>{attempt.ip ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No face verification attempts found.
            </div>
          )}
        </section>
      )}
      <p className="text-center text-xs text-muted-foreground">
        Camera tracks stop when you close the camera or leave this page. Verification identity is
        taken from your signed-in account.
      </p>
    </div>
  );
}
