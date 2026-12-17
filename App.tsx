import React, { useEffect, useRef } from "react";
import {
  View,
  Pressable,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView, SafeAreaProvider } from "react-native-safe-area-context";
import { useFonts } from "expo-font";
import { UpiAppChooserModal } from "./src/components/UpiAppChooserModal";
import { Brand, LockScreen, Setup } from "./src/components/Access";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import {
  Landmark,
  SlidersHorizontal,
  ScanLine,
  BookOpen,
  ChevronRight,
} from "lucide-react-native";
import { Treasury, useTreasury } from "./src/useTreasury";
import {
  T,
  Label,
  Button,
  green,
  amber,
  paper,
  s,
  ink,
  slate,
  line,
} from "./src/components/ui";
import { Home } from "./src/components/Home";
import { Ledger } from "./src/components/Ledger";
import { Rules } from "./src/components/Rules";
import { EmergencyVaultScanner } from "./src/components/EmergencyVaultScanner";
import { rupees } from "./src/types";
const tabs = ["Home", "Drip & Rules", "Vault UPI", "Ledger"];
function Shell({ m }: { m: Treasury }) {
  const ref = useRef<ScrollView>(null);
  const {
      tab,
      data: { weights: w, queue },
      online,
    } = m,
    q = queue[0];
  const Screen = [Home, Rules, EmergencyVaultScanner, Ledger][tab];
  useEffect(() => {
    if (!tab) ref.current?.scrollTo({ y: 0 });
  }, [q?.id, q?.launched, online]);
  return (
    <View
      style={{ width: "100%", maxWidth: 620, alignSelf: "center", flex: 1 }}
    >
      <View
        style={{
          paddingHorizontal: 19,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderColor: line,
          gap: 8,
        }}
      >
        <View style={s.between}>
          <Brand />
          <Label color={m.demo ? amber : green}>
            {m.demo ? "Sample accounts" : "On this device"}
          </Label>
        </View>
        <View style={[s.between, { flexWrap: "wrap" }]}>
          <View style={[s.row, { gap: 6 }]}>
            <View
              style={{
                backgroundColor: online ? green : amber,
                width: 7,
                height: 7,
                borderRadius: 4,
              }}
            />
            <Label color={online ? green : amber}>
              {online ? "Online" : "Offline — local ML active"}
            </Label>
          </View>
          <T color={slate} size={11}>
            Model · {w.samples_learned} decisions
          </T>
        </View>
      </View>
      {(m.chooser || m.data.pending) && <UpiAppChooserModal m={m} />}
      {!!m.notice && (
        <Pressable
          accessibilityRole="button"
          onPress={() => m.setNotice("")}
          style={[s.card, { borderColor: green }]}
        >
          <T bold color={green}>
            {m.notice} · Dismiss
          </T>
        </Pressable>
      )}
      {!!m.error && (
        <Pressable
          style={[s.card, { borderColor: amber }]}
          onPress={() => m.setError("")}
        >
          <T color={amber}>{m.error} · Dismiss</T>
        </Pressable>
      )}
      {!!q && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            m.go(0);
            ref.current?.scrollTo({ y: 220 });
          }}
          style={[
            s.between,
            {
              padding: 13,
              backgroundColor: "white",
              borderBottomWidth: 1,
              borderColor: online ? ink : amber,
            },
          ]}
        >
          <T style={{ flex: 1 }} color={online ? green : amber} bold size={13}>
            {q.launched
              ? "Verify payment result"
              : m.data.config.account_mode === "SINGLE_ACCOUNT"
                ? (q.kind === "DRIP" ? "Drip due" : "Review split") +
                  " · " +
                  rupees(q.final_lock) +
                  " · Virtual Vault"
                : online
                  ? queue.length +
                    " pending · Review " +
                    rupees(q.final_lock) +
                    " via UPI"
                  : "Offline Mode: " +
                    rupees(q.credit_amount) +
                    " calculated & queued locally"}
          </T>
          <ChevronRight color={ink} size={18} />
        </Pressable>
      )}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          ref={ref}
          key={tab + String(m.demo)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 18, gap: 18, paddingBottom: 48 }}
        >
          <Screen m={m} />
        </ScrollView>
      </KeyboardAvoidingView>
      <View
        style={{
          flexDirection: "row",
          backgroundColor: "white",
          borderTopWidth: 1,
          borderColor: ink,
        }}
      >
        {tabs.map((name, i) => {
          const Icon = [Landmark, SlidersHorizontal, ScanLine, BookOpen][i],
            color = tab === i ? ink : slate;
          return (
            <Pressable
              key={name}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === i }}
              onPress={() => m.go(i)}
              style={{
                alignItems: "center",
                flex: 1,
                gap: 4,
                paddingBottom: 10,
              }}
            >
              <View
                style={{
                  height: 3,
                  width: "60%",
                  backgroundColor: tab === i ? ink : "white",
                  marginBottom: 5,
                }}
              />
              <Icon
                color={color}
                size={21}
                strokeWidth={tab === i ? 2.3 : 1.6}
              />
              <T size={11} color={color} bold={i === tab}>
                {name}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
export default function App() {
  const [fonts, err] = useFonts({ Inter_500Medium, Inter_700Bold });
  const m = useTreasury();
  return (
    <SafeAreaProvider>
      <SafeAreaView
        style={{ flex: 1, backgroundColor: paper, justifyContent: "center" }}
      >
        <StatusBar barStyle="dark-content" />
        {!(fonts || err) ? (
          <ActivityIndicator color={green} />
        ) : m.locked ? (
          <LockScreen unlock={m.unlock} />
        ) : m.data ? (
          m.data.config.onboarding_complete ? (
            <>
              <Shell m={{ ...m, data: m.data }} />
            </>
          ) : (
            <Setup m={{ ...m, data: m.data }} />
          )
        ) : m.error ? (
          <Button title={m.error + " · Retry"} onPress={m.init} />
        ) : (
          <ActivityIndicator color={green} />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
