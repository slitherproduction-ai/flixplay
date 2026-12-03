import sys, pathlib
v = sys.argv[1]
def sub(path, old, new):
    p = pathlib.Path(path); s = p.read_text()
    assert old in s, (path, old[:60]); p.write_text(s.replace(old, new, 1)); print("patched", path)
# Log de foco para o teste (só nesta build de CI).
sub("components/tv-focusable.tsx", "    if (Platform.isTV) {\n      recordCatalogNavigation();",
    "    console.log(\"REPROFOCUS \" + String((rest as { accessibilityLabel?: string }).accessibilityLabel ?? focusId ?? \"?\"));\n    if (Platform.isTV) {\n      recordCatalogNavigation();")
