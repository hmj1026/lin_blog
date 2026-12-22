#!/usr/bin/env bash
# 掃描本機映像（issue #81 階段 3）。用法：bash scripts/scan-image.sh <映像參照>
# 匯出成 tar 交給掃描器，不需掛載 Docker socket。掃描器以 digest 固定，
# 更新時需一併更換版本與 digest（docker buildx imagetools inspect aquasec/trivy:<版本>）。
set -euo pipefail

image="${1:?用法：scan-image.sh <映像參照>}"
scanner="aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36"
work="$(mktemp -d)"

docker save "$image" -o "$work/image.tar"
docker run --rm -v "$work:/work" "$scanner" image \
  --input /work/image.tar --scanners vuln --severity HIGH,CRITICAL \
  --no-progress --format json --output /work/report.json

node "$(dirname "${BASH_SOURCE[0]}")/image-scan-report.mjs" "$work/report.json"
