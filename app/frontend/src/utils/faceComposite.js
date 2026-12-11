import { createCanvas, loadImage } from "./faceMask";

function getAlphaCanvas(protectCanvas, width, height, blurPx) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (blurPx > 0) ctx.filter = `blur(${blurPx}px)`;
  ctx.drawImage(protectCanvas, 0, 0, width, height);
  return canvas;
}

/** Mean RGB of `pixels` over the ring just outside the protected region (outer alpha minus inner alpha). */
function ringMean(pixels, innerAlpha, outerAlpha) {
  let r = 0, g = 0, b = 0, total = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const weight = Math.max(0, outerAlpha[i + 3] - innerAlpha[i + 3]) / 255;
    if (weight <= 0) continue;
    r += pixels[i] * weight;
    g += pixels[i + 1] * weight;
    b += pixels[i + 2] * weight;
    total += weight;
  }
  return total > 0 ? [r / total, g / total, b / total] : null;
}

/**
 * Face lock: pastes the protected region of the original image back over the generated image
 * with a feathered edge, so the person's face stays pixel-identical.
 * With `matchLighting`, the pasted face is shifted toward the new image's surrounding tones.
 */
export async function compositeProtectedRegion(originalSrc, generatedSrc, protectCanvas, { matchLighting = false } = {}) {
  const [original, generated] = await Promise.all([loadImage(originalSrc), loadImage(generatedSrc)]);
  const width = generated.naturalWidth;
  const height = generated.naturalHeight;
  const feather = Math.max(2, Math.round(Math.min(width, height) * 0.012));

  const output = createCanvas(width, height);
  const outCtx = output.getContext("2d", { willReadFrequently: true });
  outCtx.drawImage(generated, 0, 0, width, height);

  const face = createCanvas(width, height);
  const faceCtx = face.getContext("2d", { willReadFrequently: true });
  faceCtx.drawImage(original, 0, 0, width, height);

  if (matchLighting) {
    const inner = getAlphaCanvas(protectCanvas, width, height, 0).getContext("2d").getImageData(0, 0, width, height).data;
    const outer = getAlphaCanvas(protectCanvas, width, height, feather * 4).getContext("2d").getImageData(0, 0, width, height).data;
    const faceData = faceCtx.getImageData(0, 0, width, height);
    const before = ringMean(faceData.data, inner, outer);
    const after = ringMean(outCtx.getImageData(0, 0, width, height).data, inner, outer);
    if (before && after) {
      const delta = after.map((value, idx) => (value - before[idx]) * 0.6);
      const px = faceData.data;
      for (let i = 0; i < px.length; i += 4) {
        if (inner[i + 3] === 0) continue;
        px[i] = Math.min(255, Math.max(0, px[i] + delta[0]));
        px[i + 1] = Math.min(255, Math.max(0, px[i + 1] + delta[1]));
        px[i + 2] = Math.min(255, Math.max(0, px[i + 2] + delta[2]));
      }
      faceCtx.putImageData(faceData, 0, 0);
    }
  }

  faceCtx.globalCompositeOperation = "destination-in";
  faceCtx.drawImage(getAlphaCanvas(protectCanvas, width, height, feather), 0, 0);
  outCtx.drawImage(face, 0, 0);
  return output.toDataURL("image/png");
}
