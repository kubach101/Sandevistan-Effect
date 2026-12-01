// Person segmentation via self-hosted MediaPipe tasks-vision. Returns soft masks (Float32, 0..1).
import { FilesetResolver, ImageSegmenter, PoseLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

const WASM = new URL('../vendor/mediapipe/wasm', import.meta.url).href;
const MODEL = (f) => new URL('../models/' + f, import.meta.url).href;
let fileset;

export const KINDS = {
  pose_heavy: { label: 'Pose (heavy)', file: 'pose_landmarker_heavy.task' },
  pose_full: { label: 'Pose (full)', file: 'pose_landmarker_full.task' },
  selfie: { label: 'Selfie multiclass', file: 'selfie_multiclass.tflite' },
  deeplab: { label: 'DeepLab v3', file: 'deeplab_v3.tflite' },
};

export async function createSegmenter(kind, { delegate = 'GPU' } = {}) {
  fileset ||= await FilesetResolver.forVisionTasks(WASM);
  const cfg = KINDS[kind];
  const base = { modelAssetPath: MODEL(cfg.file), delegate };
  let impl;
  const mk = async (d) => {
    base.delegate = d;
    if (kind.startsWith('pose')) {
      impl = await PoseLandmarker.createFromOptions(fileset, { baseOptions: base, runningMode: 'VIDEO', numPoses: 1, outputSegmentationMasks: true,
        minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3, minTrackingConfidence: 0.3 });
    } else {
      impl = await ImageSegmenter.createFromOptions(fileset, { baseOptions: base, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false });
    }
  };
  try { await mk(delegate); } catch (e) { if (delegate === 'GPU') await mk('CPU'); else throw e; }

  // segment(source, timestampMs) → { data: Float32Array, w, h, landmarks? }
  function segment(source, ts) {
    if (kind.startsWith('pose')) {
      let out = null;
      impl.detectForVideo(source, ts, (r) => {
        const m = r.segmentationMasks?.[0];
        if (m) out = { data: Float32Array.from(m.getAsFloat32Array()), w: m.width, h: m.height, landmarks: r.landmarks?.[0] };
      });
      return out; // null → nobody found
    }
    let out = null;
    impl.segmentForVideo(source, ts, (r) => {
      const ms = r.confidenceMasks; if (!ms) return;
      const m0 = ms[kind === 'selfie' ? 0 : 15]; // selfie: index0=background ; deeplab: 15=person
      if (!m0) return;
      const a = m0.getAsFloat32Array(), d = new Float32Array(a.length);
      if (kind === 'selfie') for (let i = 0; i < a.length; i++) d[i] = 1 - a[i]; else d.set(a);
      out = { data: d, w: m0.width, h: m0.height };
    });
    return out;
  }
  return { kind, segment, close: () => impl.close() };
}
