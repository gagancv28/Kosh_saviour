import React from "react";
import {
  Text,
  TextProps,
  View,
  Pressable,
  TextInput,
  TextInputProps,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
export const ink = "#111111",
  slate = "#52525B",
  green = "#0F766E",
  amber = "#B45309",
  line = "#E2E0D8",
  paper = "#F7F6F2";
export const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  card: {
    backgroundColor: "white",
    borderWidth: 1,
    borderColor: line,
    padding: 16,
    gap: 12,
  },
  rule: { height: 1, backgroundColor: line },
  field: {
    borderWidth: 1.5,
    borderColor: ink,
    padding: 12,
    color: ink,
    backgroundColor: "white",
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    fontVariant: ["tabular-nums"],
    minHeight: 50,
  },
});
export function T({
  size = 14,
  bold,
  color = ink,
  style,
  ...p
}: TextProps & { size?: number; bold?: boolean; color?: string }) {
  return (
    <Text
      {...p}
      style={[
        {
          fontFamily: bold ? "Inter_700Bold" : "Inter_500Medium",
          fontSize: size,
          color,
          fontVariant: ["tabular-nums"],
          letterSpacing: size >= 22 ? -size * 0.045 : 0,
          lineHeight: Math.ceil(size * 1.35),
        },
        style,
      ]}
    />
  );
}
export const Label = ({
  children,
  color = slate,
}: {
  children: React.ReactNode;
  color?: string;
}) => (
  <T
    bold
    size={10}
    color={color}
    style={{ letterSpacing: 1.15, textTransform: "uppercase" }}
  >
    {children}
  </T>
);
export const Hint = ({ children }: { children: React.ReactNode }) => (
  <T size={12} color={slate}>
    {children}
  </T>
);
export function Button({
  title,
  onPress,
  primary,
  disabled,
  active,
  color = green,
  busy,
}: {
  title: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  active?: boolean;
  color?: string;
  busy?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, selected: active }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        padding: 10,
        borderWidth: active ? 2 : 1,
        borderColor: primary || active ? color : ink,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? color : "white",
        opacity: disabled ? 0.48 : pressed ? 0.7 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator color={primary ? "white" : ink} />
      ) : (
        <T
          bold
          color={primary ? "white" : active ? color : ink}
          style={{ textAlign: "center" }}
        >
          {title}
        </T>
      )}
    </Pressable>
  );
}
export function Field({ label, ...p }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <T size={12} bold>
        {label}
      </T>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={slate}
        accessibilityLabel={label}
        selectionColor={green}
        {...p}
        style={[s.field, p.style]}
      />
    </View>
  );
}
export function AccountModePicker({
  mode,
  onChange,
}: {
  mode: import("../types").Config["account_mode"];
  onChange: (mode: import("../types").Config["account_mode"]) => void;
}) {
  return (
    <Choices
      options={["Two Accounts", "One Account"]}
      value={mode === "SINGLE_ACCOUNT" ? "One Account" : "Two Accounts"}
      select={(v) =>
        onChange(v === "One Account" ? "SINGLE_ACCOUNT" : "TWO_ACCOUNT")
      }
    />
  );
}
export function Choices({
  options,
  value,
  select,
}: {
  options: string[];
  value: string;
  select: (v: string) => void;
}) {
  return (
    <View style={s.row}>
      {options.map((o) => (
        <View key={o} style={{ flex: 1 }}>
          <Button title={o} active={o === value} onPress={() => select(o)} />
        </View>
      ))}
    </View>
  );
}
