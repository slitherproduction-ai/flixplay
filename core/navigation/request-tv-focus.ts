import { Platform } from "react-native";

type NativeFocusTarget = {
  focus?: () => void;
  setNativeProps?: (props: { hasTVPreferredFocus: boolean }) => void;
};

/** View.focus() uses TextInput commands in upstream React Native. */
export function requestTvFocus(target: NativeFocusTarget | null) {
  if (!target) return;
  if (Platform.OS === "android" && Platform.isTV && target.setNativeProps) {
    // Reset first so repeated requests also reach ReactViewManager.requestFocus.
    target.setNativeProps({ hasTVPreferredFocus: false });
    target.setNativeProps({ hasTVPreferredFocus: true });
    return;
  }
  target.focus?.();
}
