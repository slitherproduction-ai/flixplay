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
    // Desliga logo em seguida (2.17.91). No Fabric o valor enviado por
    // setNativeProps fica guardado e volta em toda atualização do item: o
    // item pedia o foco de novo a cada renderização. No player, o Pausar
    // tomava o foco da barra de tempo e dos outros botões em ~50 ms.
    requestAnimationFrame(() => {
      try { target.setNativeProps?.({ hasTVPreferredFocus: false }); } catch { /* item já desmontado */ }
    });
    return;
  }
  target.focus?.();
}
