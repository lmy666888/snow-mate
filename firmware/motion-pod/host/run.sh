#!/usr/bin/env bash
# Tests the portable firmware code and checks that the parser fixtures are
# exactly what this code produces. --update rewrites the fixtures.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
fixtures="$here/../../../tools/motion-log/tests/fixtures"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
core="$here/../lib/motion_core"
mkdir "$work/out"
# Contracted floating point would make the bytes depend on the CPU.
"${CXX:-c++}" -std=c++11 -O1 -Wall -Wextra -Werror -ffp-contract=off \
  -fsanitize=undefined -fno-sanitize-recover=all -I "$core" \
  "$here/host_test.cpp" "$core/log_format.cpp" -o "$work/host_test"
"$work/host_test" "$work/out"
if [[ "${1:-}" == "--update" ]]; then
  mkdir -p "$fixtures"
  cp "$work"/out/*.smb "$fixtures/"
  echo "fixtures updated"
else
  for file in "$work"/out/*.smb; do
    cmp "$file" "$fixtures/$(basename "$file")"
  done
  echo "fixtures match the firmware encoder"
fi
