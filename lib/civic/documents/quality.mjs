/**
 * Image-quality assessment for OCR pre-checks. Uses measured, explicitly
 * heuristic indicators computed by the caller from a downsampled canvas:
 * contrast (luminance standard deviation), sharpness (mean absolute gradient
 * of luminance), and resolution. Heuristics are honest labels, not certified
 * measurements. Unreadable input must never produce high-confidence results
 * — the caller must ask for a clearer synthetic sample or manual entry.
 */

export const QUALITY_THRESHOLDS = Object.freeze({
  minLongSide: 200,
  minContrastStd: 18,
  minSharpness: 4,
});

/**
 * @param {{width:number, height:number, luminance?:number[]}} input — luminance = downsampled 0..255 samples
 * @returns {{issues:string[], readable:boolean, notes:string[]}}
 */
export function assessImageQuality(input) {
  const issues = [];
  const notes = [];
  const { width, height, luminance } = input || {};
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    return { issues: ['Dimensions unavailable.'], readable: false, notes };
  }
  const longSide = Math.max(width, height);
  if (longSide < QUALITY_THRESHOLDS.minLongSide) {
    issues.push(`Low resolution (${longSide}px long side): text may be too small for OCR.`);
  }
  if (Array.isArray(luminance) && luminance.length > 4) {
    const mean = luminance.reduce((a, b) => a + b, 0) / luminance.length;
    const std = Math.sqrt(luminance.reduce((a, b) => a + (b - mean) ** 2, 0) / luminance.length);
    if (std < QUALITY_THRESHOLDS.minContrastStd) {
      issues.push(`Low contrast (measured σ=${std.toFixed(1)}): the page may be washed out.`);
    } else {
      notes.push(`contrast σ=${std.toFixed(1)}`);
    }
    let gradient = 0;
    for (let i = 1; i < luminance.length; i++) gradient += Math.abs(luminance[i] - luminance[i - 1]);
    const sharpness = gradient / (luminance.length - 1);
    if (sharpness < QUALITY_THRESHOLDS.minSharpness) {
      issues.push(`Possible blur (gradient ${sharpness.toFixed(2)}): edges look soft.`);
    } else {
      notes.push(`sharpness ${sharpness.toFixed(2)}`);
    }
    if (mean > 242) issues.push('Very bright image: possibly overexposed.');
    if (mean < 24) issues.push('Very dark image: possibly underexposed.');
  } else {
    notes.push('Luminance samples unavailable — quality limited to resolution check.');
  }
  return { issues, readable: issues.length === 0, notes };
}

/**
 * Bounded grayscale conversion for contrast/sharpness measurement on a
 * downsampled grid (browser canvas ImageData). Values are 0..255 luminance.
 */
export function luminanceGrid(imageData, step = 4) {
  const { data, width, height } = imageData;
  const out = [];
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      out.push(Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]));
    }
  }
  return out;
}
