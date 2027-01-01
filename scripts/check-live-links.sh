#!/usr/bin/env bash
set -euo pipefail

origin=${1%/}
failed=0
for path in / /tools; do
  # This host's blc reports broken URLs in JSON even when it exits zero.
  if ! timeout 420 blc "$origin$path" --depth 1 --max-pages 400 --workers 4 --timeout 10 --json |
    jq -se 'if length == 1 and (.[0] | .pages_crawled > 0 and .pages_crawled < 400 and .broken_links == [])
            then .[0] else error("Invalid or incomplete BLC report: " + tostring) end'; then
    echo "Incomplete crawl or broken links at $origin$path" >&2
    failed=1
  fi
done
exit "$failed"
