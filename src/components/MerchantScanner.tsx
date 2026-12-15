import React, { useState, useRef } from "react";
import { Modal, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import { ScanQrCode } from "lucide-react-native";
import { Button, T, s, Hint, Label, paper, green, amber } from "./ui";
import { parseMerchantQr, samples } from "../services/merchantQr";
export function MerchantScanner({
  close,
  scan,
}: {
  close: () => void;
  scan: (value: ReturnType<typeof parseMerchantQr>) => void;
}) {
  const [permission, request] = useCameraPermissions();
  const [error, setError] = useState(""),
    [failed, fail] = useState(false);
  const done = useRef(false);
  function receive(data: string) {
    if (done.current) return;
    try {
      const value = parseMerchantQr(data);
      done.current = true;
      scan(value);
    } catch {
      setError("Invalid UPI QR. Check the code or try another.");
    }
  }
  return (
    <Modal animationType="slide" onRequestClose={close}>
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
            <Button title="Close" onPress={close} />
          </View>
          <View style={[s.card, { borderColor: green }]}>
            {permission?.granted && !failed ? (
              <CameraView
                facing="back"
                style={{ width: "100%", aspectRatio: 1.35 }}
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={({ data }) => receive(data)}
                onMountError={() => fail(true)}
              />
            ) : (
              <>
                <ScanQrCode size={46} color={green} />
                <T bold size={18}>
                  Merchant QR
                </T>
                <Hint>
                  {failed || permission?.canAskAgain === false
                    ? "Camera unavailable. Check permissions or use a sample below."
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
            {error && <T color={amber}>{error}</T>}
            <Hint>
              Review the merchant and amount before approving. Scanning alone
              never pays.
            </Hint>
          </View>
          <View style={s.card}>
            <Label>Test with Sample Merchant QR</Label>
            {samples.map(([name, data]) => (
              <Button key={name} title={name} onPress={() => receive(data)} />
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
