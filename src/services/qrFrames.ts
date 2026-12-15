import jsQR from "jsqr";

export type CameraProps = {
  zoom: number;
  torch: boolean;
  receive: (data: string) => void;
  onFail: () => void;
  onReady: (hasTorch: boolean) => void;
  onTorchError: () => void;
};

export function centerCrop(width: number, height: number, fraction = 0.7) {
  const w = Math.max(1, Math.round(width * fraction)),
    h = Math.max(1, Math.round(height * fraction));
  return {
    originX: Math.floor((width - w) / 2),
    originY: Math.floor((height - h) / 2),
    width: w,
    height: h,
  };
}

// Stretch the measured luminance range, then sharpen against four neighbours.
// Keep a separate luminance plane so edges don't depend on traversal order.
export function enhance(
  data: Uint8ClampedArray,
  width: number,
  height: number,
) {
  const gray = new Uint8Array(width * height);
  let min = 255,
    max = 0;
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const y = (77 * data[p] + 150 * data[p + 1] + 29 * data[p + 2]) >> 8;
    gray[i] = y;
    if (y < min) min = y;
    if (y > max) max = y;
  }
  const gain = (1.65 * 255) / Math.max(48, max - min),
    mid = (max + min) / 2;
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const y = gray[i];
    const edge =
      i >= width &&
      i < gray.length - width &&
      i % width !== 0 &&
      i % width !== width - 1
        ? y -
          (gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width]) / 4
        : 0;
    data[p] = data[p + 1] = data[p + 2] = 128 + (y - mid + 0.6 * edge) * gain;
  }
}
export function decodeFrame(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  enhanced = true,
) {
  if (enhanced) enhance(data, width, height);
  return jsQR(data, width, height, { inversionAttempts: "attemptBoth" })?.data;
}
