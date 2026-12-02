// O app não usa animações do Reanimated: nenhum código importa
// react-native-reanimated/worklets. Eles só continuam instalados porque o
// expo-router depende do react-native-drawer-layout (menu lateral, que o
// ELVANOQ não usa). Sem autolinking, o código nativo deles (.so para
// armeabi-v7a e arm64-v8a) não entra no APK.
module.exports = {
  dependencies: {
    'react-native-reanimated': { platforms: { android: null, ios: null } },
    'react-native-worklets': { platforms: { android: null, ios: null } },
  },
};
