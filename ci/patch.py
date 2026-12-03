import sys, pathlib
v = sys.argv[1]
def sub(path, old, new):
    p = pathlib.Path(path); s = p.read_text()
    assert old in s, (path, old[:60]); p.write_text(s.replace(old, new, 1)); print("patched", path)
# Log de foco para o teste (só nesta build de CI).
sub("components/tv-focusable.tsx", "    if (Platform.isTV) {\n      recordCatalogNavigation();",
    "    console.log(\"REPROFOCUS \" + String((rest as { accessibilityLabel?: string }).accessibilityLabel ?? focusId ?? \"?\"));\n    if (Platform.isTV) {\n      recordCatalogNavigation();")
sub("components/tv-focusable.tsx", "  // Item de grade que pode receber o foco de volta",
    "  useEffect(() => { console.log(\"REPROMOUNT \" + String((rest as { accessibilityLabel?: string }).accessibilityLabel ?? focusId ?? \"?\") + \" pref=\" + String(hasTVPreferredFocus)); return () => console.log(\"REPROUNMOUNT \" + String((rest as { accessibilityLabel?: string }).accessibilityLabel ?? \"?\")); }, []);\n  // Item de grade que pode receber o foco de volta")
sub("app/player.tsx", "    const timer = setTimeout(() => {\n      if (pendingTvOsdFocusRef.current === \"top\")",
    "    console.log(\"REPROEFFECT \" + String(controlsVisible));\n    const timer = setTimeout(() => {\n      if (pendingTvOsdFocusRef.current === \"top\")")
sub("app/player.tsx", "  const controlsVisible = uiLayer === \"osd\";\n",
    "  const controlsVisible = uiLayer === \"osd\";\n  useEffect(() => { console.log(\"REPROUI \" + uiLayer); }, [uiLayer]);\n")
sub("android/app/src/main/java/com/fastshot/slitherproduction/flixplay/MainActivity.kt",
    "    super.onCreate(null)\n  }",
    "    super.onCreate(null)\n    window.decorView.viewTreeObserver.addOnGlobalFocusChangeListener { oldV, newV ->\n      android.util.Log.w(\"REPRONATIVE\", \"focus \" + (oldV?.contentDescription ?: oldV?.javaClass?.simpleName) + \" -> \" + (newV?.contentDescription ?: newV?.javaClass?.simpleName), Throwable())\n    }\n  }")
