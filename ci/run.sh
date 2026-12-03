set -x
UI="python3 tools-ci/ci/ui.py"
APK=$(find app/android/app/build/outputs/apk/release -name "*.apk" | head -1)
adb install -r "$APK" || exit 0
PKG=com.fastshot.slitherproduction.flixplay
for ime in $(adb shell ime list -s); do adb shell ime disable $ime; done
adb logcat -c
adb shell monkey -p $PKG -c android.intent.category.LEANBACK_LAUNCHER 1 || adb shell monkey -p $PKG 1
sleep 35
$UI labels
$UI tap "Xtream por Host"; sleep 3; $UI tap "Xtream por Host"; sleep 2; $UI labels
$UI tap "Endereço do servidor" || $UI tap "SERVIDOR" || $UI tap "Ex.: http://servidor.com:8080"; $UI type "https://demo.elvanoqplay.app"
$UI tap "Usuário" || $UI tap "Seu usuário"; $UI type demo
$UI tap "Senha" || $UI tap "Sua senha"; $UI type demo
sleep 1
$UI tap "Conectar"
sleep 30; $UI labels
$UI tap "Filmes" || $UI tap "Movies"; sleep 12; $UI labels
F() { adb logcat -d -s ReactNativeJS:I | grep REPROFOCUS | tail -1 | sed 's/.*REPROFOCUS/FOCO:/'; }
k() { adb shell input keyevent $1; sleep ${2:-1.2}; echo "after $1 -> $(F)"; }
F
echo "== catálogo: esquerda para categorias"
k KEYCODE_DPAD_LEFT 2
k KEYCODE_DPAD_RIGHT 2
k KEYCODE_DPAD_CENTER 8
k KEYCODE_DPAD_CENTER 25
echo "== player"
$UI labels || true
k KEYCODE_DPAD_DOWN 1.5
k KEYCODE_DPAD_UP
k KEYCODE_DPAD_UP
k KEYCODE_DPAD_UP
k KEYCODE_DPAD_DOWN
k KEYCODE_DPAD_RIGHT
k KEYCODE_DPAD_RIGHT
k KEYCODE_DPAD_RIGHT
k KEYCODE_DPAD_UP
k KEYCODE_DPAD_UP
echo "== barra: direita avança"
k KEYCODE_DPAD_DOWN
k KEYCODE_DPAD_UP
k KEYCODE_DPAD_RIGHT
k KEYCODE_DPAD_RIGHT
k KEYCODE_DPAD_DOWN
echo "== OSD escondido: cima"
sleep 9
k KEYCODE_DPAD_UP 1.5
k KEYCODE_DPAD_RIGHT
sleep 9
k KEYCODE_DPAD_DOWN 1.5
k KEYCODE_DPAD_UP
echo "== nativo"
adb logcat -d -s REPRONATIVE:W | grep -A28 "focus Barra\|focus Voltar 10" | grep -v "^--$" | head -160
echo "== todos os focos"
adb logcat -d -s ReactNativeJS:I | grep "REPRO" | grep -v "REPROMOUNT Big\|REPROUNMOUNT Big" | tail -90 | cut -c1-160
adb logcat -d | grep -A15 "FATAL EXCEPTION" | head -30
exit 0
