import React from "react";
import { Modal, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { checkoutHtml, Options, Result } from "../services/razorpayService";
import { T, s, Button, paper } from "./ui";
export type CheckoutState = {
  options: Options;
  finish: (r: Result | null | "error") => void;
};
export function CheckoutHost({ options, finish }: CheckoutState) {
  return (
    <Modal onRequestClose={() => finish(null)}>
      <SafeAreaView style={{ flex: 1, backgroundColor: paper }}>
        <View style={[s.between, { padding: 12 }]}>
          <T bold>Razorpay · Test mode</T>
          <Button title="Cancel" onPress={() => finish(null)} />
        </View>
        <WebView
          style={{ backgroundColor: paper }}
          source={{
            html: checkoutHtml(options),
            baseUrl: "https://kosh.invalid/",
          }}
          originWhitelist={["*"]}
          allowFileAccess={false}
          mixedContentMode="never"
          javaScriptCanOpenWindowsAutomatically={false}
          onShouldStartLoadWithRequest={({ url }) =>
            url === "about:blank" ||
            /^https:\/\/(?:kosh\.invalid|(?:[a-z0-9-]+\.)*razorpay\.com)\//i.test(
              url,
            )
          }
          onError={() => finish("error")}
          onMessage={({ nativeEvent }) => {
            try {
              finish(JSON.parse(nativeEvent.data));
            } catch {
              finish("error");
            }
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}
