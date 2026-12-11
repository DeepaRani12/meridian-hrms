import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, Check, LoaderCircle, RefreshCw, ScanFace, ShieldAlert, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { faceApi, type ApiUser, type FaceAction, type FaceAttempt, type FaceChallenge, type FaceStatus, type FaceSummaryResponse } from '@/lib/api';
import { captureFaceDescriptor, detectFace, eyeAspectRatio, loadFaceModels, sampleQuality } from '@/lib/face-recognition';
import type { WithFaceDetection, WithFaceLandmarks } from '@vladmandic/face-api';

type DetectedFace = WithFaceLandmarks<WithFaceDetection<object>>;
type FaceTab = 'attendance' | 'enrollment' | 'directory' | 'attempts';
const FACE_VIEWS = ['Look straight ahead', 'Turn slightly left', 'Turn slightly right', 'Tilt your chin up slightly', 'Tilt your chin down slightly'];
const ACTION_LABEL: Record<FaceAction, string> = { 'check-in': 'Punch In', 'check-out': 'Punch Out' };
const CHALLENGE_LABEL: Record<FaceChallenge['type'], string> = {
  blink: 'Blink once, then look straight ahead',
  turn_left: 'Turn your head slightly left',
  turn_right: 'Turn your head slightly right',
};
const explain = (error: unknown) => {
  const message = error instanceof Error ? error.message : 'The face request failed. Try again.';
  if (/attendance policy|timezone|time zone|office location|geofence|location policy|policy is not configured/i.test(message)) return 'Attendance is not ready. Ask an Admin to save the company attendance policy and confirm an active office location with valid coordinates.';
  return message;
};

function CameraPanel({ active, videoRef, onFrame, onError, onReady, onClose }: {
  active: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onFrame: (faces: DetectedFace[], video: HTMLVideoElement) => void;
  onError: (message: string) => void;
  onReady: (ready: boolean) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!active) { onReady(false); return; }
    let disposed = false;
    let stream: MediaStream | undefined;
    let frame = 0;
    let lastDetection = 0;
    let detecting = false;
    const start = async () => {
      try {
        if (!window.isSecureContext) throw new Error('Camera access requires HTTPS or localhost.');
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser does not support camera access.');
        await loadFaceModels();
        if (disposed) return;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'user' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const video = videoRef.current;
        if (!video) throw new Error('Camera preview could not be opened.');
        video.srcObject = stream;
        await video.play();
        if (disposed) return;
        onReady(true);
        const detectLoop = async (now: number) => {
          frame = requestAnimationFrame(detectLoop);
          const currentVideo = videoRef.current;
          if (!currentVideo || currentVideo.readyState < 2 || now - lastDetection < 220 || detecting) return;
          lastDetection = now;
          detecting = true;
          try {
            const found = await detectFace(currentVideo);
            if (!disposed) onFrame(found, currentVideo);
          } catch (cause) {
            if (!disposed) onError(`Face models could not process the camera: ${explain(cause)}`);
          } finally { detecting = false; }
        };
        frame = requestAnimationFrame(detectLoop);
      } catch (cause) {
        if (!disposed) {
          const name = cause instanceof DOMException ? cause.name : '';
          onError(name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access in browser settings and retry.'
            : name === 'NotFoundError'
              ? 'No camera was found on this device.'
              : explain(cause));
          onReady(false);
        }
      }
    };
    void start();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      const video = videoRef.current;
      if (video) video.srcObject = null;
      onReady(false);
    };
  }, [active, onError, onFrame, onReady, videoRef]);

  return <div className="relative mx-auto aspect-[4/3] w-full max-w-xl overflow-hidden rounded-md border border-border bg-slate-950">
    <video ref={videoRef} muted playsInline data-face-camera="true" className={`absolute inset-0 size-full object-cover ${active ? '-scale-x-100' : ''}`} />
    <div className="pointer-events-none absolute left-1/2 top-1/2 h-[65%] w-[52%] -translate-x-1/2 -translate-y-1/2 rounded-[48%] border-2 border-white/70" />
    {active ? <><span className="absolute left-3 top-3 rounded-sm bg-black/55 px-2 py-1 text-[10px] font-bold tracking-wider text-white">LIVE CAMERA · PROCESSED ON THIS DEVICE</span><Button type="button" variant="outline" size="icon" aria-label="Stop camera" className="absolute right-3 top-3" onClick={onClose}><X className="size-4" /></Button></> : <div className="absolute inset-0 grid place-items-center bg-black/55 text-sm text-white">Camera is off</div>}
  </div>;
}

export function FaceAttendanceSummary() {
  const [status, setStatus] = useState<FaceStatus | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setError('');
    faceApi.statusMe().then((value) => { if (current) setStatus(value); })
      .catch((cause: unknown) => { if (current) setError(explain(cause)); });
    return () => { current = false; };
  }, [retry]);
  return <section className="rounded-md border border-border bg-card p-5">
    <h2 className="font-bold">Face attendance</h2>
    {error ? <div role="alert" className="mt-2 text-sm text-meridian-red">{error}<Button className="ml-2" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>
      : status?.available === false ? <p className="mt-2 text-sm text-muted-foreground">Basic face matching is disabled by company configuration.</p>
        : <p className="mt-2 text-sm text-muted-foreground">{status?.enrolled ? 'Your face profile is active for basic 1:1 matching.' : 'Face enrollment is available from Face attendance.'} Browser gesture prompts do not provide server-verified anti-spoofing.</p>}
  </section>;
}

function FaceSummaryPanel({ summary, filters, setFilters, appliedFilters, applyFilters, setPage, loading, onRefresh, canDelete, onDelete }: {
  summary: FaceSummaryResponse | null;
  filters: { from: string; to: string; employee: string };
  setFilters: (filters: { from: string; to: string; employee: string }) => void;
  appliedFilters: { page: number };
  applyFilters: () => void;
  setPage: (page: number) => void;
  loading: boolean;
  onRefresh: () => void;
  canDelete?: boolean;
  onDelete?: (employeeId: string, name: string) => void;
}) {
  return <section className="rounded-md border border-border bg-card p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-bold">Employee face enrollment and attendance</h2><p className="mt-1 text-sm text-muted-foreground">Enrollment status and face punch times only. Face representations are never returned.</p></div><Button size="sm" variant="outline" disabled={loading} onClick={onRefresh}><RefreshCw className="size-4" />Refresh</Button></div>
    <form className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={(event) => { event.preventDefault(); applyFilters(); }}>
      <label className="grid gap-1 text-xs font-bold">From<input type="date" className="meridian-input" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></label>
      <label className="grid gap-1 text-xs font-bold">To<input type="date" className="meridian-input" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></label>
      <label className="grid gap-1 text-xs font-bold">Employee ID or account ID<input className="meridian-input" value={filters.employee} onChange={(event) => setFilters({ ...filters, employee: event.target.value })} /></label>
      <div className="flex items-end"><Button type="submit" disabled={loading}>Apply filters</Button></div>
    </form>
    {loading ? <p role="status" className="mt-5 text-sm text-muted-foreground">Loading face summary…</p> : !summary?.items.length ? <p className="mt-5 text-sm text-muted-foreground">No employee accounts match these filters.</p> : <ul className="mt-4 divide-y divide-border">{summary.items.map((item) => <li key={item.user.id} className="py-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{item.user.name} · {item.user.employeeId || 'Employee ID unavailable'}{item.user.department ? ` · ${item.user.department}` : ''}</p><p className="text-xs text-muted-foreground">Face enrollment: {item.enrolled ? 'Yes' : 'No'}{item.enrolledAt ? ` · Enrolled ${new Date(item.enrolledAt).toLocaleString()}` : ''}</p></div><div className="flex items-center gap-3"><span className="text-xs text-muted-foreground">{item.attendance.length} face attendance record(s)</span>{canDelete && item.enrolled && item.user.employeeId && <Button size="sm" variant="outline" onClick={() => onDelete?.(item.user.employeeId!, item.user.name)}><Trash2 className="size-4" />Delete profile</Button>}</div></div>
      {item.attendance.length > 0 && <div className="mt-3 overflow-x-auto"><table className="meridian-table min-w-[560px]"><thead><tr><th>DATE</th><th>IN TIME</th><th>IN METHOD</th><th>OUT TIME</th><th>OUT METHOD</th></tr></thead><tbody>{item.attendance.map((record, index) => <tr key={`${record.date}-${index}`}><td>{record.date}</td><td>{record.checkIn ? new Date(record.checkIn).toLocaleTimeString() : '—'}</td><td>{record.checkInMethod || (record.method === 'face' ? 'face' : '—')}</td><td>{record.checkOut ? new Date(record.checkOut).toLocaleTimeString() : '—'}</td><td>{record.checkOutMethod || (record.method === 'face' ? 'face' : '—')}</td></tr>)}</tbody></table></div>}
    </li>)}</ul>}
    <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-sm"><span className="text-muted-foreground">{summary ? `${summary.total} account(s) · Page ${summary.page} of ${Math.max(1, summary.pages)}` : 'No results loaded'}</span><div className="flex gap-2"><Button size="sm" variant="outline" disabled={loading || !summary || appliedFilters.page <= 1} onClick={() => setPage(appliedFilters.page - 1)}>Previous</Button><Button size="sm" variant="outline" disabled={loading || !summary || appliedFilters.page >= summary.pages} onClick={() => setPage(appliedFilters.page + 1)}>Next</Button></div></div>
  </section>;
}

export function FaceRecognition({ user }: { user: ApiUser }) {
  const admin = user.role === 'admin';
  const hr = user.role === 'hr';
  const [tab, setTab] = useState<FaceTab>(admin ? 'directory' : 'attendance');
  const [status, setStatus] = useState<FaceStatus | null>(null);
  const [summary, setSummary] = useState<FaceSummaryResponse | null>(null);
  const [managerAvailable, setManagerAvailable] = useState<boolean | null>(null);
  const [attempts, setAttempts] = useState<FaceAttempt[]>([]);
  const [summaryFilters, setSummaryFilters] = useState({ from: '', to: '', employee: '' });
  const [appliedSummaryFilters, setAppliedSummaryFilters] = useState<{ from?: string; to?: string; employee?: string; page: number }>({ page: 1 });
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [consent, setConsent] = useState(false);
  const [samples, setSamples] = useState<number[][]>([]);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [challenge, setChallenge] = useState<FaceChallenge | null>(null);
  const [action, setAction] = useState<FaceAction | null>(null);
  const [gestureComplete, setGestureComplete] = useState(false);
  const [gestureMessage, setGestureMessage] = useState('Choose Punch In or Punch Out to request a short-lived challenge.');
  const [attendanceResult, setAttendanceResult] = useState<{ action: FaceAction; serverTimestamp: string; date: string; checkIn?: string; checkOut?: string; workingHours: number } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const blinkClosed = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (admin) {
        const [profiles, activity] = await Promise.all([faceApi.summary({ ...appliedSummaryFilters, limit: 20 }), faceApi.attempts(1, 20)]);
        setSummary(profiles);
        setManagerAvailable(profiles.available);
        setAttempts(activity.items);
      } else if (hr) {
        const [ownStatus, profiles] = await Promise.all([faceApi.statusMe(), faceApi.summary({ ...appliedSummaryFilters, limit: 20 })]);
        setStatus(ownStatus);
        setSummary(profiles);
      } else setStatus(await faceApi.statusMe());
    } catch (cause) { setError(explain(cause)); }
    finally { setLoading(false); }
  }, [admin, appliedSummaryFilters, hr]);
  useEffect(() => { void load(); }, [load, retry]);

  const stopCamera = useCallback(() => {
    setCameraActive(false);
    setCameraReady(false);
  }, []);
  const onCameraReady = useCallback((ready: boolean) => setCameraReady(ready), []);
  const onCameraError = useCallback((message: string) => { setError(message); setCameraReady(false); }, []);
  const onFrame = useCallback((found: DetectedFace[], video: HTMLVideoElement) => {
    if (found.length === 0) { setGestureMessage('No face detected. Center your face in the guide.'); return; }
    if (found.length !== 1) { setGestureMessage('More than one face detected. Make sure you are alone in frame.'); return; }
    const quality = sampleQuality(found, video);
    if (quality) { setGestureMessage(quality); return; }
    if (!challenge || gestureComplete) {
      setGestureMessage(challenge ? 'Gesture prompt completed. Capture one face sample to continue.' : 'One face detected.');
      return;
    }
    const face = found[0]!;
    let complete = false;
    if (challenge.type === 'blink') {
      const positions = face.landmarks.positions;
      const ratio = (eyeAspectRatio(positions.slice(36, 42)) + eyeAspectRatio(positions.slice(42, 48))) / 2;
      if (ratio < 0.19) blinkClosed.current = true;
      complete = blinkClosed.current && ratio > 0.23;
    } else {
      const positions = face.landmarks.positions;
      const left = positions[0]; const nose = positions[30]; const right = positions[16];
      if (left && nose && right && right.x !== left.x) {
        const ratio = (nose.x - left.x) / (right.x - left.x);
        // The preview is mirrored for the employee; these thresholds follow the camera-space landmarks.
        complete = challenge.type === 'turn_left' ? ratio < 0.39 : ratio > 0.61;
      }
    }
    if (complete) {
      setGestureComplete(true);
      setGestureMessage('Gesture prompt completed. Capture one face sample to continue. This is not server-verified liveness.');
    } else setGestureMessage(CHALLENGE_LABEL[challenge.type]);
  }, [challenge, gestureComplete]);

  const onEnrollmentFrame = useCallback((found: DetectedFace[], video: HTMLVideoElement) => {
    if (!found.length) setGestureMessage('No face detected. Center your face in the guide.');
    else setGestureMessage(sampleQuality(found, video) || 'One face detected. Capture when ready.');
  }, []);

  function changeTab(next: FaceTab) {
    stopCamera(); setChallenge(null); setAction(null); setGestureComplete(false); setSamples([]); setConsent(false); setError(''); setNotice(''); setTab(next);
  }
  async function beginAttendance(nextAction: FaceAction) {
    if (!status?.available || !status.enrolled || busy) return;
    setBusy(true); setError(''); setNotice(''); setAttendanceResult(null); setGestureComplete(false); setChallenge(null); setAction(null); blinkClosed.current = false;
    try {
      const next = await faceApi.challenge(nextAction);
      setChallenge(next); setAction(nextAction); setGestureMessage(CHALLENGE_LABEL[next.type]); setCameraActive(true);
    } catch (cause) { setError(explain(cause)); }
    finally { setBusy(false); }
  }
  function cancelAttendance() {
    stopCamera(); setChallenge(null); setAction(null); setGestureComplete(false); setGestureMessage('Challenge cancelled. Request a new one to continue.');
  }
  async function verifyAttendance() {
    if (!gestureComplete || !challenge || !action || !videoRef.current || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const captured = await captureFaceDescriptor(videoRef.current);
      if (!captured.descriptor) throw new Error(captured.error || 'Could not capture a face sample. Try again.');
      const location = await new Promise<{ latitude: number; longitude: number; accuracy: number }>((resolve, reject) => {
        if (!navigator.geolocation) { reject(new Error('This device cannot provide location for attendance.')); return; }
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
          (cause) => reject(new Error(cause.code === cause.PERMISSION_DENIED ? 'Location permission was denied. Allow location access and retry.' : 'Could not determine your current location. Retry the attendance action.')),
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
        );
      });
      const response = await faceApi.verifyAttendance({ descriptor: captured.descriptor, challengeId: challenge.challengeId, action, location });
      setAttendanceResult({ action: response.action, serverTimestamp: response.serverTimestamp, date: response.attendance.date, ...(response.attendance.checkIn ? { checkIn: response.attendance.checkIn } : {}), ...(response.attendance.checkOut ? { checkOut: response.attendance.checkOut } : {}), workingHours: response.attendance.workingHours });
      setNotice(`${ACTION_LABEL[response.action]} was recorded by the attendance service.`);
      setGestureMessage('Attendance was confirmed by the backend.');
      stopCamera(); setChallenge(null); setAction(null); setGestureComplete(false);
      if (!admin) setStatus(await faceApi.statusMe());
    } catch (cause) { setError(explain(cause)); stopCamera(); setChallenge(null); setAction(null); setGestureComplete(false); }
    finally { setBusy(false); }
  }
  async function captureSample() {
    if (!cameraReady || !videoRef.current || sampleBusy || samples.length >= 5) return;
    setSampleBusy(true); setError('');
    try {
      const result = await captureFaceDescriptor(videoRef.current);
      if (!result.descriptor) throw new Error(result.error || 'Could not capture a face sample. Try again.');
      setSamples((current) => [...current, result.descriptor!]);
      setNotice(`Quality-checked sample ${samples.length + 1} of 5 captured in memory.`);
      setGestureMessage(samples.length < 4 ? FACE_VIEWS[samples.length + 1]! : 'Five samples are ready to submit.');
      if (samples.length === 4) stopCamera();
    } catch (cause) { setError(explain(cause)); }
    finally { setSampleBusy(false); }
  }
  async function saveEnrollment() {
    if (!consent || samples.length !== 5 || busy || !status?.available) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await faceApi.enroll({ descriptors: samples, consent: true, consentVersion: status.currentConsentVersion, modelVersion: status.modelVersion });
      setSamples([]); setConsent(false); stopCamera();
      setNotice(`Enrollment was confirmed by the backend at ${new Date(response.enrolledAt).toLocaleString()}.`);
      setStatus(await faceApi.statusMe());
      setTab('attendance');
    } catch (cause) { setError(explain(cause)); }
    finally { setBusy(false); }
  }
  async function deleteProfile(employeeId?: string, name?: string) {
    if (!window.confirm(`Permanently delete ${name ? `${name}'s` : 'your'} encrypted face profile? This does not delete attendance history.`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await faceApi.remove(employeeId);
      setSamples([]); setConsent(false);
      setNotice('Profile deletion and consent withdrawal were confirmed by the backend.');
      await load();
    } catch (cause) { setError(explain(cause)); }
    finally { setBusy(false); }
  }

  const available = admin ? managerAvailable === true : status?.available === true;
  const featureDisabled = admin ? managerAvailable === false : status?.available === false;
  const enrollmentStatus = status?.status === 'active' ? 'Face enrollment is active.' : status?.status === 're-enrollment-required' ? 'A stored profile needs renewed consent or re-enrollment.' : 'No active face enrollment was found.';
  if (loading) return <div role="status" className="rounded-md border border-border bg-card p-6 text-sm text-muted-foreground"><LoaderCircle className="mr-2 inline size-4 animate-spin" />Loading face attendance status…</div>;

  return <div className="space-y-5">
    <section className="rounded-md border border-meridian-amber/40 bg-meridian-amber/10 p-4">
      <div className="flex items-start gap-3"><ShieldAlert className="mt-0.5 size-5 shrink-0 text-meridian-amber" /><div>
        <p className="font-bold">Face attendance · 1:1 against the signed-in employee</p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">Follow the on-screen prompt, then choose Punch In or Punch Out. Camera checks are a basic match and do not provide strong protection against replay.</p>
        <p className="mt-1 text-xs text-muted-foreground">Camera frames stay in this browser. Face profile data is encrypted when stored.</p>
      </div></div>
    </section>
    {error && <div role="alert" className="flex items-start gap-2 rounded-md border border-meridian-red/30 bg-meridian-red/5 p-4 text-sm text-meridian-red"><AlertCircle className="mt-0.5 size-4 shrink-0" /><span className="flex-1">{error}</span><Button size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}
    {notice && <p role="status" className="rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green">{notice}</p>}
    {featureDisabled && <section role="alert" className="rounded-md border border-border bg-card p-6"><h2 className="font-bold">Basic face matching is disabled</h2><p className="mt-2 text-sm text-muted-foreground">An Admin has set FACE_RECOGNITION_ENABLED=false. Use device attendance or an HR-approved exception.</p></section>}

    {admin ? <>
      <div role="tablist" aria-label="Face management" className="flex gap-2 rounded-md border border-border bg-card p-2">
        {(['directory', 'attempts'] as const).map((value) => <button key={value} role="tab" aria-selected={tab === value} className={`min-h-10 rounded-sm px-3 text-sm font-bold ${tab === value ? 'bg-meridian-blue text-white' : 'text-muted-foreground hover:bg-muted'}`} onClick={() => changeTab(value)}>{value === 'directory' ? 'Enrollment status' : 'Verification attempts'}</button>)}
      </div>
      {tab === 'directory' && <FaceSummaryPanel summary={summary} filters={summaryFilters} setFilters={setSummaryFilters} appliedFilters={appliedSummaryFilters} applyFilters={() => setAppliedSummaryFilters({ ...summaryFilters, page: 1 })} setPage={(page) => setAppliedSummaryFilters((current) => ({ ...current, page }))} loading={loading} onRefresh={() => void load()} canDelete onDelete={(employeeId, name) => void deleteProfile(employeeId, name)} />}
      {tab === 'attempts' && <section className="overflow-hidden rounded-md border border-border bg-card"><div className="border-b border-border px-5 py-4"><h2 className="font-bold">Face verification attempts</h2><p className="mt-1 text-sm text-muted-foreground">Operational details only; no descriptor, similarity score, IP address or image is displayed.</p></div>{attempts.length ? <div className="overflow-x-auto"><table className="meridian-table min-w-[620px]"><thead><tr><th>EMPLOYEE</th><th>TIME</th><th>RESULT</th><th>DETAIL</th></tr></thead><tbody>{attempts.map((item) => <tr key={item._id}><td>{item.employee?.name ?? 'Employee'}{item.employee?.employeeId ? ` · ${item.employee.employeeId}` : ''}</td><td>{new Date(item.createdAt).toLocaleString()}</td><td>{item.success ? 'Matched' : 'Rejected'}</td><td>{item.reason || '—'}</td></tr>)}</tbody></table></div> : <p className="p-8 text-center text-sm text-muted-foreground">No face verification attempts are recorded.</p>}</section>}
    </> : <>
      <div role="tablist" aria-label="Face attendance sections" className="flex gap-2 rounded-md border border-border bg-card p-2">
      {(['attendance', 'enrollment', ...(hr ? ['directory' as const] : [])] as const).map((value) => <button key={value} role="tab" aria-selected={tab === value} className={`min-h-10 rounded-sm px-3 text-sm font-bold ${tab === value ? 'bg-meridian-blue text-white' : 'text-muted-foreground hover:bg-muted'}`} onClick={() => changeTab(value)}>{value === 'attendance' ? 'Punch In / Punch Out' : value === 'enrollment' ? 'Face enrollment' : 'Employee face status'}</button>)}
      </div>
      {tab === 'attendance' && <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
        <section className="rounded-md border border-border bg-card p-5"><div className="mb-4 flex items-center gap-3"><ScanFace className="size-5 text-meridian-blue" /><div><h2 className="font-bold">Face attendance</h2><p className="text-sm text-muted-foreground">Record check-in and check-out with your face.</p></div></div>
          <CameraPanel active={cameraActive} videoRef={videoRef} onFrame={onFrame} onError={onCameraError} onReady={onCameraReady} onClose={cancelAttendance} />
          <p role="status" className="mt-3 text-sm text-muted-foreground">{gestureMessage}</p>
          {cameraActive ? <div className="mt-4 flex flex-wrap gap-2"><Button disabled={!cameraReady || !gestureComplete || busy} onClick={() => void verifyAttendance()}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Camera className="size-4" />}Capture face and verify {action ? ACTION_LABEL[action] : ''}</Button><Button variant="outline" disabled={busy} onClick={cancelAttendance}>Cancel</Button></div>
            : <div className="mt-4 flex flex-wrap gap-2"><Button disabled={!available || !status?.enrolled || busy} onClick={() => void beginAttendance('check-in')}><Check className="size-4" />Punch In</Button><Button disabled={!available || !status?.enrolled || busy} variant="outline" onClick={() => void beginAttendance('check-out')}><Check className="size-4" />Punch Out</Button></div>}
          {attendanceResult && <div className="mt-5 rounded-sm border border-meridian-green/30 bg-meridian-green/5 p-4"><p className="font-bold text-meridian-green">{ACTION_LABEL[attendanceResult.action]} recorded by the server</p><dl className="mt-3 grid grid-cols-2 gap-3 text-xs"><div><dt className="text-muted-foreground">Attendance date</dt><dd className="mt-1 font-semibold">{attendanceResult.date}</dd></div><div><dt className="text-muted-foreground">Server time</dt><dd className="mt-1 font-semibold">{new Date(attendanceResult.serverTimestamp).toLocaleString()}</dd></div><div><dt className="text-muted-foreground">Check-in</dt><dd className="mt-1 font-semibold">{attendanceResult.checkIn ? new Date(attendanceResult.checkIn).toLocaleTimeString() : '—'}</dd></div><div><dt className="text-muted-foreground">Check-out</dt><dd className="mt-1 font-semibold">{attendanceResult.checkOut ? new Date(attendanceResult.checkOut).toLocaleTimeString() : 'In progress'}</dd></div><div><dt className="text-muted-foreground">Working hours</dt><dd className="mt-1 font-semibold">{attendanceResult.workingHours.toFixed(2)}</dd></div></dl></div>}
        </section>
        <section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Enrollment status</h2><p className="mt-1 text-sm text-muted-foreground">{status?.enrolled ? enrollmentStatus : status?.storedEnrollment ? 'An older encrypted profile is retained, but needs renewed consent or re-enrollment.' : enrollmentStatus}</p>{status?.enrolledAt && <p className="mt-3 text-xs text-muted-foreground">Enrolled {new Date(status.enrolledAt).toLocaleString()}</p>}{!status?.enrolled && available && <Button variant="outline" className="mt-4" onClick={() => changeTab('enrollment')}>Set up face enrollment</Button>}{status?.storedEnrollment && <Button variant="outline" className="mt-4" disabled={busy} onClick={() => void deleteProfile()}><Trash2 className="size-4" />Withdraw consent and delete</Button>}</section>
      </div>}
      {tab === 'enrollment' && <section className="rounded-md border border-border bg-card p-5"><div className="mb-5"><h2 className="font-bold">Register your face</h2><p className="mt-1 text-sm text-muted-foreground">Capture five quality-checked samples. The same browser model and pipeline is used for enrollment and attendance.</p></div>
        {!consent && <label className="mb-4 flex items-start gap-3 rounded-sm border border-border p-4 text-sm"><input type="checkbox" className="mt-1 accent-[var(--meridian-blue)]" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>I explicitly consent to using my face descriptors for attendance matching under consent version {status?.currentConsentVersion || 'unavailable'}. I understand my camera frames stay in this browser, descriptors are encrypted on the server, this basic match does not provide server-verified liveness, and I can withdraw consent by deleting the profile.</span></label>}
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]"><div><CameraPanel active={cameraActive && tab === 'enrollment'} videoRef={videoRef} onFrame={onEnrollmentFrame} onError={onCameraError} onReady={onCameraReady} onClose={stopCamera} /><p role="status" className="mt-3 text-sm text-muted-foreground">{gestureMessage}</p></div><div className="space-y-4"><div className="rounded-sm border border-border bg-muted/40 p-4"><p className="font-bold">{cameraActive ? FACE_VIEWS[samples.length] || 'Five samples ready' : 'Face samples'}</p><p className="mt-1 text-sm text-muted-foreground">Only numeric 128-value descriptors are submitted. Raw camera frames are not uploaded or stored.</p></div>
          {!cameraActive && samples.length < 5 && <Button disabled={!consent || !available} onClick={() => { setError(''); setGestureMessage(FACE_VIEWS[samples.length] || FACE_VIEWS[0]!); setCameraActive(true); }}><Camera className="size-4" />Open camera</Button>}
          {cameraActive && samples.length < 5 && <Button disabled={!cameraReady || sampleBusy} onClick={() => void captureSample()}>{sampleBusy ? <LoaderCircle className="size-4 animate-spin" /> : <Camera className="size-4" />}Capture sample {samples.length + 1} of 5</Button>}
          <div className="space-y-2">{FACE_VIEWS.map((view, index) => <div key={view} className="flex items-center gap-2 text-sm"><span className={`grid size-6 place-items-center rounded-full ${index < samples.length ? 'bg-meridian-green/10 text-meridian-green' : 'bg-muted text-muted-foreground'}`}>{index < samples.length ? <Check className="size-3.5" /> : index + 1}</span>{view}</div>)}</div>
          {samples.length > 0 && <Button variant="outline" onClick={() => { setSamples([]); setNotice('In-memory samples discarded.'); stopCamera(); }}>Discard samples</Button>}
          {samples.length === 5 && <Button disabled={busy || !consent} onClick={() => void saveEnrollment()}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}Save encrypted enrollment</Button>}
        </div></div>
      </section>}
      {tab === 'directory' && hr && <FaceSummaryPanel summary={summary} filters={summaryFilters} setFilters={setSummaryFilters} appliedFilters={appliedSummaryFilters} applyFilters={() => setAppliedSummaryFilters({ ...summaryFilters, page: 1 })} setPage={(page) => setAppliedSummaryFilters((current) => ({ ...current, page }))} loading={loading} onRefresh={() => void load()} />}
      <p className="text-center text-xs text-muted-foreground">Camera tracks stop when you close the camera or leave this page. Attendance identity comes from your authenticated session; descriptors and face samples are never written to browser storage.</p>
    </>}
    {error && <div role="alert" className="flex items-start gap-2 rounded-md border border-meridian-red/30 bg-meridian-red/5 p-4 text-sm text-meridian-red"><AlertCircle className="mt-0.5 size-4 shrink-0" /><span className="flex-1">{error}</span><Button size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}
  </div>;
}
