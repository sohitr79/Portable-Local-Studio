// Offline face detection + "protect face" masks for identity-preserving edits.
// The MediaPipe WASM runtime and BlazeFace model are bundled into app/dist (see vite.config.js),
// so detection never touches the network.

export const MEDIAPIPE_WASM_PATH = "/mediapipe/wasm";
export const FACE_MODEL_PATH = "/mediapipe/blaze_face_short_range.tflite";
export const PROTECT_COLOR = "rgb(16, 185, 129)";

let detectorPromise = null;

async function getFaceDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const { FaceDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH);
      return FaceDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL_PATH, delegate: "CPU" },
        runningMode: "IMAGE",
        minDetectionConfidence: 0.45,
      });
    })().catch((err) => {
      detectorPromise = null;
      throw err;
    });
  }
  return detectorPromise;
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load the image."));
    img.src = src;
  });
}

export function createCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Picks generation dimensions for an edit: keeps the source aspect ratio, scales the longest
 * side to the model's working size and snaps both sides to a multiple of 64.
 */
export function computeEditSize(sourceWidth, sourceHeight, targetLongSide = 512, multiple = 64) {
  const srcW = Math.max(1, Number(sourceWidth) || 1);
  const srcH = Math.max(1, Number(sourceHeight) || 1);
  const longSide = Math.max(multiple, Number(targetLongSide) || 512);
  const scale = longSide / Math.max(srcW, srcH);
  const snap = (value) => Math.max(multiple, Math.round((value * scale) / multiple) * multiple);
  return { width: snap(srcW), height: snap(srcH) };
}

/** Resizes the base image to the exact generation size so masks and outputs line up pixel-for-pixel. */
export async function prepareEditImage(dataUrl, targetLongSide) {
  const img = await loadImage(dataUrl);
  const { width, height } = computeEditSize(img.naturalWidth, img.naturalHeight, targetLongSide);
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);
  return { dataUrl: canvas.toDataURL("image/png"), width, height };
}

function iou(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function collectDetections(result, offsetX, offsetY, scale) {
  return (result?.detections || [])
    .map((det) => det.boundingBox)
    .filter(Boolean)
    .map((box) => ({
      x: offsetX + box.originX / scale,
      y: offsetY + box.originY / scale,
      width: box.width / scale,
      height: box.height / scale,
    }));
}

/**
 * Returns face boxes in source-image pixels. BlazeFace short-range misses small faces in
 * full-body shots, so when nothing is found the image is re-scanned as enlarged overlapping tiles.
 */
export async function detectFaces(image) {
  const detector = await getFaceDetector();
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  let faces = collectDetections(detector.detect(image), 0, 0, 1);

  if (faces.length === 0) {
    const tileW = Math.round(width / 2);
    const tileH = Math.round(height / 2);
    const scale = 2;
    const tileCanvas = createCanvas(tileW * scale, tileH * scale);
    const ctx = tileCanvas.getContext("2d");
    for (const fy of [0, 0.25, 0.5]) {
      for (const fx of [0, 0.25, 0.5]) {
        const x = Math.round(width * fx);
        const y = Math.round(height * fy);
        ctx.clearRect(0, 0, tileCanvas.width, tileCanvas.height);
        ctx.drawImage(image, x, y, tileW, tileH, 0, 0, tileCanvas.width, tileCanvas.height);
        faces.push(...collectDetections(detector.detect(tileCanvas), x, y, scale));
      }
    }
  }

  const unique = [];
  for (const face of faces.sort((a, b) => b.width * b.height - a.width * a.height)) {
    if (!unique.some((kept) => iou(kept, face) > 0.3)) unique.push(face);
  }
  return unique;
}

/**
 * Paints protected head regions (alpha = protected) onto `canvas`. Boxes are in source-image
 * pixels and are scaled to the canvas. The ellipse is enlarged to cover hairline, ears and chin.
 */
export function paintFaceProtection(canvas, faces, sourceWidth, sourceHeight) {
  const ctx = canvas.getContext("2d");
  const sx = canvas.width / sourceWidth;
  const sy = canvas.height / sourceHeight;
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = PROTECT_COLOR;
  for (const face of faces) {
    ctx.beginPath();
    ctx.ellipse(
      (face.x + face.width / 2) * sx,
      (face.y + face.height * 0.42) * sy,
      face.width * 0.68 * sx,
      face.height * 0.86 * sy,
      0, 0, Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();
}

export function hasProtectedPixels(canvas) {
  if (!canvas || !canvas.width || !canvas.height) return false;
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 16) {
    if (data[i] > 0) return true;
  }
  return false;
}

/**
 * Converts the protect layer into a stable-diffusion.cpp inpaint mask:
 * white = repaint, black = keep.
 */
export function buildInpaintMask(protectCanvas, width, height) {
  const mask = createCanvas(width, height);
  const ctx = mask.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  if (protectCanvas) {
    const keep = createCanvas(width, height);
    const keepCtx = keep.getContext("2d");
    keepCtx.drawImage(protectCanvas, 0, 0, width, height);
    keepCtx.globalCompositeOperation = "source-in";
    keepCtx.fillStyle = "#000000";
    keepCtx.fillRect(0, 0, width, height);
    ctx.drawImage(keep, 0, 0);
  }
  return mask.toDataURL("image/png");
}
