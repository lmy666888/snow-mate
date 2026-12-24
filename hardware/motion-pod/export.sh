#!/usr/bin/env bash
# Runs KiCad's rules check and writes the netlist, SVG, PDF and BOM to
# .local/hardware. Needs KiCad 10.0.8; set KICAD_CLI if it is somewhere else.
set -euo pipefail
cd "$(dirname "$0")"
out=../../.local/hardware
mac=/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli
cli=${KICAD_CLI:-$(command -v kicad-cli || echo "$mac")}
mkdir -p "$out"
"$cli" version | tee "$out/version.txt"
for sheet in bench on-snow-concept; do
  "$cli" sch erc --severity-all --exit-code-violations -o "$out/$sheet.erc.txt" "$sheet.kicad_sch" ||
    { cat "$out/$sheet.erc.txt"; exit 1; }
  "$cli" sch export svg -o "$out" "$sheet.kicad_sch"
  "$cli" sch export pdf -o "$out/$sheet.pdf" "$sheet.kicad_sch"
  "$cli" sch export netlist --format kicadxml -o "$out/$sheet.net.xml" "$sheet.kicad_sch"
done
"$cli" sch export bom --fields 'Reference,Value,Manufacturer,MPN,QUANTITY,Description,Datasheet' \
  --labels 'Reference,Value,Manufacturer,MPN,Quantity,Description,Datasheet' \
  -o "$out/bom.csv" bench.kicad_sch
