import React, { useEffect, useRef } from "react";
import { CameraProps, centerCrop, decodeFrame } from "../services/qrFrames";

// getUserMedia handles permission at stream startup on web.
export function useCameraPermissions() {
  return [null, null] as const;
}

function read(
  source: HTMLVideoElement | HTMLImageElement,
  canvas: HTMLCanvasElement,
  fraction: number,
  limit: number,
  enhanced = true,
) {
  const video = source instanceof HTMLVideoElement;
  const crop = centerCrop(
    video ? source.videoWidth : source.naturalWidth,
    video ? source.videoHeight : source.naturalHeight,
    fraction,
  );
  // Match the square, object-fit: cover preview. Never decode outside it.
  if (video) {
    const side = Math.min(crop.width, crop.height);
    crop.originX = Math.floor((source.videoWidth - side) / 2);
    crop.originY = Math.floor((source.videoHeight - side) / 2);
    crop.width = crop.height = side;
  }
  const scale = Math.min(1, limit / Math.max(crop.width, crop.height));
  const w = Math.round(crop.width * scale),
    h = Math.round(crop.height * scale);
  if (w < 24 || h < 24) return;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw Error("Canvas unavailable");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(
    source,
    crop.originX,
    crop.originY,
    crop.width,
    crop.height,
    0,
    0,
    w,
    h,
  );
  return decodeFrame(ctx.getImageData(0, 0, w, h).data, w, h, enhanced);
}
export async function decodeGallery(uri: string) {
  const img = new Image();
  img.src = uri;
  await img.decode();
  const canvas = document.createElement("canvas");
  return (
    read(img, canvas, 1, 1440, false) ||
    read(img, canvas, 1, 1440) ||
    read(img, canvas, 0.7, 1200)
  );
}

// Own the stream so preview, crop and torch share a track without Expo's CDN worker.
export function QrCamera(props: CameraProps) {
  const video = useRef<HTMLVideoElement>(null),
    track = useRef<MediaStreamTrack | null>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const el = video.current!;
    const canvas = document.createElement("canvas");
    let disposed = false,
      stream: MediaStream | undefined,
      timer: ReturnType<typeof setInterval> | undefined;
    async function start() {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
      });
      if (disposed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      el.srcObject = stream;
      await el.play();
      if (disposed) return;
      const t = (track.current = stream.getVideoTracks()[0]);
      const caps = t.getCapabilities?.() as
        { torch?: boolean; focusMode?: string[] } | undefined;
      if (caps?.focusMode?.includes("continuous"))
        void t
          .applyConstraints({
            advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
          })
          .catch(() => {});
      latest.current.onReady(!!caps?.torch);
      let frame = 0;
      timer = setInterval(() => {
        if (document.hidden || el.readyState < 2) return;
        // Periodically widen the search for codes extending beyond the guide.
        const wide = ++frame % 5 === 0;
        try {
          const data = read(
            el,
            canvas,
            (wide ? 1 : 0.7) / latest.current.zoom,
            640,
            !wide,
          );
          if (data) latest.current.receive(data);
        } catch {
          clearInterval(timer);
          latest.current.onFail();
        }
      }, 150);
    }
    start().catch(() => {
      if (!disposed) latest.current.onFail();
    });
    return () => {
      disposed = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      el.srcObject = null;
      track.current = null;
    };
  }, []);
  useEffect(() => {
    const t = track.current;
    if (t)
      void t
        .applyConstraints({
          advanced: [{ torch: props.torch } as MediaTrackConstraintSet],
        })
        .catch(() => {
          if (props.torch && track.current === t) latest.current.onTorchError();
        });
  }, [props.torch]);
  return (
    <video
      ref={video}
      muted
      playsInline
      autoPlay
      style={{
        width: "100%",
        height: "100%",
        objectFit: "cover",
        transform: "scale(" + props.zoom + ")",
      }}
    />
  );
}
