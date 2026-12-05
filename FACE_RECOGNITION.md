# Shashwat Hardware face attendance status

## Current availability

Face enrollment and face attendance are **disabled**. The installed `@vladmandic/face-api` dependency is archived and does not meet the requirement for a maintained recognition model with commercially reviewed model and training-data terms. The backend fails closed with HTTP 503 (`FACE_RECOGNITION_UNAVAILABLE`) for enrollment, challenge creation, and verification. No camera capture or face descriptor generation is enabled in the Shashwat Hardware face page.

Existing encrypted face profiles are retained so employees or authorized Admin/HR users can delete them. They are reported as stored, not active or usable for attendance. Deleting an employee's profile remains available. No face attempt can record attendance while matching is unavailable.

Use device authentication or an HR-approved attendance exception while face matching is unavailable. Device attendance remains subject to the saved attendance policy, account identity, one-time challenge and server-side state transition. Face matching, when reconsidered, must not be described as liveness or presentation-attack detection.

## Prior model assessment

- The frontend has `@vladmandic/face-api` 1.7.15, whose code is MIT licensed, but its repository was archived on February 5, 2025: [repository](https://github.com/vladmandic/face-api).
- The package's 128-value recognition network is documented as equivalent to dlib's FaceRecognizerNet. The dlib model author states that he released the weights into the public domain; the documented training set includes FaceScrub, VGG Face and images scraped from the internet. Those facts do not resolve privacy, consent, dataset-rights or deployment review for Shashwat Hardware. See [model documentation](https://github.com/vladmandic/face-api/blob/master/TUTORIAL.md) and [dlib model notes](https://github.com/davisking/dlib-models/blob/master/README.md).
- This assessment is not approval to deploy the package or weights commercially. A maintained model, exact artifact provenance, weight grant and training-data terms require review before implementation is enabled.

## Current self-hosted candidate review

- **Recognition candidate: OpenCV Zoo SFace** (`face_recognition_sface_2021dec.onnx`). OpenCV Zoo states that all files in the model directory are Apache-2.0, and describes the model as MobileFaceNet with five-landmark alignment. Its example uses cosine similarity or L2 distance. The model directory does not map this exact checkpoint to its training data; the upstream SFace README mentions CASIA-WebFace, VGGFace2 and MS1MV2 in connection with its experiments, but not which dataset produced this ONNX file. The exact artifact's provenance and training-data rights remain unresolved, so Shashwat Hardware has not selected or deployed it. See [OpenCV Zoo SFace model card](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface), [SFace source project](https://github.com/zhongyy/SFace), and the [open provenance questions for the exact ONNX artifact](https://github.com/opencv/opencv_zoo/issues/313).
- **PAD candidate: Open Model Zoo anti-spoof-mn3.** The model card describes a 3.02M parameter MobileNetV3 binary classifier trained on CelebA-Spoof, with one RGB 128×128 input and real/spoof class output; the original model is MIT licensed. Intel separately confirms the underlying model's MIT terms permit commercial use. Its reported ACER is the originating evaluation, not Meridian's, and a single-frame classifier does not establish resistance to all photo, display, mask or replay attacks. This candidate has not been downloaded, integrated or tested against Shashwat Hardware users/devices. See [Open Model Zoo model card](https://github.com/openvinotoolkit/open_model_zoo/tree/master/models/public/anti-spoof-mn3) and [Intel licensing clarification](https://www.intel.com/content/www/us/en/support/articles/000102082/software/development-software.html).

These two artifacts are technically compatible as a possible CPU inference pairing, but that is not enough to authorize deployment. SFace's exact checkpoint/data provenance must be cleared; PAD must be independently benchmarked against relevant attacks and camera types. No model weights or packages were downloaded or installed for this review.

## Backend safeguards and deferred contract

The retained API routes are not operational for face matching. If a suitable model is approved and implemented, the intended design requires authenticated employee identity, explicit versioned consent, encrypted descriptors, employee- and action-bound short-lived one-time challenges, server-side attendance policy/location checks, and the shared attendance service. The server must never accept a frontend liveness boolean as evidence. No raw camera images or descriptors should be written to logs.

The face request validator reports safe field names for malformed `descriptor`, `challengeId`, `action`, or `location` fields; it does not include submitted values. The previous generic 400 response obscured which contract field failed. Historical request bodies were not retained, so the precise field in the past Mahi request cannot be determined. The old arbitrary 100 km location-accuracy schema cap was removed; configured location-policy validation now decides whether accuracy is acceptable.

## Re-enable criteria

Before making face attendance available, select and review a maintained recognition model and exact weights, document licensing and dataset provenance, implement the inference path, test matching with an approved representative dataset, and separately evaluate presentation-attack resistance. Until then, face enrollment and face attendance remain unavailable; do not treat an existing stored profile as proof of identity.
