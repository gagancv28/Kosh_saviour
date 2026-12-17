import React, { useState, useRef, useEffect } from "react";
import { Modal, ScrollView, View, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import { QrCamera, decodeGallery, useCameraPermissions } from "./QrCamera";
import { ScanQrCode } from "lucide-react-native";
import { Button, T, s, Hint, Label, paper, green, amber, ink } from "./ui";
import { parseMerchantQr, samples } from "../services/merchantQr";
export function MerchantScanner({
  imageUri,
  setImageUri,
  close,
  scan,
}: {
  imageUri: string;
  setImageUri: (uri: string) => void;
  close: () => void;
  scan: (value: ReturnType<typeof parseMerchantQr>, raw: string) => void;
}) {
  const [permission, request] = useCameraPermissions();
  const [error, setError] = useState(""),
    [failed, fail] = useState(false);
  const [torchOn, setTorch] = useState(false),
    [hasTorch, setHasTorch] = useState(false),
    [zoom, setZoom] = useState(1),
    [ready, setReady] = useState(false),
    [suggest, setSuggest] = useState(false),
    [choosing, setChoosing] = useState(false);
  const uploading = choosing || !!imageUri;
  const done = useRef(false),
    dismissed = useRef(false),
    picking = useRef(false);
  useEffect(() => {
    done.current = false;
    return () => {
      done.current = true;
    };
  }, []);
  useEffect(() => {
    if (!ready || uploading || failed) return;
    const timer = setTimeout(() => setSuggest(true), 4000);
    return () => clearTimeout(timer);
  }, [ready, uploading, failed]);
  function dismiss() {
    dismissed.current = true;
    done.current = true;
    close();
  }
  function receive(data: string, gallery = false) {
    if (done.current || ((picking.current || imageUri) && !gallery)) return;
    let value;
    try {
      value = parseMerchantQr(data.trim());
    } catch {
      setError("Invalid UPI QR. Check the code or try another.");
      return;
    }
    done.current = true;
    try {
      if (Platform.OS === "web") navigator.vibrate?.(60);
      else void Haptics.selectionAsync().catch(() => {});
    } catch {
      /* Feedback is optional on browsers without vibration. */
    }
    scan(value, data.trim());
  }
  async function upload() {
    if (done.current || picking.current) return;
    picking.current = true;
    setChoosing(true);
    setError("");
    setTorch(false);
    setReady(false);
    setSuggest(false);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 1,
      });
      if (result.canceled || dismissed.current) return;
      setImageUri(result.assets[0].uri);
    } catch {
      if (!done.current)
        setError("Couldn’t read this image. Try a clear photo or screenshot.");
    } finally {
      picking.current = false;
      if (!done.current) setChoosing(false);
    }
  }
  useEffect(() => {
    if (!imageUri) return;
    let cancelled = false;
    async function readImage() {
      try {
        const data = await decodeGallery(imageUri);
        if (cancelled || done.current) return;
        if (data) receive(data, true);
        else
          setError(
            "No QR found. Try a closer crop with all four edges visible.",
          );
      } catch {
        if (!cancelled)
          setError(
            "Couldn’t read this image. Try a clear photo or screenshot.",
          );
      } finally {
        if (!cancelled) setImageUri("");
        if (Platform.OS === "web" && imageUri.startsWith("blob:"))
          URL.revokeObjectURL(imageUri);
      }
    }
    void readImage();
    return () => {
      cancelled = true;
    };
  }, [imageUri]);
  return (
    <Modal animationType="slide" onRequestClose={dismiss}>
      <SafeAreaView style={{ flex: 1, backgroundColor: paper }}>
        <ScrollView
          contentContainerStyle={{
            width: "100%",
            alignSelf: "center",
            maxWidth: 620,
            padding: 18,
            gap: 18,
          }}
        >
          <View style={s.between}>
            <T size={25} bold>
              Scan UPI QR
            </T>
            <Button title="Close" onPress={dismiss} />
          </View>
          <View style={[s.card, { borderColor: ink }]}>
            {uploading ? (
              <Hint>Choose a QR photo or screenshot.</Hint>
            ) : (Platform.OS === "web" || permission?.granted) && !failed ? (
              <>
                <View
                  style={{
                    width: "100%",
                    aspectRatio: 1,
                    overflow: "hidden",
                    borderWidth: 1,
                    borderColor: ink,
                  }}
                >
                  <QrCamera
                    zoom={zoom}
                    torch={torchOn}
                    receive={receive}
                    onReady={(supported) => {
                      setReady(true);
                      setHasTorch(supported);
                    }}
                    onFail={() => {
                      fail(true);
                      setTorch(false);
                    }}
                    onTorchError={() => {
                      setTorch(false);
                      setHasTorch(false);
                    }}
                  />
                  <View
                    pointerEvents="none"
                    style={{
                      position: "absolute",
                      top: "15%",
                      left: "15%",
                      width: "70%",
                      height: "70%",
                      borderColor: "white",
                      borderWidth: 2,
                    }}
                  />
                </View>
                <T accessibilityLiveRegion="polite" bold size={13}>
                  {suggest
                    ? "Low light or small QR? Tap Flash or 1.5x Zoom below"
                    : "Align QR inside the frame — auto-scanning..."}
                </T>
                <Button
                  title={torchOn ? "Flash: ON" : "Flash: OFF"}
                  active={torchOn}
                  disabled={!ready || !hasTorch}
                  onPress={() => setTorch((v) => !v)}
                />
                {ready && !hasTorch && (
                  <Hint>
                    Flash unavailable on this camera. Try zoom or upload a
                    photo.
                  </Hint>
                )}
                <View style={s.row}>
                  {[1, 1.5, 2].map((level) => (
                    <View key={level} style={{ flex: 1 }}>
                      <Button
                        title={level.toFixed(1) + "x"}
                        active={zoom === level}
                        onPress={() => setZoom(level)}
                      />
                    </View>
                  ))}
                </View>
              </>
            ) : (
              <>
                <ScanQrCode size={46} color={green} />
                <T bold size={18}>
                  Merchant QR
                </T>
                <Hint>
                  {failed || permission?.canAskAgain === false
                    ? "Camera unavailable. Check permissions or upload a QR image."
                    : "Allow camera access to scan a UPI payment code."}
                </Hint>
                {!failed && permission?.canAskAgain !== false && (
                  <Button
                    title="Enable camera"
                    primary
                    onPress={async () => {
                      try {
                        const r = await request();
                        if (!r.granted)
                          setError(
                            "Camera access denied. You can still use a sample.",
                          );
                      } catch {
                        fail(true);
                      }
                    }}
                  />
                )}
              </>
            )}
            <Button
              primary
              title="Upload QR Image"
              busy={uploading}
              onPress={upload}
            />
            {!!error && <T color={amber}>{error}</T>}
            <Hint>
              Review the merchant and amount before approving. Scanning alone
              never pays.
            </Hint>
          </View>
          <View style={[s.card, { borderColor: ink }]}>
            <Label>Test with Sample Merchant QR</Label>
            {samples.map(([name, data]) => (
              <Button
                key={name}
                title={name}
                disabled={uploading}
                onPress={() => receive(data)}
              />
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
