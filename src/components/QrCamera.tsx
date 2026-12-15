import React, { useEffect, useRef, useState } from "react";
import { Camera, CameraView } from "expo-camera";
export { useCameraPermissions } from "expo-camera";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { toByteArray } from "base64-js";
import { decode } from "jpeg-js";
import { CameraProps, centerCrop, decodeFrame } from "../services/qrFrames";

export async function decodeGallery(uri: string) {
  const codes = await Camera.scanFromURLAsync(uri, ["qr"]);
  return (
    codes.find((c) => /^upi:\/\/pay\?/i.test(c.data))?.data ?? codes[0]?.data
  );
}

// Native CameraView has no canvas. Downsample the ROI before crossing into JS.
async function readFrame(camera: CameraView, cancelled: () => boolean) {
  const picture = await camera.takePictureAsync({
    pictureRef: true,
    shutterSound: false,
  });
  try {
    if (cancelled()) return;
    const crop = centerCrop(picture.width, picture.height);
    const context = ImageManipulator.manipulate(picture);
    try {
      context.crop(crop);
      if (Math.max(crop.width, crop.height) > 480)
        context.resize(
          crop.width > crop.height ? { width: 480 } : { height: 480 },
        );
      const image = await context.renderAsync();
      try {
        if (cancelled()) return;
        const result = await image.saveAsync({
          format: SaveFormat.JPEG,
          compress: 0.9,
          base64: true,
        });
        try {
          if (!result.base64 || cancelled()) return;
          const { data, width, height } = decode(toByteArray(result.base64), {
            useTArray: true,
            maxResolutionInMP: 1,
          });
          return decodeFrame(
            new Uint8ClampedArray(data.buffer, data.byteOffset, data.length),
            width,
            height,
          );
        } finally {
          new File(result.uri).delete();
        }
      } finally {
        image.release();
      }
    } finally {
      context.release();
    }
  } finally {
    picture.release();
  }
}
export function QrCamera(props: CameraProps) {
  const camera = useRef<CameraView>(null),
    latest = useRef(props);
  latest.current = props;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    let failures = 0;
    async function tick() {
      if (stopped || !camera.current) return;
      try {
        const data = await readFrame(camera.current, () => stopped);
        failures = 0;
        if (data && !stopped) latest.current.receive(data);
      } catch {
        // Some devices cannot capture while scanning. Keep the hardware detector active.
        if (++failures >= 3) return;
      }
      if (!stopped) timer = setTimeout(tick, failures ? 800 : 150);
    }
    let timer = setTimeout(tick, 800);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [ready]);
  const zoomLevel = props.zoom === 1 ? 0.12 : props.zoom === 1.5 ? 0.22 : 0.32;
  return (
    <CameraView
      ref={camera}
      style={{ flex: 1 }}
      facing="back"
      autofocus="on"
      enableTorch={props.torch}
      zoom={zoomLevel}
      animateShutter={false}
      barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
      onCameraReady={() => {
        setReady(true);
        props.onReady(true);
      }}
      onBarcodeScanned={({ data }) => props.receive(data)}
      onMountError={props.onFail}
    />
  );
}
