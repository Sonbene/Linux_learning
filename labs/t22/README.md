# T22 — semantic validation and marker
Run make check (C + Python synthetic directory). With device-tree-compiler
run make dt-check (read-only temp DTB files and fdtoverlay). The YAML is a
local teaching binding, not submitted upstream. Actual dt-schema validation:
with a compatible dtschema installation run dt-doc-validate edu,elm-marker.yaml,
dt-mk-schema -j edu,elm-marker.yaml > schema.json, compile both trees in a
private directory, and dt-validate -s schema.json -l edu,elm-marker each DTB.
Compare diagnostics, not merely exit codes. Root and vendor warnings may differ
from the targeted binding. For a real QEMU guest, export its original DTB using
the correct machine/config, merge guest-marker.dtso to a copy, boot only the
disposable guest with it, and run marker /sys/firmware/devicetree/base 42.
Never boot the standalone fixture; never write live sysfs. See the lesson.
