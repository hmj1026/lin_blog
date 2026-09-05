#!/usr/bin/env bash
# 呼叫受 CRON_SECRET 保護的 maintenance endpoint；secret 僅放 Authorization header。
set -euo pipefail

: "${CRON_SECRET:?CRON_SECRET must be provided by a root-readable environment file}"
LIN_BLOG_BASE_URL="${LIN_BLOG_BASE_URL:-http://127.0.0.1:3100}"

curl --silent --show-error --fail-with-body \
  --max-time 30 \
  --request POST \
  --header "Authorization: Bearer ${CRON_SECRET}" \
  "${LIN_BLOG_BASE_URL%/}/api/cron/publish-scheduled"
