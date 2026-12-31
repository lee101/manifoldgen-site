#!/usr/bin/env bash
# Only in-process and loopback fixtures. The wider suite may start databases,
# render media or invoke optional workers, even with go test -short.
set -euo pipefail
cd "$(dirname "$0")/../server"
export GOTOOLCHAIN=local GOWORK=off GOPROXY=off
export GOMAXPROCS=2 CUDA_VISIBLE_DEVICES=""
export HTTP_PROXY=http://127.0.0.1:1 HTTPS_PROXY=http://127.0.0.1:1 NO_PROXY=127.0.0.1,localhost

tests=(
  TestCPUAIContract
  TestNormalizeH3ImageRequestCapsNativeArea
  TestNormalizeH3ImageEditRequiresSource
  TestProxyOpenPathsGPTImageGenerationPinsModelAndBatch
  TestProxyOpenPathsImageEditUsesLogicalOpenPathsRoute
  TestProxyZImageBatchSerializesNativeRequests
  TestH3ExecutionBudgetScalesWithDuration
  TestH3FlexExecutionBudgetIsTight
  TestRunpodJobPolicyBoundsExecutionAndQueueTime
  TestDefaultRunpodPolicyOnlyAppliesToRunSubmissions
  TestRunpodSpendCapBlocksScaleUp
  TestCallH3RunpodSendsPolicyAndCancelHelperEscapes
  TestImageEditorUnauthenticatedReturns401Contract
  TestSubscriptionRequiredContract
  TestRouteScopeTable
  TestStudioSchemaMatchesGoTypes
  TestParseTimelineDocumentValidation
  TestTimelineFinalizeLayout
  TestTimelinePricing
)
pattern=$(IFS='|'; echo "${tests[*]}")
log=$(mktemp)
trap 'rm -f "$log"' EXIT
flags=(-mod=readonly -buildvcs=false -p=1 -short -count=1 -timeout=45s)
go test "${flags[@]}" -v -run "^($pattern)$" . | tee "$log"
# go test exits successfully when a selector no longer matches or is skipped.
for test in "${tests[@]}"; do
  grep -q "^--- PASS: $test " "$log" || { echo "$test did not run" >&2; exit 1; }
done
go test "${flags[@]}" ./third_party/runpodbroker
