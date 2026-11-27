import { useCallback, useState } from 'react';
import { Camera, Check, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import CameraView from '../components/CameraView.jsx';
import { useFaceModels } from '../hooks/useFaceModels.js';
import { api } from '../api.js';
import { qualityCheck } from '../utils/faceUtils.js';

const instructions = ['Look straight ahead', 'Turn slightly to your left', 'Turn slightly to your right', 'Tilt your chin slightly up', 'Tilt your chin slightly down'];

export default function RegisterFaceFixed() {
  const models = useFaceModels();
  const [consent, setConsent] = useState(false);
  const [active, setActive] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [samples, setSamples] = useState([]);
  const [hint, setHint] = useState('Get ready for your first sample');
  const [saving, setSaving] = useState(false);

  const onDetection = useCallback((found) => {
    if (!active || capturing) return;
    if (found.length === 1) setHint('Face found. Hold still, then capture.');
    else setHint(found.length ? 'Only one person should be in frame' : 'Center your face in the guide');
  }, [active, capturing]);

  async function capture() {
    if (capturing || !active || samples.length >= 5) return;
    setCapturing(true);
    setHint('Checking sample. Hold still…');
    try {
      const video = document.querySelector('.camera-shell video');
      if (!video) throw new Error('Camera preview is unavailable. Stop and enable the camera again.');
      if (video.readyState < 2 || !video.videoWidth) {
        await Promise.race([
          new Promise(resolve => video.addEventListener('loadeddata', resolve, { once: true })),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Camera is still starting. Wait for the live preview and try again.')), 10000)),
        ]);
      }
      const detected = await models.faceapi.detectAllFaces(video, new models.faceapi.SsdMobilenetv1Options({ minConfidence: 0.8 })).withFaceLandmarks().withFaceDescriptors();
      const quality = qualityCheck(detected, video);
      if (quality) { setHint(quality); toast.error(quality); return; }
      const next = [...samples, Array.from(detected[0].descriptor)];
      setSamples(next);
      setHint(next.length < 5 ? instructions[next.length] : 'All samples captured. Save your enrollment.');
    } catch (error) {
      const message = error?.message || 'Capture failed. Check the camera and try again.';
      setHint(message);
      toast.error(message);
    } finally {
      setCapturing(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      await api.post('/face/enroll', { descriptors: samples, consent: true });
      toast.success('Face enrolled successfully');
      setActive(false);
    } catch (error) { toast.error(error.response?.data?.message || 'Could not save face enrollment'); }
    finally { setSaving(false); }
  }

  function reset() { setSamples([]); setHint(instructions[0]); }

  return <>
    <div className="page-heading"><div><span className="eyebrow">FACE ENROLLMENT</span><h1>Register your face</h1><p>Set up quick, private identity checks for attendance.</p></div></div>
    <div className="panel enroll-panel">
      <div className="stepper"><span className={consent ? 'complete' : 'current'}><i>{consent ? <Check size={14}/> : 1}</i>Consent</span><span className={active ? 'current' : ''}><i>2</i>Camera</span><span className={samples.length ? 'current' : ''}><i>3</i>Capture {samples.length}/5</span><span><i>4</i>Done</span></div>
      <div className="enroll-content">
        <div><CameraView active={active} models={models} onDetection={onDetection} status="scanning"/><p className="camera-instruction"><span className="live-dot"/>{models.error || hint}</p></div>
        <div className="enroll-side">
          <h2>{samples.length === 5 ? 'Ready to finish' : active ? instructions[samples.length] : 'Your face, securely stored'}</h2>
          <p>Capture five quick views so matching works reliably in different lighting and angles.</p>
          {!consent && <div className="consent-box"><label className="check-label"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)}/> I consent to the use of my face descriptor for attendance verification.</label><small>Only mathematical descriptors are sent. No camera images are saved or uploaded.</small></div>}
          {!active && consent && samples.length < 5 && <button className="btn btn-primary" onClick={() => setActive(true)} disabled={!models.ready}>{models.ready ? 'Enable camera' : 'Loading face models…'}</button>}
          {active && samples.length < 5 && <button className="btn btn-primary" onClick={capture} disabled={capturing || !models.ready}><Camera size={16}/>{capturing ? 'Checking sample…' : `Capture sample ${samples.length + 1} of 5`}</button>}
          {samples.length > 0 && <div className="sample-list">{instructions.map((instruction, index) => <div key={instruction} className={index < samples.length ? 'sample-done' : ''}><span>{index < samples.length ? <Check size={14}/> : index + 1}</span>{instruction}</div>)}</div>}
          {samples.length === 5 && <><button className="btn btn-primary full" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save face enrollment'}</button><button className="btn btn-quiet full" onClick={reset}><RefreshCw size={15}/> Retake samples</button></>}
        </div>
      </div>
    </div>
  </>;
}
