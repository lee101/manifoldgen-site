package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/valyala/fasthttp"
)

const maxGeneratedVideoBytes = 256 << 20

const (
	videoGenerationFailedMessage      = "video generation failed"
	videoGenerationUnavailableMessage = "video generation service is temporarily unavailable"
	videoGenerationTimedOutMessage    = "video generation timed out"
	videoGenerationCancelledMessage   = "generation cancelled by user"
)

const h3DownstreamMarkupPercent = int64(95)
const h3MinimumChargeMicros = int64(100_000) // $0.10; video should never cost less than an image.
const h3NativeFiveSecondBaseline = 15 * time.Minute
const h3RunpodQueueTimeoutDefault = 10 * time.Minute

var appNZVideoClient = &http.Client{Timeout: 30 * time.Second}
var localH3CogClient = &http.Client{Timeout: 2 * time.Second}
var activeCompletedVideoRepairs sync.Map

func h3LocalCogURL() string {
	return strings.TrimRight(strings.TrimSpace(os.Getenv("H3_LOCAL_COG_URL")), "/")
}

func isRunPodWorkersQuotaErr(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "workers quota") || strings.Contains(msg, "max workers across all endpoints")
}

type appNZH3Prediction struct {
	ID         string      `json:"id"`
	Status     string      `json:"status"`
	Output     interface{} `json:"output"`
	Error      string      `json:"error"`
	PredictMS  int64       `json:"predictMs"`
	CostMicros int64       `json:"costMicros"`
}

type appNZH3Envelope struct {
	Success    bool              `json:"success"`
	Prediction appNZH3Prediction `json:"prediction"`
	Error      string            `json:"error"`
}

var allowedVideoModels = map[string]bool{
	"auto-video":                                    true,
	"seedance-2.0-fast-text-to-video":               true,
	"seedance-2.0-text-to-video":                    true,
	"seedance-2.0-image-to-video":                   true,
	"seedance-2.0-fast-reference-to-video":          true,
	"seedance-2.0-reference-to-video":               true,
	"alibaba/happy-horse/image-to-video":            true,
	"ltx-video":                                     true,
	"ltx-2":                                         true,
	"ltx-2.3-image-to-video":                        true,
	"wan":                                           true,
	"seedance-2.5-text-to-video":                    true,
	"seedance-2.5-image-to-video":                   true,
	"seedance-2.5-reference-to-video":               true,
	"seedance-2.0-4k-text-to-video":                 true,
	"fal-ai/kling-video/v3/pro/text-to-video":       true,
	"fal-ai/kling-video/v3/pro/image-to-video":      true,
	"fal-ai/kling-video/v3/standard/text-to-video":  true,
	"fal-ai/kling-video/v3/standard/image-to-video": true,
	"fal-ai/kling-video/v2.6/pro/text-to-video":     true,
	"fal-ai/kling-video/v2.6/pro/image-to-video":    true,
	"kling-4.0-text-to-video":                       true,
	"kling-4.0-image-to-video":                      true,
	"kling-4.0-reference-to-video":                  true,
	"kling-4.0-video-edit":                          true,
	"p-video":                                       true,
	"p-video-edit":                                  true,
	"fal-ai/veo3.1":                                 true,
	"fal-ai/veo3.1/image-to-video":                  true,
	"fal-ai/veo3.1/fast":                            true,
	"fal-ai/veo3.1/fast/image-to-video":             true,
	"minimax/h3-max/text-to-video":                  true,
	"minimax/h3-max/image-to-video":                 true,
	"ra2v":                                          true,
}

var imageRequiredVideoModels = map[string]bool{
	"seedance-2.0-image-to-video":                   true,
	"alibaba/happy-horse/image-to-video":            true,
	"ltx-2.3-image-to-video":                        true,
	"seedance-2.5-image-to-video":                   true,
	"fal-ai/kling-video/v3/pro/image-to-video":      true,
	"fal-ai/kling-video/v3/standard/image-to-video": true,
	"fal-ai/kling-video/v2.6/pro/image-to-video":    true,
	"kling-4.0-image-to-video":                      true,
	"fal-ai/veo3.1/image-to-video":                  true,
	"fal-ai/veo3.1/fast/image-to-video":             true,
	"minimax/h3-max/image-to-video":                 true,
}

var referenceRequiredVideoModels = map[string]bool{
	"seedance-2.0-fast-reference-to-video": true,
	"seedance-2.0-reference-to-video":      true,
	"seedance-2.5-reference-to-video":      true,
	"kling-4.0-reference-to-video":         true,
}

// upstreamVideoModel sends Seedance 2.5 straight to BytePlus ModelArk through
// OpenPaths (seedream provider), which bills well below the fal rate; the
// public model ids and prices are unchanged.
func upstreamVideoModel(model string) string {
	switch model {
	case "seedance-2.5-text-to-video", "seedance-2.5-image-to-video", "seedance-2.5-reference-to-video":
		return "seedream/seedance-2.5"
	}
	return model
}

type openPathsVideoResponse struct {
	ID               string `json:"id,omitempty"`
	Status           string `json:"status,omitempty"`
	VideoURL         string `json:"video_url,omitempty"`
	OriginalVideoURL string `json:"original_video_url,omitempty"`
	OutputFormat     string `json:"output_format,omitempty"`
}

func normalizeVideoModel(model string) string {
	model = strings.TrimSpace(strings.ToLower(model))
	if model == "" {
		return "auto-video"
	}
	return model
}

func falLTXFallbackEligible(model string) bool {
	switch normalizeVideoModel(model) {
	case "ltx-2.3-image-to-video", "ltx-2", "ltx-video":
		return true
	default:
		return false
	}
}

func proxyOpenPathsVideo(req ServiceUsageRequest) ([]byte, error) {
	model := normalizeVideoModel(req.Model)
	if !allowedVideoModels[model] {
		return nil, fmt.Errorf("unsupported video model %q", model)
	}
	if strings.TrimSpace(req.Prompt) == "" {
		return nil, fmt.Errorf("video prompt is required")
	}
	if imageRequiredVideoModels[model] && strings.TrimSpace(req.ImageURL) == "" {
		return nil, fmt.Errorf("%s requires image_url", model)
	}
	if referenceRequiredVideoModels[model] && len(req.ReferenceImageURLs) == 0 && len(req.ReferenceVideoURLs) == 0 {
		return nil, fmt.Errorf("%s requires reference_image_urls or reference_video_urls", model)
	}
	if isKling4Model(model) {
		if err := validateKling4Request(model, req); err != nil {
			return nil, err
		}
	}
	if isPrunaVideoModel(model) {
		if err := validatePrunaRequest(model, req); err != nil {
			return nil, err
		}
	}
	// Keep the studio usable on existing ManifoldGen installs while the OpenPaths
	// service key is being provisioned. The configured FAL LTX backend supports
	// both text-to-video and image-to-video; OpenPaths becomes the preferred path
	// (and unlocks every model above) as soon as OPENPATHS_API_KEY is present.
	if openPathsAPIKey == "" {
		if isKling4Model(model) || isPrunaVideoModel(model) {
			return nil, fmt.Errorf("%s requires OPENPATHS_API_KEY", model)
		}
		return proxyFallbackFalVideo(req)
	}

	duration := req.Duration
	if isFalH3MaxModel(model) {
		if duration < 5 {
			duration = 5
		} else if duration > 15 {
			duration = 15
		}
	} else if isKling4Model(model) {
		duration = kling4Duration(duration)
	} else if isPrunaVideoModel(model) {
		duration = prunaDuration(model, duration)
	} else if duration <= 0 || duration > 10 {
		duration = 5
	}
	aspect := strings.TrimSpace(req.AspectRatio)
	if aspect == "" {
		aspect = "16:9"
	}
	outputFormat := strings.TrimSpace(req.OutputFormat)
	if outputFormat == "" || outputFormat == "mp4-h264" {
		outputFormat = "mp4"
	}
	payload := map[string]interface{}{
		"model":         upstreamVideoModel(model),
		"prompt":        strings.TrimSpace(req.Prompt),
		"duration":      duration,
		"aspect_ratio":  aspect,
		"output_format": outputFormat,
	}
	if req.ImageURL != "" {
		payload["image_url"] = strings.TrimSpace(req.ImageURL)
	}
	if req.LastFrame != "" {
		payload["end_image_url"] = strings.TrimSpace(req.LastFrame)
	}
	if req.VideoURL != "" {
		payload["video_url"] = strings.TrimSpace(req.VideoURL)
	}
	if len(req.ReferenceImageURLs) > 0 {
		payload["image_urls"] = req.ReferenceImageURLs
	}
	if len(req.ReferenceVideoURLs) > 0 {
		payload["video_urls"] = req.ReferenceVideoURLs
	}
	if len(req.ReferenceAudioURLs) > 0 {
		payload["audio_urls"] = req.ReferenceAudioURLs
	}
	if isKling4Model(model) {
		payload["resolution"] = kling4Resolution(req.Resolution)
	} else if isPrunaVideoModel(model) {
		payload["resolution"] = prunaResolution(req.Resolution)
	} else if req.Resolution != "" {
		payload["resolution"] = strings.ToLower(strings.TrimSpace(req.Resolution))
	}
	if req.NegativePrompt != "" {
		payload["negative_prompt"] = strings.TrimSpace(req.NegativePrompt)
	}
	if req.Seed != 0 {
		payload["seed"] = req.Seed
	}
	if req.NumFrames > 0 {
		payload["num_frames"] = req.NumFrames
	}
	if req.FramesPerSecond > 0 {
		payload["frames_per_second"] = req.FramesPerSecond
	}
	if req.NumSteps > 0 {
		payload["num_inference_steps"] = req.NumSteps
	}
	if req.Guidance > 0 {
		payload["guidance_scale"] = req.Guidance
	}
	if req.IncludeAudio != nil {
		payload["generate_audio"] = *req.IncludeAudio
	}
	body, _ := json.Marshal(payload)
	result, status, err := callOpenPathsVideo(http.MethodPost, openPathsBaseURL+"/v1/videos/generations", body)
	if err != nil {
		if falAPIKey != "" && falLTXFallbackEligible(model) {
			log.Printf("[video] OpenPaths %s failed: %v; falling back to FAL LTX", model, err)
			return proxyFallbackFalVideo(req)
		}
		return nil, err
	}
	if status != http.StatusAccepted {
		return result, nil
	}

	var queued openPathsVideoResponse
	if err := json.Unmarshal(result, &queued); err != nil || queued.ID == "" {
		return nil, fmt.Errorf("OpenPaths returned an invalid queued video response")
	}
	if queued.Status == "" {
		queued.Status = "queued"
	}
	return json.Marshal(queued)
}

type activeVideoJobControl struct {
	ctx    context.Context
	cancel context.CancelFunc
}

var activeVideoJobs sync.Map

func activeVideoJobContext(jobID string) context.Context {
	if value, ok := activeVideoJobs.Load(jobID); ok {
		if control, valid := value.(*activeVideoJobControl); valid {
			return control.ctx
		}
	}
	return context.Background()
}

func cancelActiveVideoJob(jobID string) {
	if value, ok := activeVideoJobs.Load(jobID); ok {
		if control, valid := value.(*activeVideoJobControl); valid {
			control.cancel()
		}
	}
}

func videoJobCancellationRequested(jobID string) bool {
	select {
	case <-activeVideoJobContext(jobID).Done():
		return true
	default:
		return false
	}
}

func videoJobWasCancelled(jobID string) bool {
	if videoJobCancellationRequested(jobID) {
		return true
	}
	job, err := dbConn.GetVideoJobInternal(jobID)
	if err != nil {
		return false
	}
	status := strings.ToLower(strings.TrimSpace(job.Status))
	return status == "cancelled" || status == "canceled"
}

// videoStatusPollInterval paces in-progress status polls. Completion is seen
// half an interval late on average, and status calls are free.
const videoStatusPollInterval = time.Second

func waitForVideoJob(jobID string, delay time.Duration) bool {
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-activeVideoJobContext(jobID).Done():
		return false
	case <-timer.C:
		return true
	}
}

func isPendingVideoStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "", "queued", "pending", "processing", "running", "accepted":
		return true
	default:
		return false
	}
}

func appNZVideoConfig() (string, string) {
	baseURL := strings.TrimRight(strings.TrimSpace(os.Getenv("APPNZ_BASE_URL")), "/")
	if baseURL == "" {
		baseURL = "https://app.nz"
	}
	return baseURL, strings.TrimSpace(os.Getenv("APPNZ_API_KEY"))
}

func callAppNZH3(method, path string, payload interface{}) (*appNZH3Envelope, int, error) {
	baseURL, key := appNZVideoConfig()
	if key == "" {
		return nil, 0, fmt.Errorf("APPNZ_API_KEY is not configured")
	}
	var body io.Reader
	if payload != nil {
		encoded, err := json.Marshal(payload)
		if err != nil {
			return nil, 0, err
		}
		body = bytes.NewReader(encoded)
	}
	req, err := http.NewRequest(method, baseURL+path, body)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	resp, err := appNZVideoClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, resp.StatusCode, err
	}
	var envelope appNZH3Envelope
	if err := json.Unmarshal(data, &envelope); err != nil {
		return nil, resp.StatusCode, fmt.Errorf("video service returned an invalid response")
	}
	if resp.StatusCode >= 300 {
		message := strings.TrimSpace(envelope.Error)
		if message == "" {
			message = http.StatusText(resp.StatusCode)
		}
		return &envelope, resp.StatusCode, fmt.Errorf("%s", message)
	}
	return &envelope, resp.StatusCode, nil
}

func normalizeH3VideoRequest(req *ServiceUsageRequest) error {
	req.Prompt = strings.TrimSpace(req.Prompt)
	if req.Prompt == "" {
		return fmt.Errorf("prompt is required")
	}
	if len(req.Keyframes) > 8 {
		return fmt.Errorf("keyframes must contain at most 8 images")
	}
	keyframes := make([]string, 0, len(req.Keyframes))
	for _, frame := range req.Keyframes {
		frame = strings.TrimSpace(frame)
		if frame == "" {
			return fmt.Errorf("keyframes cannot contain empty URLs")
		}
		keyframes = append(keyframes, frame)
	}
	req.Keyframes = keyframes
	if len(req.Keyframes) > 0 {
		req.FirstFrame = req.Keyframes[0]
		if len(req.Keyframes) > 1 {
			req.LastFrame = req.Keyframes[len(req.Keyframes)-1]
		}
	}
	if req.FirstFrame == "" {
		req.FirstFrame = strings.TrimSpace(req.ImageURL)
	}
	if len(req.Keyframes) > 1 && req.AudioURL != "" {
		return fmt.Errorf("multiple keyframes cannot be combined with audio_url")
	}
	if len(req.Keyframes) > 1 && req.Loop {
		return fmt.Errorf("multiple keyframes cannot be combined with loop")
	}
	if req.AudioURL != "" && req.FirstFrame == "" {
		return fmt.Errorf("audio_url requires first_frame or image_url")
	}
	if req.Loop && req.FirstFrame == "" {
		return fmt.Errorf("loop requires first_frame or image_url")
	}
	if req.Loop && strings.TrimSpace(req.LastFrame) != "" {
		return fmt.Errorf("loop cannot be combined with last_frame; the first frame is reused automatically")
	}
	if req.AspectRatio == "" {
		req.AspectRatio = "16:9"
	}
	if !videoStringIn(req.AspectRatio, "16:9", "9:16", "1:1", "4:3", "3:4", "21:9") {
		return fmt.Errorf("unsupported aspect_ratio")
	}
	if req.Size == "" {
		req.Size = "balanced"
	}
	if !videoStringIn(req.Size, "preview", "balanced", "native", "hd", "uhd", "audio") {
		return fmt.Errorf("unsupported size")
	}
	if req.Duration == 0 {
		req.Duration = 5
	}
	maxDuration := 15
	if req.Size == "audio" {
		maxDuration = 45
	} else {
		// Picture >15s auto-chains ~5s segments with 1s overlap on the H3 worker.
		maxDuration = 60
	}
	if req.Duration < 4 || req.Duration > maxDuration {
		return fmt.Errorf("duration must be between 4 and %d seconds for size=%s", maxDuration, req.Size)
	}
	if len(req.Keyframes) > 2 && req.Duration > 15 {
		return fmt.Errorf("ordered keyframe duration must be between 4 and 15 seconds per transition")
	}
	if req.Size == "audio" && (req.FirstFrame != "" || req.LastFrame != "" || req.Loop) {
		return fmt.Errorf("size=audio is text-to-audio/video only; omit first_frame, last_frame, and loop")
	}
	if req.NumSteps == 0 {
		req.NumSteps = 20
	}
	if req.NumSteps < 8 || req.NumSteps > 30 {
		return fmt.Errorf("num_steps must be between 8 and 30")
	}
	if req.Quant == "" {
		// Keep the experimental w4a8 path opt-in until its visual quality is consistent.
		req.Quant = "int8_convrot"
	}
	if !videoStringIn(req.Quant, "int8_convrot", "w4a8") {
		return fmt.Errorf("unsupported quant")
	}
	if req.OutputFormat == "" {
		req.OutputFormat = "webm-av1"
	}
	if !videoStringIn(req.OutputFormat, "webm-av1", "mp4-h264") {
		return fmt.Errorf("unsupported output_format")
	}
	if req.EncodeQuality == 0 {
		req.EncodeQuality = 26
	}
	if req.EncodeQuality < 16 || req.EncodeQuality > 45 {
		return fmt.Errorf("encode_quality must be between 16 and 45")
	}
	return nil
}

func videoStringIn(value string, choices ...string) bool {
	for _, choice := range choices {
		if value == choice {
			return true
		}
	}
	return false
}

func appNZH3Input(req ServiceUsageRequest) map[string]interface{} {
	input := map[string]interface{}{
		"prompt": h3RenderPrompt(req), "aspect_ratio": req.AspectRatio, "size": req.Size,
		"duration": req.Duration, "steps": req.NumSteps, "loop": req.Loop,
		"output_codec": req.OutputFormat, "encode_quality": req.EncodeQuality,
		"quant": req.Quant,
	}
	if req.FirstFrame != "" {
		input["first_frame"] = req.FirstFrame
	}
	if req.LastFrame != "" {
		input["last_frame"] = req.LastFrame
	}
	if len(req.Keyframes) > 2 {
		input["keyframes"] = req.Keyframes
	}
	if req.AudioURL != "" {
		input["audio"] = req.AudioURL
	}
	if req.Seed != 0 {
		input["seed"] = req.Seed
	}
	structured, audio := true, true
	if req.Structured != nil {
		structured = *req.Structured
	}
	if req.IncludeAudio != nil {
		audio = *req.IncludeAudio
	}
	input["structured_prompt"] = structured
	input["include_audio"] = audio
	if req.LatentUpscale != nil {
		input["latent_upscale"] = *req.LatentUpscale
	}
	return input
}

func handleSFXGeneration(ctx *fasthttp.RequestCtx, req ServiceUsageRequest, user *User) {
	req.Service = "sfx_generation"
	req.Kind = "sfx"
	req.Size = "audio"
	handleH3VideoService(ctx, req, user)
}

func h3JobService(req ServiceUsageRequest) string {
	if req.Service == "sfx_generation" || req.Size == "audio" {
		return "sfx_generation"
	}
	return "h3_video"
}

func h3PublicRequestService(req ServiceUsageRequest) string {
	if h3JobService(req) == "sfx_generation" {
		return "sfx"
	}
	return "video"
}

func h3StatusURL(req ServiceUsageRequest, jobID string) string {
	if h3JobService(req) == "sfx_generation" {
		return "/api/audio-jobs/" + jobID
	}
	return "/api/video-jobs/" + jobID
}

func handleH3VideoService(ctx *fasthttp.RequestCtx, req ServiceUsageRequest, user *User) {
	if req.MusicVideo {
		handleMusicVideoService(ctx, req, user)
		return
	}
	if err := normalizeH3VideoRequest(&req); err != nil {
		jsonError(ctx, http.StatusBadRequest, err.Error())
		return
	}
	route := h3RouteForRequest(req)
	if route.Variant == h3FlexVariant {
		if err := prepareH3FlexRequest(&req); err != nil {
			jsonError(ctx, http.StatusBadRequest, err.Error())
			return
		}
	} else if req.Size == "hd" || req.Size == "uhd" {
		jsonError(ctx, http.StatusBadRequest, "1080p and 1440p video are not available for this request")
		return
	}
	req.H3Lane = route.Variant
	if route.Variant == h3NormalVariant && h3FalCanHandle(req) {
		if rejectCreditsBelowEstimate(ctx, user, math.Ceil(h3FalProviderCost(req)*h3FalMarkup*100)/100, 1) {
			return
		}
		log.Printf("[h3] selected fal H3 Max mode=%s prompt_bytes=%d", h3FalMode(req), len(req.Prompt))
		handleFalH3MaxService(ctx, req, user)
		return
	}
	if route.RunpodEndpointID != "" || route.CogURL != "" {
		estimatedUSD, _, _ := h3Estimate(req)
		if rejectCreditsBelowEstimate(ctx, user, estimatedUSD, meteredPreflightShare) {
			return
		}
	}
	if route.RunpodEndpointID != "" {
		logH3Route(req.Prompt, route)
		handleRunpodH3VideoService(ctx, req, user, route)
		return
	}
	if route.CogURL != "" {
		logH3Route(req.Prompt, route)
		handleLocalH3VideoService(ctx, req, user, route)
		return
	}
	input := appNZH3Input(req)
	estimatedUSD, estimatedCredits, estimatedSeconds := h3Estimate(req)
	envelope, upstreamStatus, err := callAppNZH3(http.MethodPost, "/api/cogs/run", map[string]interface{}{
		"template": "minimax-h3", "name": "minimax-h3-shared", "input": input,
	})
	if err != nil {
		if isRunPodWorkersQuotaErr(err) && h3LocalCogURL() == "" {
			jsonError(ctx, http.StatusServiceUnavailable, "video capacity is temporarily unavailable")
			return
		}
		status := http.StatusBadGateway
		if upstreamStatus == 0 {
			status = http.StatusServiceUnavailable
		} else if upstreamStatus >= 400 && upstreamStatus < 500 {
			status = upstreamStatus
		}
		log.Printf("[video] shared generation submission failed: %v", err)
		jsonError(ctx, status, videoGenerationUnavailableMessage)
		return
	}
	if envelope.Prediction.ID == "" {
		jsonError(ctx, http.StatusBadGateway, "video service did not return a job")
		return
	}
	job, err := dbConn.CreateVideoJobForService(user.ID, envelope.Prediction.ID, h3JobService(req), req.Prompt)
	if err != nil {
		log.Printf("[video] persist submitted generation job failed: %v", err)
		jsonError(ctx, http.StatusInternalServerError, "failed to create video job")
		return
	}
	persisted := persistH3Request(req, input)
	if err := dbConn.UpdateVideoJob(job.ID, "queued", persisted, ""); err != nil {
		jsonError(ctx, http.StatusInternalServerError, "failed to persist generation input")
		return
	}
	launchVideoJob(job.ID)
	jsonResponse(ctx, http.StatusAccepted, map[string]interface{}{
		"service":      h3PublicRequestService(req),
		"result":       map[string]interface{}{"job_id": job.ID, "status": job.Status, "status_url": h3StatusURL(req, job.ID)},
		"credits_used": 0, "settlement": "final price based on generation",
		"estimated_cost_usd": estimatedUSD, "estimated_credits": estimatedCredits,
		"estimated_generation_seconds": estimatedSeconds,
	})
}

func h3RunpodAPIKey() string {
	return strings.TrimSpace(getEnv("H3_RUNPOD_API_KEY", os.Getenv("RUNPOD_API_KEY")))
}

func h3RunpodBaseURL() string {
	return strings.TrimRight(getEnv("H3_RUNPOD_BASE_URL", "https://api.runpod.ai/v2"), "/")
}

func h3RunpodQueueTimeout() time.Duration {
	if configured := strings.TrimSpace(os.Getenv("H3_RUNPOD_QUEUE_TIMEOUT")); configured != "" {
		if parsed, err := time.ParseDuration(configured); err == nil && parsed > 0 {
			return parsed
		}
	}
	return h3RunpodQueueTimeoutDefault
}

type h3RunpodQueuedJob struct {
	ID     string `json:"id"`
	Status string `json:"status"`
	Error  string `json:"error"`
}

func callH3Runpod(endpointID, suffix string, method string, input interface{}, output interface{}) (int, error) {
	key := h3RunpodAPIKey()
	if key == "" {
		return 0, fmt.Errorf("H3_RUNPOD_API_KEY is not configured")
	}
	if err := runpodArchiveBlocks(method, endpointID); err != nil {
		return http.StatusServiceUnavailable, err
	}
	var body io.Reader
	if input != nil {
		encoded, err := json.Marshal(withDefaultRunpodPolicy(method, suffix, input))
		if err != nil {
			return 0, err
		}
		body = bytes.NewReader(encoded)
	}
	req, err := http.NewRequest(method, h3RunpodBaseURL()+"/"+url.PathEscape(endpointID)+suffix, body)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	response, err := appNZVideoClient.Do(req)
	if err != nil {
		return 0, err
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, maxGeneratedVideoBytes+(4<<20)))
	if err != nil {
		return response.StatusCode, err
	}
	if response.StatusCode >= 300 {
		return response.StatusCode, fmt.Errorf("RunPod H3 returned %d: %s", response.StatusCode, tailOutput(data))
	}
	if output != nil && json.Unmarshal(data, output) != nil {
		return response.StatusCode, fmt.Errorf("RunPod H3 returned invalid JSON")
	}
	return response.StatusCode, nil
}

func handleRunpodH3VideoService(ctx *fasthttp.RequestCtx, req ServiceUsageRequest, user *User, route h3WorkerRoute) {
	input := appNZH3Input(req)
	if err := prepareH3RunpodOutputTarget(input, user.ID); err != nil {
		log.Printf("[video] prepare hosted output upload failed: %v", err)
		jsonError(ctx, http.StatusServiceUnavailable, videoGenerationUnavailableMessage)
		return
	}
	var queued h3RunpodQueuedJob
	status, err := submitScaledH3RunpodJob(route, input, &queued)
	if err != nil {
		code := http.StatusBadGateway
		if status == 0 {
			code = http.StatusServiceUnavailable
		}
		log.Printf("[video] hosted generation submission failed: %v", err)
		jsonError(ctx, code, videoGenerationUnavailableMessage)
		return
	}
	if queued.ID == "" {
		log.Printf("[video] hosted generation submission returned no job ID")
		jsonError(ctx, http.StatusBadGateway, "video service did not return a job")
		return
	}
	scheduleH3ScaleToZero(route.RunpodEndpointID)
	job, err := dbConn.CreateVideoJobForService(user.ID, "runpod:"+route.RunpodEndpointID+":"+queued.ID, h3JobService(req), req.Prompt)
	if err != nil {
		log.Printf("[video] persist hosted generation job failed: %v", err)
		runpodCancelBestEffort(route.RunpodEndpointID, queued.ID)
		jsonError(ctx, http.StatusInternalServerError, "failed to create video job")
		return
	}
	// Persist the normalized request so a queue-starved RunPod job can be moved
	// to the local worker without changing the user's requested settings.
	input["_h3_variant"] = route.Variant
	persisted := persistH3Request(req, input)
	if err := dbConn.UpdateVideoJob(job.ID, "queued", persisted, ""); err != nil {
		log.Printf("[video] persist generation input failed job=%s: %v", job.ID, err)
		runpodCancelBestEffort(route.RunpodEndpointID, queued.ID)
		_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
		jsonError(ctx, http.StatusInternalServerError, "failed to create video job")
		return
	}
	markAdultVideoJob(job.ID, route.Variant)
	estimatedUSD, estimatedCredits, estimatedSeconds := h3Estimate(req)
	launchVideoJob(job.ID)
	jsonResponse(ctx, http.StatusAccepted, map[string]interface{}{
		"service":      h3PublicRequestService(req),
		"result":       map[string]interface{}{"job_id": job.ID, "status": "queued", "status_url": h3StatusURL(req, job.ID)},
		"credits_used": 0, "settlement": "final price based on generation",
		"estimated_cost_usd": estimatedUSD, "estimated_credits": estimatedCredits,
		"estimated_generation_seconds": estimatedSeconds,
	})
}

func handleLocalH3VideoService(ctx *fasthttp.RequestCtx, req ServiceUsageRequest, user *User, route h3WorkerRoute) {
	input := appNZH3Input(req)
	// These keys are persisted for the internal worker only and removed before
	// the request reaches Cog. They must never be controllable by a client.
	input["_h3_cog_url"] = route.CogURL
	input["_h3_variant"] = route.Variant
	payload := persistH3Request(req, input)
	job, err := dbConn.CreateVideoJobForService(user.ID, "local:sync", h3JobService(req), req.Prompt)
	if err != nil {
		log.Printf("[video] persist local generation job failed: %v", err)
		jsonError(ctx, http.StatusInternalServerError, "failed to create video job")
		return
	}
	if err := dbConn.UpdateVideoJob(job.ID, "queued", payload, ""); err != nil {
		log.Printf("[video] persist local generation input failed job=%s: %v", job.ID, err)
		jsonError(ctx, http.StatusInternalServerError, "failed to create video job")
		return
	}
	markAdultVideoJob(job.ID, route.Variant)
	estimatedUSD, estimatedCredits, estimatedSeconds := h3Estimate(req)
	launchVideoJob(job.ID)
	jsonResponse(ctx, http.StatusAccepted, map[string]interface{}{
		"service": h3PublicRequestService(req),
		"result": map[string]interface{}{
			"job_id": job.ID, "status": "queued", "status_url": h3StatusURL(req, job.ID),
		},
		"credits_used": 0, "settlement": "final price based on generation",
		"estimated_cost_usd": estimatedUSD, "estimated_credits": estimatedCredits,
		"estimated_generation_seconds": estimatedSeconds,
	})
}

func prepareGeneratedVideoResult(req ServiceUsageRequest, user *User, result []byte) ([]byte, error) {
	if req.Service != "video_generate" || user == nil {
		return result, nil
	}
	var queued openPathsVideoResponse
	if err := json.Unmarshal(result, &queued); err != nil || queued.ID == "" || queued.VideoURL != "" || !isPendingVideoStatus(queued.Status) {
		return result, nil
	}
	job, err := dbConn.CreateVideoJob(user.ID, queued.ID, req.Prompt)
	if err != nil {
		return nil, err
	}
	launchVideoJob(job.ID)
	return json.Marshal(map[string]interface{}{
		"job_id":     job.ID,
		"status":     job.Status,
		"status_url": "/api/video-jobs/" + job.ID,
	})
}

func launchVideoJob(jobID string) {
	ctx, cancel := context.WithCancel(context.Background())
	control := &activeVideoJobControl{ctx: ctx, cancel: cancel}
	if _, loaded := activeVideoJobs.LoadOrStore(jobID, control); loaded {
		cancel()
		return
	}
	go func() {
		defer func() {
			cancel()
			activeVideoJobs.Delete(jobID)
		}()
		processVideoJob(jobID)
	}()
}

var setVideoJobNSFW = func(jobID string, nsfw bool) error {
	if dbConn == nil {
		return errDatabaseUnavailable
	}
	return dbConn.SetVideoJobNSFW(jobID, nsfw)
}

func markAdultVideoJob(jobID, variant string) {
	if jobID == "" || !h3IsAdultVariant(variant) {
		return
	}
	if err := setVideoJobNSFW(jobID, true); err != nil {
		log.Printf("[video] mark nsfw failed job=%s: %v", jobID, err)
	}
}

func indexCompletedVideo(job *VideoJob, result []byte) {
	if videoSearch == nil || job == nil || strings.TrimSpace(job.Prompt) == "" {
		return
	}
	indexVideoPrompt(job, extractVideoURLFromResultJSON(string(result)))
}

func processVideoJob(jobID string) {
	job, err := dbConn.GetVideoJobInternal(jobID)
	if err != nil || job.Status == "completed" || job.Status == "failed" || job.Status == "payment_required" || job.Status == "cancelled" || job.Status == "canceled" {
		return
	}
	if job.Service == "h3_video" || job.Service == "sfx_generation" {
		processH3VideoJob(job)
		return
	}
	if job.Service == "h3_image" || job.Service == "h3_image_edit" {
		processRunpodH3ImageJob(job)
		return
	}
	if job.Service == "anima" {
		processAnimaJob(job)
		return
	}
	if isAnimeControlService(job.Service) {
		processAnimeControlJob(job)
		return
	}
	if job.Service == "music_generation" {
		processMusic3Job(job)
		return
	}
	if job.Service == voiceEnhancerService || job.Service == lyricMusicService {
		processVoiceEnhancerJob(job)
		return
	}
	if job.Service == musicRestyleService {
		processMusicRestyleJob(job)
		return
	}
	if job.Service == "music_video" {
		processMusicVideoJob(job)
		return
	}
	if job.Service == lofiLoopService {
		processLofiLoopJob(job)
		return
	}
	if isProdkitService(job.Service) {
		processProdkitJob(job)
		return
	}
	if job.Service == dramatizeServiceName {
		processVideoDramatizeJob(job)
		return
	}
	if job.Service == "video_restyle" {
		processVideoRestyleJob(job)
		return
	}
	if job.Service == characterSwapService {
		processCharacterSwapJob(job)
		return
	}
	if job.Service == referenceVideoService {
		processReferenceVideoJob(job)
		return
	}
	if job.Service == orbitVideoService {
		processOrbitVideoJob(job)
		return
	}
	if job.Service == flux3MaxVideoService {
		processFlux3MaxVideoJob(job)
		return
	}
	if job.Service == "character_animation" {
		processCharacterAnimationJob(job)
		return
	}
	if job.Service == "video_background_removal" {
		processVideoBackgroundRemovalJob(job)
		return
	}
	if job.Service == "studio_extend" {
		processStudioExtendJob(job)
		return
	}
	if job.Service == "studio_upscale" {
		processStudioUpscaleJob(job)
		return
	}
	user, err := dbConn.GetUserByID(job.UserID)
	if err != nil {
		_ = dbConn.UpdateVideoJob(jobID, "failed", nil, "video job owner no longer exists")
		return
	}
	_ = dbConn.UpdateVideoJob(jobID, "processing", nil, "")

	deadline := time.Now().Add(30 * time.Minute)
	consecutiveErrors := 0
	for time.Now().Before(deadline) {
		if videoJobCancellationRequested(jobID) {
			return
		}
		polled, pollStatus, pollErr := callOpenPathsVideo(
			http.MethodGet,
			openPathsBaseURL+"/v1/videos/generations/"+url.PathEscape(job.ProviderJobID),
			nil,
		)
		if pollErr != nil {
			consecutiveErrors++
			if consecutiveErrors >= 5 {
				_ = dbConn.UpdateVideoJob(jobID, "failed", nil, "provider status unavailable: "+pollErr.Error())
				return
			}
			if !waitForVideoJob(jobID, 2*time.Second) {
				return
			}
			continue
		}
		consecutiveErrors = 0
		var state openPathsVideoResponse
		_ = json.Unmarshal(polled, &state)
		if pollStatus == http.StatusAccepted || (state.Status != "" && isPendingVideoStatus(state.Status)) {
			if !waitForVideoJob(jobID, 2*time.Second) {
				return
			}
			continue
		}
		if strings.EqualFold(state.Status, "failed") || strings.EqualFold(state.Status, "error") || strings.EqualFold(state.Status, "cancelled") {
			_ = dbConn.UpdateVideoJob(jobID, "failed", polled, "video provider reported "+state.Status)
			return
		}

		optimized := optimizeGeneratedVideo(ServiceUsageRequest{Service: "video_generate"}, user, polled)
		if err := dbConn.UpdateVideoJob(jobID, "completed", optimized, ""); err != nil {
			log.Printf("persist completed video job %s: %v", jobID, err)
		} else {
			indexCompletedVideo(job, optimized)
		}
		return
	}
	_ = dbConn.UpdateVideoJob(jobID, "failed", nil, "video provider did not finish within 30 minutes")
}

func h3DownstreamMicros(providerMicros int64) int64 {
	if providerMicros <= 0 {
		return 0
	}
	charged := (providerMicros*(100+h3DownstreamMarkupPercent) + 99) / 100
	if charged < h3MinimumChargeMicros {
		return h3MinimumChargeMicros
	}
	return charged
}

// h3Estimate turns the worker's measured native baseline into a customer-facing
// estimate. Final settlement still uses the provider's actual metered cost.
func h3Estimate(req ServiceUsageRequest) (float64, float64, float64) {
	duration := req.Duration
	if duration <= 0 {
		duration = 5
	}
	steps := req.NumSteps
	if steps <= 0 {
		steps = 20
	}
	sizeFactor := 0.7
	switch req.Size {
	case "preview":
		sizeFactor = 0.45
	case "native":
		sizeFactor = 1
	case "audio":
		sizeFactor = 0.5
	}
	predictSeconds := h3NativeFiveSecondBaseline.Seconds() * (float64(duration) / 5) * (float64(steps) / 20) * sizeFactor
	if req.H3Lane == h3FlexVariant {
		predictSeconds = h3FlexPredictSeconds(req)
	}
	providerMicros := int64(math.Ceil(servicePricesUSD["h3_video"] * predictSeconds / 3600 * 1_000_000))
	chargedUSD := math.Ceil(float64(h3DownstreamMicros(providerMicros))/10_000) / 100
	if req.H3Lane == h3FlexVariant {
		if listUSD, ok := h3FlexListPriceUSD(req); ok {
			chargedUSD = listUSD
		}
	}
	creditPrice := getCUTEPriceUSD()
	estimatedCredits := 0.0
	if creditPrice > 0 {
		estimatedCredits = math.Ceil(chargedUSD / creditPrice)
	}
	return chargedUSD, estimatedCredits, predictSeconds
}

func h3Result(pred appNZH3Prediction) map[string]interface{} {
	var result map[string]interface{}
	switch output := pred.Output.(type) {
	case map[string]interface{}:
		result = output
	case string:
		result = map[string]interface{}{"video_url": output}
	default:
		result = map[string]interface{}{"output": output}
	}
	// Cog / serverless often expose the media as `url` (including data: URLs).
	if _, ok := result["video_url"].(string); !ok {
		if u, ok := result["url"].(string); ok && u != "" {
			result["video_url"] = u
		}
	}
	providerUSD := float64(pred.CostMicros) / 1_000_000
	chargedUSD := float64(h3DownstreamMicros(pred.CostMicros)) / 1_000_000
	result["provider"] = "manifoldgen"
	result["provider_cost_usd"] = providerUSD
	result["charged_usd"] = chargedUSD
	return result
}

// h3AudioJob reports whether a Studio sound request is being fulfilled through
// the H3 worker. It is still represented as an h3_video job for provider
// polling and settlement, but it is an audio asset in Studio—not a Gallery
// video. Keep its initial request marker until the job is settled so every H3
// backend can make the same indexing decision.
func h3AudioJob(job *VideoJob) bool {
	if job == nil {
		return false
	}
	if job.Service == "sfx_generation" || job.Service == "music_generation" {
		return true
	}
	if job.Service != "h3_video" || len(job.Result) == 0 {
		return false
	}
	var stored struct {
		Size    string `json:"size"`
		Request struct {
			Size string `json:"size"`
		} `json:"_h3_request"`
	}
	if err := json.Unmarshal(job.Result, &stored); err != nil {
		return false
	}
	return stored.Size == "audio" || stored.Request.Size == "audio"
}

func h3AudioDuration(job *VideoJob) int {
	if job == nil || len(job.Result) == 0 {
		return 0
	}
	var stored struct {
		Duration int `json:"duration"`
		Request  struct {
			Duration int `json:"duration"`
		} `json:"_h3_request"`
		Music3 music3StoredRequest `json:"_music3_request"`
	}
	if json.Unmarshal(job.Result, &stored) != nil {
		return 0
	}
	if stored.Duration > 0 {
		return stored.Duration
	}
	if stored.Music3.Duration > 0 {
		return stored.Music3.Duration
	}
	return stored.Request.Duration
}

func audioJobKind(job *VideoJob) string {
	if job != nil && job.Service == "music_generation" {
		return "music"
	}
	return "sfx"
}

func h3AudioID(job *VideoJob) string {
	if job == nil {
		return ""
	}
	return "audio_" + strings.TrimPrefix(job.ID, "video_")
}

func prepareH3AudioResult(job *VideoJob, result []byte) []byte {
	if !h3AudioJob(job) {
		return result
	}
	var payload map[string]interface{}
	if json.Unmarshal(result, &payload) != nil {
		return result
	}
	audioURL := extractVideoURLFromResultJSON(string(result))
	if audioURL == "" {
		return result
	}
	kind := audioJobKind(job)
	payload["service"] = kind
	payload["kind"] = kind
	payload["audio_id"] = h3AudioID(job)
	payload["audio_url"] = audioURL
	payload["duration_seconds"] = h3AudioDuration(job)
	updated, err := json.Marshal(payload)
	if err != nil {
		return result
	}
	return updated
}

func indexCompletedH3Asset(job *VideoJob, result []byte) {
	if !h3AudioJob(job) {
		indexCompletedVideo(job, result)
		return
	}
	asset, err := h3AudioAssetFromResult(job, result)
	if err != nil {
		log.Printf("SFX indexing skipped for job %s: %v", job.ID, err)
		return
	}
	if err := dbConn.InsertGeneratedAudio(asset); err != nil {
		log.Printf("SFX persistence failed for job %s: %v", job.ID, err)
	}
}

// h3AudioAssetFromResult builds the public generated_audio row that puts a
// finished audio job into the semantic audio index.
func h3AudioAssetFromResult(job *VideoJob, result []byte) (*GeneratedAudio, error) {
	var payload struct {
		AudioID         string `json:"audio_id"`
		AudioURL        string `json:"audio_url"`
		DurationSeconds int    `json:"duration_seconds"`
	}
	if json.Unmarshal(result, &payload) != nil || payload.AudioURL == "" {
		return nil, fmt.Errorf("completed result has no audio URL")
	}
	if payload.AudioID == "" {
		payload.AudioID = h3AudioID(job)
	}
	return &GeneratedAudio{
		ID: payload.AudioID, UserID: job.UserID, Kind: audioJobKind(job), Prompt: strings.TrimSpace(job.Prompt),
		Title: studioAudioTitle(job.Prompt), AudioURL: payload.AudioURL,
		DurationSeconds: payload.DurationSeconds, Public: true, CreatedAt: time.Now(),
	}, nil
}

func processH3VideoJob(job *VideoJob) {
	if strings.HasPrefix(job.ProviderJobID, "fal-h3-") {
		processFalH3MaxJob(job)
		return
	}
	if strings.HasPrefix(job.ProviderJobID, "runpod:") {
		processRunpodH3VideoJob(job)
		return
	}
	if strings.HasPrefix(job.ProviderJobID, "local:") {
		processLocalH3VideoJob(job)
		return
	}
	_ = dbConn.UpdateVideoJob(job.ID, "processing", nil, "")
	deadline := time.Now().Add(45 * time.Minute)
	consecutiveErrors := 0
	for time.Now().Before(deadline) {
		if videoJobCancellationRequested(job.ID) {
			return
		}
		envelope, _, err := callAppNZH3(http.MethodGet, "/api/cogs/predictions/"+url.PathEscape(job.ProviderJobID), nil)
		if err != nil {
			consecutiveErrors++
			if consecutiveErrors >= 10 {
				log.Printf("[video] shared generation status unavailable job=%s: %v", job.ID, err)
				_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationUnavailableMessage)
				return
			}
			if !waitForVideoJob(job.ID, 2*time.Second) {
				return
			}
			continue
		}
		consecutiveErrors = 0
		switch strings.ToLower(strings.TrimSpace(envelope.Prediction.Status)) {
		case "succeeded", "completed":
			if envelope.Prediction.CostMicros <= 0 {
				_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, "video service returned no billable cost")
				return
			}
			resultMap := h3Result(envelope.Prediction)
			providerUSD := float64(envelope.Prediction.CostMicros) / 1_000_000
			chargedUSD := float64(h3DownstreamMicros(envelope.Prediction.CostMicros)) / 1_000_000
			cutePrice := getCUTEPriceUSD()
			if cutePrice <= 0 || math.IsNaN(cutePrice) || math.IsInf(cutePrice, 0) {
				_ = dbConn.UpdateVideoJob(job.ID, "payment_required", nil, "CUTE price unavailable; retry status after pricing recovers")
				return
			}
			resultMap["cute_price_usd"] = cutePrice
			resultMap["credits_used"] = chargedUSD / cutePrice
			carryH3TransparencyFlags(job, resultMap)
			result, _ := json.Marshal(resultMap)
			if user, userErr := dbConn.GetUserByID(job.UserID); userErr == nil {
				// Remux onto manifoldgenstatic so the gallery CDN owns durable URLs.
				result = optimizeGeneratedVideo(ServiceUsageRequest{Service: "h3_video"}, user, result)
			}
			result = prepareH3AudioResult(job, result)
			result = mergeMusicVideoResult(job, result)
			result = applyH3TransparencyToResult(job, result)
			_, _, settleErr := dbConn.SettleH3VideoJob(job.ID, result, providerUSD, chargedUSD, cutePrice)
			if settleErr == ErrVideoPaymentRequired {
				_ = dbConn.UpdateVideoJob(job.ID, "payment_required", nil, fmt.Sprintf("top up to release completed video; $%.6f (%.6f MANIFOLD) required", chargedUSD, chargedUSD/cutePrice))
				return
			}
			if settleErr != nil {
				_ = dbConn.UpdateVideoJob(job.ID, "payment_required", nil, "settlement unavailable; retry status")
				return
			}
			afterH3VideoSettled(job, result)
			return
		case "failed", "cancelled", "canceled":
			if message := strings.TrimSpace(envelope.Prediction.Error); message != "" {
				log.Printf("[video] shared generation failed job=%s: %s", job.ID, message)
			}
			_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
			return
		}
		if !waitForVideoJob(job.ID, videoStatusPollInterval) {
			return
		}
	}
	_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationTimedOutMessage)
}

type h3RunpodStatus struct {
	ID            string `json:"id"`
	Status        string `json:"status"`
	Error         string `json:"error"`
	ExecutionTime int64  `json:"executionTime"`
	Output        struct {
		Outputs    []h3RunpodArtifact     `json:"outputs"`
		Metrics    map[string]interface{} `json:"metrics"`
		Moderation struct {
			Status  string `json:"status"`
			IsChild bool   `json:"is_child"`
		} `json:"moderation"`
	} `json:"output"`
}

type h3RunpodArtifact struct {
	Filename    string `json:"filename"`
	Data        string `json:"data"`
	URL         string `json:"url"`
	ContentType string `json:"content_type"`
	Bytes       int64  `json:"bytes"`
	SHA256      string `json:"sha256"`
}

func parseRunpodH3ProviderJob(value string) (endpointID, jobID string, ok bool) {
	parts := strings.SplitN(value, ":", 3)
	if len(parts) != 3 || parts[0] != "runpod" || parts[1] == "" || parts[2] == "" {
		return "", "", false
	}
	return parts[1], parts[2], true
}

func h3ArtifactFormat(contentType string) (string, string) {
	if strings.EqualFold(strings.TrimSpace(strings.Split(contentType, ";")[0]), "video/mp4") {
		return "mp4", "video/mp4"
	}
	return "webm", "video/webm"
}

func h3OutputContentType(input map[string]interface{}) string {
	if strings.EqualFold(strings.TrimSpace(fmt.Sprint(input["output_codec"])), "mp4-h264") {
		return "video/mp4"
	}
	return "video/webm"
}

func prepareH3RunpodOutputTarget(input map[string]interface{}, userID string) error {
	contentType := h3OutputContentType(input)
	extension, _ := h3ArtifactFormat(contentType)
	shortID := sanitizeUploadName(userID)
	if len(shortID) > 12 {
		shortID = shortID[:12]
	}
	objectKey := fmt.Sprintf("%s/%s/videos/%s.%s", strings.TrimSuffix(r2PathPrefix, "/"), shortID, newUUID(), extension)
	uploadURL, err := presignR2PutObject(objectKey, contentType, 6*60*60)
	if err != nil {
		return err
	}
	input["_output_upload_url"] = uploadURL
	input["_output_public_url"] = fmt.Sprintf("https://%s/%s", r2PublicHost, objectKey)
	attachH3JobLogTarget(input)
	return nil
}

// attachH3JobLogTarget lets the worker ship its per-job log (prompt, Comfy output, errors; also on failure/timeout)
// to a PRIVATE bucket for offline audit. Bucket defaults to the shared private one (set H3_LOG_BUCKET= to disable); never the public media bucket.
func attachH3JobLogTarget(input map[string]interface{}) {
	bucket := strings.TrimSpace(getEnv("H3_LOG_BUCKET", "private"))
	if bucket == "" || bucket == r2Bucket {
		return
	}
	prefix := strings.Trim(getEnv("H3_LOG_PREFIX", "manifoldgen-site/h3-flex-logs"), "/")
	key := fmt.Sprintf("%s/%s/%s.log.gz", prefix, time.Now().UTC().Format("2006/01/02"), newUUID())
	if logURL, err := presignR2ObjectInBucket(bucket, http.MethodPut, key, 6*60*60); err == nil {
		input["_log_upload_url"] = logURL
	}
}

func expectedH3OutputURL(job *VideoJob) string {
	if job == nil || len(job.Result) == 0 {
		return ""
	}
	var input map[string]interface{}
	if json.Unmarshal(job.Result, &input) != nil {
		return ""
	}
	value, _ := input["_output_public_url"].(string)
	return strings.TrimSpace(value)
}

func resolveH3RunpodArtifact(artifact h3RunpodArtifact, expectedURL string) (string, []byte, int64, error) {
	if strings.TrimSpace(artifact.URL) != "" {
		if expectedURL == "" || artifact.URL != expectedURL {
			return "", nil, 0, fmt.Errorf("RunPod H3 returned an unexpected output URL")
		}
		if artifact.Bytes <= 0 || artifact.Bytes > maxGeneratedVideoBytes {
			return "", nil, 0, fmt.Errorf("RunPod H3 direct output size is invalid")
		}
		return artifact.URL, nil, artifact.Bytes, nil
	}
	if artifact.Data == "" {
		return "", nil, 0, fmt.Errorf("RunPod H3 completed without an artifact")
	}
	decoded, err := base64.StdEncoding.DecodeString(artifact.Data)
	if err != nil {
		return "", nil, 0, fmt.Errorf("decode RunPod H3 artifact: %w", err)
	}
	if len(decoded) == 0 || len(decoded) > maxGeneratedVideoBytes {
		return "", nil, 0, fmt.Errorf("RunPod H3 inline output size is invalid")
	}
	return "", decoded, int64(len(decoded)), nil
}

func uploadH3RunpodVideo(ctx context.Context, video []byte, userID, contentType string) (string, error) {
	if len(video) == 0 || len(video) > maxGeneratedVideoBytes {
		return "", fmt.Errorf("RunPod H3 output must be between 1 byte and 256 MiB")
	}
	shortID := sanitizeUploadName(userID)
	if len(shortID) > 12 {
		shortID = shortID[:12]
	}
	extension, mediaType := h3ArtifactFormat(contentType)
	objectKey := fmt.Sprintf("%s/%s/videos/%s.%s", strings.TrimSuffix(r2PathPrefix, "/"), shortID, newUUID(), extension)
	uploadURL, err := presignR2PutObject(objectKey, mediaType, 900)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, uploadURL, bytes.NewReader(video))
	if err != nil {
		return "", err
	}
	req.ContentLength = int64(len(video))
	req.Header.Set("Content-Type", mediaType)
	resp, err := backendClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return "", fmt.Errorf("R2 H3 video upload returned %d: %s", resp.StatusCode, tailOutput(body))
	}
	return fmt.Sprintf("https://%s/%s", r2PublicHost, objectKey), nil
}

func processRunpodH3VideoJob(job *VideoJob) {
	endpointID, providerJobID, ok := parseRunpodH3ProviderJob(job.ProviderJobID)
	if !ok {
		log.Printf("[video] invalid hosted generation reference job=%s", job.ID)
		_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
		return
	}
	defer runpodBatchJobs.Delete(providerJobID)
	variant := h3NormalVariant
	if len(job.Result) > 0 {
		var persisted map[string]interface{}
		if json.Unmarshal(job.Result, &persisted) == nil {
			if v, ok := persisted["_h3_variant"].(string); ok && v != "" {
				variant = v
			}
		}
	}
	_ = dbConn.UpdateVideoJob(job.ID, "processing", nil, "")
	// A 60-second H3 request may chain twelve GPU generations. Keep the
	// application watcher aligned with the endpoint's four-hour execution cap;
	// shorter jobs still finish and release their worker immediately.
	deadline := time.Now().Add(4 * time.Hour)
	consecutiveErrors := 0
	for time.Now().Before(deadline) {
		if videoJobCancellationRequested(job.ID) {
			return
		}
		var state h3RunpodStatus
		_, err := callH3Runpod(endpointID, "/status/"+url.PathEscape(providerJobID), http.MethodGet, nil, &state)
		if err != nil {
			consecutiveErrors++
			if consecutiveErrors >= 10 {
				log.Printf("[video] hosted generation status unavailable job=%s: %v", job.ID, err)
				runpodCancelBestEffort(endpointID, providerJobID)
				_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationUnavailableMessage)
				return
			}
			if !waitForVideoJob(job.ID, 2*time.Second) {
				return
			}
			continue
		}
		consecutiveErrors = 0
		providerStatus := strings.ToUpper(strings.TrimSpace(state.Status))
		if providerStatus == "IN_QUEUE" && variant == h3FlexVariant && fallbackFlexToFal(job, endpointID, providerJobID) {
			return
		}
		if variant == h3FlexVariant && (providerStatus == "IN_PROGRESS" || providerStatus == "TIMED_OUT" || providerStatus == "FAILED") && recoverStuckFlexJob(job, endpointID, providerJobID, providerStatus) {
			return
		}
		if providerStatus == "IN_QUEUE" {
			if newID := runpodBatchExpire(endpointID, providerJobID); newID != "" {
				if err := dbConn.RequeueVideoJobProvider(job.ID, "runpod:"+endpointID+":"+newID, job.Result); err == nil {
					launchVideoJob(job.ID)
					return
				}
				runpodCancelBestEffort(endpointID, newID)
			}
		}
		if providerStatus == "IN_QUEUE" && time.Since(job.CreatedAt) >= h3RunpodQueueTimeout() {
			if fallbackRunpodH3ToLocal(job, endpointID, providerJobID, variant) {
				return
			}
		}
		switch providerStatus {
		case "COMPLETED":
			if len(state.Output.Outputs) == 0 {
				log.Printf("[video] hosted generation completed without an artifact job=%s", job.ID)
				_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
				return
			}
			outputArtifact := state.Output.Outputs[0]
			videoURL, artifact, artifactBytes, err := resolveH3RunpodArtifact(outputArtifact, expectedH3OutputURL(job))
			if err != nil {
				log.Printf("[video] hosted generation returned invalid artifact job=%s: %v", job.ID, err)
				_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
				return
			}
			if !h3AudioJob(job) {
				validationCtx, validationCancel := context.WithTimeout(context.Background(), 90*time.Second)
				signal, validationErr := validateH3VideoArtifact(validationCtx, videoURL, artifact)
				validationCancel()
				if validationErr != nil {
					log.Printf("[video] hosted generation failed picture validation job=%s: %v", job.ID, validationErr)
					if retryRunpodH3QualityFailure(job, endpointID, variant) {
						return
					}
					_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
					return
				}
				if state.Output.Metrics == nil {
					state.Output.Metrics = map[string]interface{}{}
				}
				state.Output.Metrics["settlement_signal"] = map[string]interface{}{
					"samples": signal.Samples, "max_yavg": signal.MaxYAvg, "max_ymax": signal.MaxYMax,
				}
			}
			contentType := outputArtifact.ContentType
			if videoURL == "" {
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
				videoURL, err = uploadH3RunpodVideo(ctx, artifact, job.UserID, contentType)
				cancel()
				if err != nil {
					log.Printf("[video] store hosted generation output failed job=%s: %v", job.ID, err)
					_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
					return
				}
			}
			predictSeconds := float64(state.ExecutionTime) / 1000
			if predictSeconds <= 0 {
				predictSeconds = 300
			}
			providerUSD := servicePricesUSD["h3_video"] * predictSeconds / 3600
			providerMicros := int64(providerUSD * 1_000_000)
			if providerMicros < 1 {
				providerMicros = 1
			}
			chargedUSD := float64(h3DownstreamMicros(providerMicros)) / 1_000_000
			if variant == h3FlexVariant {
				if stored, ok := h3FlexStoredRequest(job); ok {
					if listUSD, ok := h3FlexListPriceUSD(stored); ok {
						chargedUSD = listUSD
					}
				}
			}
			cutePrice := getCUTEPriceUSD()
			if cutePrice <= 0 || math.IsNaN(cutePrice) || math.IsInf(cutePrice, 0) {
				_ = dbConn.UpdateVideoJob(job.ID, "payment_required", nil, "CUTE price unavailable; retry status after pricing recovers")
				return
			}
			extension, _ := h3ArtifactFormat(contentType)
			codec := "av1"
			if extension == "mp4" {
				codec = "h264"
			}
			result, _ := json.Marshal(map[string]interface{}{
				"video_url": videoURL, "provider": "runpod", "model_variant": variant,
				"output_format": extension, "codec": codec, "bytes": artifactBytes,
				"predict_seconds": predictSeconds, "provider_cost_usd": providerUSD,
				"charged_usd": chargedUSD, "cute_price_usd": cutePrice,
				"credits_used": chargedUSD / cutePrice, "metrics": state.Output.Metrics,
			})
			result = prepareH3AudioResult(job, result)
			result = mergeMusicVideoResult(job, result)
			result = applyH3TransparencyToResult(job, result)
			_, _, settleErr := dbConn.SettleH3VideoJob(job.ID, result, providerUSD, chargedUSD, cutePrice)
			if settleErr == ErrVideoPaymentRequired {
				_ = dbConn.UpdateVideoJob(job.ID, "payment_required", nil, fmt.Sprintf("top up to release completed video; $%.6f required", chargedUSD))
				return
			}
			if settleErr != nil {
				_ = dbConn.UpdateVideoJob(job.ID, "payment_required", nil, "settlement unavailable; retry status")
				return
			}
			afterH3VideoSettled(job, result)
			return
		case "FAILED", "CANCELLED", "TIMED_OUT":
			if message := strings.TrimSpace(state.Error); message != "" {
				log.Printf("[video] hosted generation failed job=%s status=%s: %s", job.ID, providerStatus, message)
			}
			_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
			return
		}
		if !waitForVideoJob(job.ID, 2*time.Second) {
			return
		}
	}
	runpodCancelBestEffort(endpointID, providerJobID)
	_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationTimedOutMessage)
}

func h3QueueFallbackAllowed(job *VideoJob) bool {
	return job != nil && job.Service != musicVideoService
}

func fallbackRunpodH3ToLocal(job *VideoJob, endpointID, providerJobID, variant string) bool {
	// The general local worker can report healthy while its much larger
	// reference-audio checkpoint is still absent. Keep music videos on the
	// serverless route so a short queue never turns into an hours-long download
	// on the production RTX worker.
	if !h3QueueFallbackAllowed(job) {
		return false
	}
	route := h3RouteForStoredJob(job)
	if !localH3WorkerReady(route.CogURL) {
		return false
	}
	var cancelled h3RunpodQueuedJob
	if _, err := callH3Runpod(endpointID, "/cancel/"+url.PathEscape(providerJobID), http.MethodPost, nil, &cancelled); err != nil {
		log.Printf("[h3] queue fallback cancel failed job=%s: %v", job.ID, err)
		return false
	}
	if status := strings.ToUpper(strings.TrimSpace(cancelled.Status)); status != "CANCELLED" && status != "CANCELED" {
		log.Printf("[h3] queue fallback refused job=%s cancel_status=%s", job.ID, status)
		return false
	}

	input := map[string]interface{}{}
	if len(job.Result) > 0 {
		_ = json.Unmarshal(job.Result, &input)
	}
	if _, ok := input["prompt"]; !ok {
		input = map[string]interface{}{
			"prompt": job.Prompt, "aspect_ratio": "16:9", "size": "balanced",
			"duration": 5, "steps": 20, "structured_prompt": true, "include_audio": true,
			"output_codec": "webm-av1", "encode_quality": 22, "quant": "int8_convrot",
		}
	}
	input["_h3_cog_url"] = route.CogURL
	input["_h3_variant"] = variant
	markAdultVideoJob(job.ID, variant)
	payload, _ := json.Marshal(input)
	if err := dbConn.UpdateVideoJobProvider(job.ID, "local:sync", "queued", payload); err != nil {
		log.Printf("[h3] queue fallback persistence failed job=%s: %v", job.ID, err)
		return false
	}
	job.ProviderJobID = "local:sync"
	job.Status = "queued"
	job.Result = payload
	log.Printf("[h3] queue-starved job=%s moved to local worker", job.ID)
	processLocalH3VideoJob(job)
	return true
}

func localH3WorkerReady(cogURL string) bool {
	cogURL = strings.TrimRight(strings.TrimSpace(cogURL), "/")
	if cogURL == "" {
		return false
	}
	req, err := http.NewRequest(http.MethodGet, cogURL+"/health-check", nil)
	if err != nil {
		return false
	}
	resp, err := localH3CogClient.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 32<<10))
	return resp.StatusCode >= 200 && resp.StatusCode < 300
}

func processLocalH3VideoJob(job *VideoJob) {
	// Prefer sync POST: this coglet build has no GET /predictions/{id} poll route.
	_ = dbConn.UpdateVideoJob(job.ID, "processing", nil, "")
	input := map[string]interface{}{}
	if len(job.Result) > 0 {
		_ = json.Unmarshal(job.Result, &input)
	}
	if _, ok := input["prompt"]; !ok {
		input = map[string]interface{}{
			"prompt": job.Prompt, "aspect_ratio": "16:9", "size": "balanced",
			"duration": 5, "steps": 20, "structured_prompt": true, "include_audio": true,
			"output_codec": "webm-av1", "encode_quality": 22, "quant": "int8_convrot",
		}
	}
	cogURL, _ := input["_h3_cog_url"].(string)
	variant, _ := input["_h3_variant"].(string)
	delete(input, "_h3_cog_url")
	delete(input, "_h3_variant")
	delete(input, "_music_video")
	delete(input, "_output_upload_url")
	delete(input, "_log_upload_url")
	delete(input, "_output_public_url")
	stripH3ProviderTransparency(input)
	if cogURL == "" {
		cogURL = h3LocalCogURL()
	}
	if cogURL == "" {
		log.Printf("[video] local generation worker URL is not configured job=%s", job.ID)
		_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationUnavailableMessage)
		return
	}
	if variant == "" {
		variant = h3NormalVariant
	}
	body, _ := json.Marshal(map[string]interface{}{"id": job.ID, "input": input})
	req, err := http.NewRequestWithContext(activeVideoJobContext(job.ID), http.MethodPost, cogURL+"/predictions", bytes.NewReader(body))
	if err != nil {
		log.Printf("[video] create local generation request failed job=%s: %v", job.ID, err)
		_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
		return
	}
	req.Header.Set("Content-Type", "application/json")
	// Long-running sync predict (~15 min on 5090 stack-balanced).
	client := &http.Client{Timeout: 50 * time.Minute}
	resp, err := client.Do(req)
	if err != nil {
		if videoJobCancellationRequested(job.ID) {
			return
		}
		log.Printf("[video] local generation request failed job=%s: %v", job.ID, err)
		_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationUnavailableMessage)
		return
	}
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	resp.Body.Close()
	if resp.StatusCode >= 300 {
		log.Printf("[video] local generation returned status=%d job=%s: %s", resp.StatusCode, job.ID, tailOutput(data))
		_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
		return
	}
	var poll struct {
		Status      string                 `json:"status"`
		Error       string                 `json:"error"`
		Output      interface{}            `json:"output"`
		Metrics     map[string]interface{} `json:"metrics"`
		PredictTime float64                `json:"predict_time"`
		ID          string                 `json:"id"`
	}
	if err := json.Unmarshal(data, &poll); err != nil {
		log.Printf("[video] local generation returned invalid response job=%s: %v", job.ID, err)
		_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
		return
	}
	st := strings.ToLower(strings.TrimSpace(poll.Status))
	if st == "starting" || st == "processing" {
		log.Printf("[video] local generation unexpectedly returned async status job=%s status=%s", job.ID, st)
		_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
		return
	}
	if st == "failed" || st == "canceled" || st == "cancelled" {
		if videoJobCancellationRequested(job.ID) {
			return
		}
		if message := strings.TrimSpace(poll.Error); message != "" {
			log.Printf("[video] local generation failed job=%s: %s", job.ID, message)
		}
		_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
		return
	}
	videoURL := extractLocalH3OutputURL(poll.Output)
	if videoURL == "" {
		log.Printf("[video] local generation returned no video URL job=%s", job.ID)
		_ = dbConn.UpdateVideoJob(job.ID, "failed", nil, videoGenerationFailedMessage)
		return
	}
	predictSeconds := poll.PredictTime
	if predictSeconds <= 0 {
		if metrics := poll.Metrics; metrics != nil {
			if v, ok := metrics["predict_time"].(float64); ok {
				predictSeconds = v
			}
		}
	}
	if predictSeconds <= 0 {
		predictSeconds = 300
	}
	providerUSD := servicePricesUSD["h3_video"] * predictSeconds / 3600
	providerMicros := int64(providerUSD * 1_000_000)
	if providerMicros < 1 {
		providerMicros = 1
	}
	chargedUSD := float64(h3DownstreamMicros(providerMicros)) / 1_000_000
	resultMap := map[string]interface{}{
		"video_url": videoURL, "provider": "manifoldgen",
		"provider_cost_usd": providerUSD, "charged_usd": chargedUSD,
		"predict_seconds": predictSeconds, "model_variant": variant,
	}
	cutePrice := getCUTEPriceUSD()
	if cutePrice <= 0 || math.IsNaN(cutePrice) || math.IsInf(cutePrice, 0) {
		_ = dbConn.UpdateVideoJob(job.ID, "payment_required", nil, "CUTE price unavailable; retry status after pricing recovers")
		return
	}
	resultMap["cute_price_usd"] = cutePrice
	resultMap["credits_used"] = chargedUSD / cutePrice
	result, _ := json.Marshal(resultMap)
	if user, userErr := dbConn.GetUserByID(job.UserID); userErr == nil {
		result = optimizeGeneratedVideo(ServiceUsageRequest{Service: "h3_video"}, user, result)
	}
	result = prepareH3AudioResult(job, result)
	result = mergeMusicVideoResult(job, result)
	result = applyH3TransparencyToResult(job, result)
	_, _, settleErr := dbConn.SettleH3VideoJob(job.ID, result, providerUSD, chargedUSD, cutePrice)
	if settleErr == ErrVideoPaymentRequired {
		_ = dbConn.UpdateVideoJob(job.ID, "payment_required", nil, fmt.Sprintf("top up to release completed video; $%.6f required", chargedUSD))
		return
	}
	if settleErr != nil {
		_ = dbConn.UpdateVideoJob(job.ID, "payment_required", nil, "settlement unavailable; retry status")
		return
	}
	afterH3VideoSettled(job, result)
}

func extractLocalH3OutputURL(output interface{}) string {
	switch v := output.(type) {
	case string:
		return v
	case map[string]interface{}:
		for _, key := range []string{"video_url", "url"} {
			if u, ok := v[key].(string); ok && u != "" {
				return u
			}
		}
	}
	return ""
}

// shouldRelaunchVideoJob reports whether status polling may recover a job whose
// in-memory runner disappeared. A local:sync processing job is not durable: its
// synchronous Cog request may still be running, so replaying it can submit the
// same expensive GPU workload more than once. Queued local work has not started
// yet and remains safe to recover.
func shouldRelaunchVideoJob(job *VideoJob) bool {
	if job == nil {
		return false
	}
	if job.Status == "queued" {
		return true
	}
	if job.Status != "processing" {
		return false
	}
	return !strings.HasPrefix(strings.ToLower(strings.TrimSpace(job.ProviderJobID)), "local:")
}

// handleVideoJobStatus lets a caller recover a paid result after the original
// request disconnects. Pending jobs are relaunched after a process restart.
func handleVideoJobStatus(ctx *fasthttp.RequestCtx, jobID string) {
	user, err := videoJobUser(ctx)
	if err != nil {
		jsonError(ctx, http.StatusUnauthorized, "invalid credentials")
		return
	}
	job, err := dbConn.GetVideoJob(strings.TrimSpace(jobID), user.ID)
	if err != nil {
		jsonError(ctx, http.StatusNotFound, "video job not found")
		return
	}
	if job.Status == "completed" && completedVideoNeedsPublishing(job) {
		launchCompletedVideoRepair(job)
	}
	if job.Status == "payment_required" && len(job.Result) > 0 && job.ProviderCost > 0 && job.ChargedUSD > 0 {
		if cutePrice := getCUTEPriceUSD(); cutePrice > 0 {
			if _, _, settleErr := dbConn.SettleGeneratedVideoJob(job.ID, job.Result, job.ProviderCost, job.ChargedUSD, cutePrice); settleErr == nil {
				job, _ = dbConn.GetVideoJob(job.ID, user.ID)
				if job.Service == "h3_image" || job.Service == "h3_image_edit" || job.Service == "anima" || isAnimeControlService(job.Service) {
					if persistErr := persistH3ImageJobResult(job); persistErr != nil {
						log.Printf("H3 image persistence after payment failed job=%s: %v", job.ID, persistErr)
					}
				} else {
					indexCompletedH3Asset(job, job.Result)
				}
			}
		}
	}
	status := http.StatusOK
	if shouldRelaunchVideoJob(job) {
		launchVideoJob(job.ID)
		status = http.StatusAccepted
	} else if job.Status == "queued" || job.Status == "processing" {
		status = http.StatusAccepted
	}
	if job.Status == "payment_required" {
		status = http.StatusPaymentRequired
	}
	jsonResponse(ctx, status, map[string]interface{}{
		"job":        publicVideoJob(job),
		"status_url": publicJobStatusURL(job),
	})
}

func retryH3VideoJob(job *VideoJob) error {
	input := map[string]interface{}{}
	if len(job.Result) > 0 {
		_ = json.Unmarshal(job.Result, &input)
	}
	if _, ok := input["prompt"]; !ok {
		input["prompt"] = job.Prompt
	}
	if strings.TrimSpace(fmt.Sprint(input["prompt"])) == "" {
		return fmt.Errorf("the original generation request is unavailable")
	}

	route := h3RouteForStoredJob(job)
	markAdultVideoJob(job.ID, route.Variant)
	if route.Variant == h3NormalVariant {
		req := h3FalStoredRequest(job)
		if req.Prompt == "" {
			req.Prompt = job.Prompt
		}
		if h3FalCanHandle(req) {
			providerID, err := submitFalH3Max(req)
			if err != nil {
				return fmt.Errorf("could not queue fal H3 Max retry: %w", err)
			}
			payload := persistH3Request(req, h3FalPayload(req))
			if err := dbConn.RequeueVideoJobProvider(job.ID, providerID, payload); err != nil {
				return err
			}
			launchVideoJob(job.ID)
			return nil
		}
	}
	if route.RunpodEndpointID != "" {
		delete(input, "_h3_cog_url")
		input["_h3_variant"] = route.Variant
		if err := prepareH3RunpodOutputTarget(input, job.UserID); err != nil {
			return fmt.Errorf("could not prepare H3 retry output: %w", err)
		}
		provider := map[string]interface{}{}
		for key, value := range input {
			provider[key] = value
		}
		stripH3ProviderTransparency(provider)
		var queued h3RunpodQueuedJob
		if _, err := submitScaledH3RunpodJob(route, provider, &queued); err != nil {
			return fmt.Errorf("could not queue H3 retry: %w", err)
		}
		if queued.ID == "" {
			return fmt.Errorf("H3 retry returned no provider job")
		}
		payload, _ := json.Marshal(input)
		if err := dbConn.RequeueVideoJobProvider(job.ID, "runpod:"+route.RunpodEndpointID+":"+queued.ID, payload); err != nil {
			return err
		}
		launchVideoJob(job.ID)
		return nil
	}

	if route.CogURL != "" {
		input["_h3_cog_url"] = route.CogURL
		input["_h3_variant"] = route.Variant
		payload, _ := json.Marshal(input)
		if err := dbConn.RequeueVideoJobProvider(job.ID, "local:sync", payload); err != nil {
			return err
		}
		launchVideoJob(job.ID)
		return nil
	}

	delete(input, "_h3_cog_url")
	delete(input, "_h3_variant")
	provider := map[string]interface{}{}
	for key, value := range input {
		provider[key] = value
	}
	stripH3ProviderTransparency(provider)
	envelope, _, err := callAppNZH3(http.MethodPost, "/api/cogs/run", map[string]interface{}{
		"template": "minimax-h3", "name": "minimax-h3-shared", "input": provider,
	})
	if err != nil {
		return fmt.Errorf("could not queue H3 retry: %w", err)
	}
	if envelope.Prediction.ID == "" {
		return fmt.Errorf("H3 retry returned no provider job")
	}
	payload, _ := json.Marshal(input)
	if err := dbConn.RequeueVideoJobProvider(job.ID, envelope.Prediction.ID, payload); err != nil {
		return err
	}
	launchVideoJob(job.ID)
	return nil
}

func retryVideoRestyleJob(job *VideoJob) error {
	var stored restyleStoredRequest
	if err := json.Unmarshal(job.Result, &stored); err != nil || stored.Input.VideoURL == "" {
		return fmt.Errorf("the original restyle request is unavailable")
	}
	if err := normalizeVideoRestyleRequest(&stored.Input); err != nil {
		return fmt.Errorf("the original restyle request is no longer valid: %w", err)
	}
	providerID, err := submitPrivateVideoRestyle(stored.Input)
	if err != nil && allowsFalVideoRestyle(stored.Input) {
		providerID, err = submitFalVideoRestyle(stored.Input)
	}
	if err != nil {
		return fmt.Errorf("could not queue restyle retry: %w", err)
	}
	payload, _ := json.Marshal(restyleStoredRequest{Input: stored.Input})
	if err := dbConn.RequeueVideoJobProvider(job.ID, providerID, payload); err != nil {
		return err
	}
	launchVideoJob(job.ID)
	return nil
}

func handleRetryVideoJob(ctx *fasthttp.RequestCtx, jobID string) {
	user, err := videoJobUser(ctx)
	if err != nil {
		jsonError(ctx, http.StatusUnauthorized, "invalid credentials")
		return
	}
	job, err := dbConn.GetVideoJob(strings.TrimSpace(jobID), user.ID)
	if err != nil {
		jsonError(ctx, http.StatusNotFound, "video job not found")
		return
	}
	status := strings.ToLower(strings.TrimSpace(job.Status))
	if job.Settled || (status != "failed" && status != "error" && status != "cancelled" && status != "canceled") {
		jsonError(ctx, http.StatusConflict, "only failed generations can be retried")
		return
	}
	if job.Service != "h3_video" && job.Service != "sfx_generation" && job.Service != musicVideoService && job.Service != "video_restyle" && job.Service != characterSwapService && job.Service != referenceVideoService {
		jsonError(ctx, http.StatusConflict, "this generation cannot be retried; start a new generation")
		return
	}
	if job.Service == "video_restyle" {
		err = retryVideoRestyleJob(job)
	} else if job.Service == characterSwapService {
		err = retryCharacterSwapJob(job)
	} else if job.Service == referenceVideoService {
		err = retryReferenceVideoJob(job)
	} else {
		err = retryH3VideoJob(job)
	}
	if err != nil {
		log.Printf("[video] retry submission failed job=%s: %v", job.ID, err)
		jsonError(ctx, http.StatusServiceUnavailable, videoGenerationUnavailableMessage)
		return
	}
	job, _ = dbConn.GetVideoJob(job.ID, user.ID)
	jsonResponse(ctx, http.StatusAccepted, map[string]interface{}{"job": publicVideoJob(job), "status_url": publicJobStatusURL(job)})
}

func publicJobStatusURL(job *VideoJob) string {
	if h3AudioJob(job) {
		return "/api/audio-jobs/" + job.ID
	}
	return "/api/video-jobs/" + job.ID
}

func videoJobUser(ctx *fasthttp.RequestCtx) (*User, error) {
	return studioUser(ctx)
}

func handleListVideoJobs(ctx *fasthttp.RequestCtx) {
	user, err := videoJobUser(ctx)
	if err != nil {
		jsonError(ctx, http.StatusUnauthorized, "invalid credentials")
		return
	}
	jobs, err := dbConn.ListVideoJobs(user.ID, 100)
	if err != nil {
		jsonError(ctx, http.StatusInternalServerError, "could not load video jobs")
		return
	}
	// A provider job can outlive the process that originally polled it. Listing
	// the durable queue is also a recovery point, so a signed-in client repairs
	// stale queued/processing rows after a restart without creating a new job.
	for i := range jobs {
		status := strings.ToLower(strings.TrimSpace(jobs[i].Status))
		providerJobID := strings.TrimSpace(jobs[i].ProviderJobID)
		if (status == "queued" || status == "processing") && providerJobID != "" && !strings.HasPrefix(providerJobID, "local:") {
			launchVideoJob(jobs[i].ID)
		}
	}
	publicJobs := make([]*VideoJob, 0, len(jobs))
	for i := range jobs {
		publicJobs = append(publicJobs, publicVideoJob(&jobs[i]))
	}
	jsonResponse(ctx, http.StatusOK, map[string]interface{}{"jobs": publicJobs})
}

func handleListAudioJobs(ctx *fasthttp.RequestCtx) {
	user, err := videoJobUser(ctx)
	if err != nil {
		jsonError(ctx, http.StatusUnauthorized, "invalid credentials")
		return
	}
	jobs, err := dbConn.ListVideoJobs(user.ID, 100)
	if err != nil {
		jsonError(ctx, http.StatusInternalServerError, "could not load audio jobs")
		return
	}
	publicJobs := make([]*VideoJob, 0)
	for i := range jobs {
		if !h3AudioJob(&jobs[i]) {
			continue
		}
		status := strings.ToLower(strings.TrimSpace(jobs[i].Status))
		if (status == "queued" || status == "processing") && strings.TrimSpace(jobs[i].ProviderJobID) != "" {
			launchVideoJob(jobs[i].ID)
		}
		publicJobs = append(publicJobs, publicVideoJob(&jobs[i]))
	}
	jsonResponse(ctx, http.StatusOK, map[string]interface{}{"jobs": publicJobs})
}

func publicVideoJob(job *VideoJob) *VideoJob {
	if job == nil {
		return nil
	}
	if job.Service == "h3_video" {
		refreshH3Transparency(job)
	}
	out := *job
	// Provider settlement inputs stay server-side. Public callers only see the
	// amount actually charged to their account.
	out.ProviderCost = 0
	if job.Service == "h3_video" || job.Service == "h3_image" || job.Service == "h3_image_edit" || job.Service == "anima" || isAnimeControlService(job.Service) || job.Service == "sfx_generation" || job.Service == "music_generation" || job.Service == "music_video" || job.Service == lofiLoopService {
		switch strings.ToLower(strings.TrimSpace(job.Status)) {
		case "cancelled", "canceled":
			out.Error = videoGenerationCancelledMessage
		case "failed", "error", "timed_out":
			out.Error = videoGenerationFailedMessage
		}
	}
	if public := publicServiceName(job.Service); public != "" {
		out.Service = public
	} else if job.Service == "video_generate" || job.Service == "ltx_video" {
		out.Service = "video"
	}
	if len(job.Result) > 0 {
		var result map[string]interface{}
		if json.Unmarshal(job.Result, &result) == nil {
			if job.Service == musicVideoService {
				exposePublicMusicVideoStatus(result)
			}
			if job.Service == lofiLoopService {
				exposePublicLofiLoopStatus(result)
			}
			if job.Service == characterSwapService {
				exposePublicCharacterSwapStatus(result)
			}
			if job.Service == referenceVideoService {
				exposePublicReferenceVideoStatus(result)
			}
			for key := range result {
				if strings.HasPrefix(key, "_agent") && job.Service == dramatizeServiceName {
					continue
				}
				if strings.HasPrefix(key, "_") || key == "provider" || key == "provider_cost_usd" || key == "backend" || key == "backend_used" || key == "model_variant" || key == "metrics" || key == "predict_seconds" {
					delete(result, key)
				}
			}
			if (job.Service == "h3_image" || job.Service == "h3_image_edit" || job.Service == "anima" || isAnimeControlService(job.Service)) && strings.EqualFold(job.Status, "payment_required") {
				delete(result, "image_url")
				delete(result, "gallery_file_path")
				delete(result, "image_id")
				result["artifact_status"] = "payment_required"
			}
			result["charged_usd"] = out.ChargedUSD
			result["credits_used"] = out.CreditsUsed
			if videoURL, _ := result["video_url"].(string); strings.HasPrefix(videoURL, "data:") {
				delete(result, "video_url")
				result["artifact_status"] = "publishing"
			}
			if h3AudioJob(job) {
				if _, ok := result["audio_url"].(string); !ok {
					if videoURL, ok := result["video_url"].(string); ok {
						result["audio_url"] = videoURL
					}
				}
				delete(result, "video_url")
				kind := audioJobKind(job)
				result["service"] = kind
				result["kind"] = kind
			}
			out.Result, _ = json.Marshal(result)
		}
	}
	return &out
}

func completedVideoNeedsPublishing(job *VideoJob) bool {
	if job == nil || len(job.Result) == 0 {
		return false
	}
	var result map[string]interface{}
	if json.Unmarshal(job.Result, &result) != nil {
		return false
	}
	videoURL, _ := result["video_url"].(string)
	return strings.HasPrefix(videoURL, "data:video/")
}

func launchCompletedVideoRepair(job *VideoJob) {
	if job == nil {
		return
	}
	if _, loaded := activeCompletedVideoRepairs.LoadOrStore(job.ID, struct{}{}); loaded {
		return
	}
	jobCopy := *job
	jobCopy.Result = append(json.RawMessage(nil), job.Result...)
	go func() {
		defer activeCompletedVideoRepairs.Delete(jobCopy.ID)
		if err := publishCompletedVideoArtifact(&jobCopy); err != nil {
			log.Printf("completed video artifact publishing failed job=%s: %v", jobCopy.ID, err)
		}
	}()
}

func publishCompletedVideoArtifact(job *VideoJob) error {
	var result map[string]interface{}
	if err := json.Unmarshal(job.Result, &result); err != nil {
		return err
	}
	dataURL, _ := result["video_url"].(string)
	artifact, err := decodeVideoDataURL(dataURL)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	publicURL, err := uploadH3RunpodVideo(ctx, artifact, job.UserID, videoDataURLContentType(dataURL))
	if err != nil {
		return err
	}
	result["video_url"] = publicURL
	result["bytes"] = len(artifact)
	delete(result, "optimization_warning")
	updated, _ := json.Marshal(result)
	if err := dbConn.UpdateCompletedVideoResult(job.ID, updated); err != nil {
		return err
	}
	log.Printf("completed video artifact published job=%s bytes=%d", job.ID, len(artifact))
	return nil
}

func videoDataURLContentType(raw string) string {
	comma := strings.IndexByte(raw, ',')
	if comma >= 0 {
		header := strings.ToLower(strings.TrimSpace(raw[:comma]))
		if strings.HasPrefix(header, "data:video/mp4;") {
			return "video/mp4"
		}
	}
	return "video/webm"
}

func decodeVideoDataURL(raw string) ([]byte, error) {
	comma := strings.IndexByte(raw, ',')
	if comma < 0 || !strings.HasPrefix(raw[:comma], "data:video/") || !strings.Contains(raw[:comma], ";base64") {
		return nil, fmt.Errorf("video artifact is not a base64 data URL")
	}
	encoded := raw[comma+1:]
	if int64(len(encoded)) > int64(maxGeneratedVideoBytes)*4/3+16 {
		return nil, fmt.Errorf("generated video exceeds 256 MiB")
	}
	artifact, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, fmt.Errorf("decode generated video: %w", err)
	}
	if len(artifact) == 0 || len(artifact) > maxGeneratedVideoBytes {
		return nil, fmt.Errorf("generated video artifact size is invalid")
	}
	return artifact, nil
}

func handleDeleteVideoJob(ctx *fasthttp.RequestCtx, jobID string) {
	user, err := videoJobUser(ctx)
	if err != nil {
		jsonError(ctx, http.StatusUnauthorized, "invalid credentials")
		return
	}
	jobID = strings.TrimSpace(jobID)
	job, err := dbConn.GetVideoJob(jobID, user.ID)
	if err != nil {
		jsonError(ctx, http.StatusNotFound, "video job not found")
		return
	}
	if isPendingVideoStatus(job.Status) {
		jsonError(ctx, http.StatusConflict, "cancel this generation before deleting it")
		return
	}
	if err := dbConn.DeleteVideoJob(jobID, user.ID); err != nil {
		if err == sql.ErrNoRows {
			jsonError(ctx, http.StatusNotFound, "video job not found")
			return
		}
		jsonError(ctx, http.StatusInternalServerError, "could not delete video job")
		return
	}
	jsonResponse(ctx, http.StatusOK, map[string]bool{"deleted": true})
}

func cancelPredictionAt(baseURL, predictionID, bearer string) error {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if baseURL == "" || strings.TrimSpace(predictionID) == "" {
		return nil
	}
	cancelCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(cancelCtx, http.MethodPost, baseURL+"/predictions/"+url.PathEscape(predictionID)+"/cancel", nil)
	if err != nil {
		return err
	}
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	resp, err := backendClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode >= 300 && resp.StatusCode != http.StatusNotFound && resp.StatusCode != http.StatusConflict {
		return fmt.Errorf("prediction cancel returned %d", resp.StatusCode)
	}
	return nil
}

// cancelVideoProvider makes a best-effort attempt to release provider compute.
// The durable job has already been cancelled before this runs, so a provider
// outage cannot make the user's cancelled item start polling again.
func cancelVideoProvider(job *VideoJob) error {
	if job == nil {
		return nil
	}
	providerID := strings.TrimSpace(job.ProviderJobID)
	switch {
	case job.Service == "studio_upscale":
		return cancelPredictionAt(studioUpscaleEndpoint(), job.ID, strings.TrimSpace(os.Getenv("STUDIO_UPSCALE_SECRET")))
	case strings.HasPrefix(providerID, "runpod:"):
		endpointID, predictionID, ok := parseRunpodH3ProviderJob(providerID)
		if !ok {
			return nil
		}
		var cancelled h3RunpodQueuedJob
		_, err := callH3Runpod(endpointID, "/cancel/"+url.PathEscape(predictionID), http.MethodPost, nil, &cancelled)
		return err
	case strings.HasPrefix(providerID, "runpod-bg:"):
		endpointID, predictionID, ok := parseRunpodVideoBackgroundJob(providerID)
		if !ok {
			return nil
		}
		var cancelled h3RunpodQueuedJob
		_, err := callH3Runpod(endpointID, "/cancel/"+url.PathEscape(predictionID), http.MethodPost, nil, &cancelled)
		return err
	case strings.HasPrefix(providerID, "local:"):
		var stored map[string]interface{}
		_ = json.Unmarshal(job.Result, &stored)
		cogURL, _ := stored["_h3_cog_url"].(string)
		if cogURL == "" {
			cogURL = h3LocalCogURL()
		}
		return cancelPredictionAt(cogURL, job.ID, "")
	case strings.HasPrefix(providerID, "fal-h3-"):
		_, requestID, ok := parseFalH3ProviderJob(providerID)
		if !ok {
			return nil
		}
		endpoint := strings.TrimRight(falQueueBaseURL, "/") + "/minimax/h3-max/requests/" + url.PathEscape(requestID) + "/cancel"
		_, _, err := callFalQueue(http.MethodPut, endpoint, nil)
		return err
	case strings.HasPrefix(providerID, flux3MaxProviderTag):
		return cancelFlux3MaxProvider(providerID)
	case strings.HasPrefix(providerID, "private:"):
		_, _, err := callAppNZH3(http.MethodPost, "/api/cogs/predictions/"+url.PathEscape(strings.TrimPrefix(providerID, "private:"))+"/cancel", nil)
		return err
	case strings.HasPrefix(providerID, "runpod-control:"):
		endpointID, jobID, ok := parseH3ControlProviderID(providerID)
		if !ok {
			return fmt.Errorf("invalid H3 control provider job")
		}
		_, err := callH3Runpod(endpointID, "/cancel/"+url.PathEscape(jobID), http.MethodPost, nil, nil)
		scheduleCharacterAnimationScaleToZero(endpointID, "standard")
		return err
	case job.Service == "h3_video" || job.Service == "sfx_generation" || job.Service == "music_video":
		if providerID == "" || providerID == "pipeline:music" {
			return nil
		}
		_, _, err := callAppNZH3(http.MethodPost, "/api/cogs/predictions/"+url.PathEscape(providerID)+"/cancel", nil)
		return err
	case strings.HasPrefix(providerID, "fal:"):
		var stored restyleStoredRequest
		if json.Unmarshal(job.Result, &stored) != nil {
			return nil
		}
		endpoint := "https://queue.fal.run/" + falRestyleRequestBase(stored.Input) + "/requests/" + url.PathEscape(strings.TrimPrefix(providerID, "fal:")) + "/cancel"
		_, _, err := callFalQueue(http.MethodPut, endpoint, nil)
		return err
	case strings.HasPrefix(providerID, "fal-bg:"):
		endpoint := "https://queue.fal.run/bria/video/background-removal/requests/" + url.PathEscape(strings.TrimPrefix(providerID, "fal-bg:")) + "/cancel"
		_, _, err := callFalQueue(http.MethodPut, endpoint, nil)
		return err
	case strings.HasPrefix(providerID, "native-bg:"):
		_, err := callVideoBackgroundNative(http.MethodPost, "/v1/videos/background-removals/jobs/"+url.PathEscape(strings.TrimPrefix(providerID, "native-bg:"))+"/cancel", nil, nil)
		return err
	case job.Service == "studio_extend":
		_, _, err := studioXAIRequest(http.MethodDelete, "/v1/videos/"+url.PathEscape(providerID), nil)
		return err
	case providerID != "" && openPathsAPIKey != "":
		_, _, err := callOpenPathsVideo(http.MethodDelete, openPathsBaseURL+"/v1/videos/generations/"+url.PathEscape(providerID), nil)
		return err
	}
	return nil
}

func handleCancelVideoJob(ctx *fasthttp.RequestCtx, jobID string) {
	user, err := videoJobUser(ctx)
	if err != nil {
		jsonError(ctx, http.StatusUnauthorized, "invalid credentials")
		return
	}
	job, err := dbConn.CancelVideoJob(strings.TrimSpace(jobID), user.ID)
	if err != nil {
		switch err {
		case sql.ErrNoRows:
			jsonError(ctx, http.StatusNotFound, "video job not found")
		case ErrVideoJobNotCancelable:
			jsonError(ctx, http.StatusConflict, "generation is no longer active")
		default:
			jsonError(ctx, http.StatusInternalServerError, "could not cancel generation")
		}
		return
	}
	cancelActiveVideoJob(job.ID)
	providerCancelled := true
	if err := cancelVideoProvider(job); err != nil {
		providerCancelled = false
		log.Printf("[video] provider cancellation failed job=%s service=%s: %v", job.ID, job.Service, err)
	}
	jsonResponse(ctx, http.StatusOK, map[string]interface{}{
		"cancelled": true, "provider_cancelled": providerCancelled, "job": publicVideoJob(job),
	})
}

func proxyFallbackFalVideo(req ServiceUsageRequest) ([]byte, error) {
	if falAPIKey == "" {
		return nil, fmt.Errorf("video generation requires OPENPATHS_API_KEY or FAL_KEY")
	}
	endpoint := "https://fal.run/fal-ai/ltx-2.3/text-to-video"
	payload := map[string]interface{}{
		"prompt":     strings.TrimSpace(req.Prompt),
		"duration":   6,
		"resolution": "1080p",
		"fps":        25,
	}
	if strings.TrimSpace(req.ImageURL) != "" {
		endpoint = "https://fal.run/fal-ai/ltx-2.3/image-to-video"
		payload["image_url"] = strings.TrimSpace(req.ImageURL)
	}
	body, _ := json.Marshal(payload)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Authorization", "Key "+falAPIKey)
	httpReq.Header.Set("Content-Type", "application/json")
	resp, err := backendClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("FAL video fallback returned %d: %s", resp.StatusCode, strings.TrimSpace(string(data)))
	}
	var result map[string]interface{}
	if json.Unmarshal(data, &result) == nil {
		if result["video_url"] == nil {
			if video, ok := result["video"].(map[string]interface{}); ok {
				if videoURL, _ := video["url"].(string); videoURL != "" {
					result["video_url"] = videoURL
					result["backend_used"] = "fal-ltx-fallback"
					return json.Marshal(result)
				}
			}
		}
	}
	return data, nil
}

func callOpenPathsVideo(method, endpoint string, body []byte) ([]byte, int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 95*time.Second)
	defer cancel()
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, reader)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Authorization", "Bearer "+openPathsAPIKey)
	req.Header.Set("Content-Type", "application/json")
	resp, err := backendClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, resp.StatusCode, err
	}
	if resp.StatusCode >= 400 {
		return nil, resp.StatusCode, fmt.Errorf("OpenPaths returned %d: %s", resp.StatusCode, strings.TrimSpace(string(data)))
	}
	return data, resp.StatusCode, nil
}

// optimizeGeneratedVideo converts a provider video to AV1 WebM on this host and
// publishes it to the configured ManifoldGen R2 origin. A provider result is still
// returned if optimization fails, so a completed generation is never discarded.
func optimizeGeneratedVideo(req ServiceUsageRequest, user *User, result []byte) []byte {
	if user == nil {
		return result
	}
	switch req.Service {
	case "video_generate", "h3_video", "video_restyle", "character_animation", "ltx_video", "studio_upscale":
	default:
		return result
	}
	var payload map[string]interface{}
	if err := json.Unmarshal(result, &payload); err != nil {
		return result
	}
	source, _ := payload["video_url"].(string)
	if source == "" {
		if nested, ok := payload["result"].(map[string]interface{}); ok {
			source, _ = nested["video_url"].(string)
		}
	}
	if source == "" {
		if u, ok := payload["url"].(string); ok {
			source = u
			payload["video_url"] = u
		}
	}
	if source == "" {
		return result
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Minute)
	defer cancel()
	optimizedURL, optimizedBytes, sourceBytes, err := transcodeAndUploadAV1(ctx, source, user.ID, req.Service == "h3_video")
	if err != nil {
		log.Printf("video AV1 optimization failed for user=%s: %v", user.ID, err)
		payload["optimization_warning"] = "The generated video is available, but AV1 optimization failed."
		updated, _ := json.Marshal(payload)
		return updated
	}
	payload["original_video_url"] = source
	payload["video_url"] = optimizedURL
	payload["output_format"] = "webm"
	payload["codec"] = "av1"
	payload["bytes"] = optimizedBytes
	payload["original_bytes"] = sourceBytes
	updated, _ := json.Marshal(payload)
	return updated
}

func transcodeAndUploadAV1(ctx context.Context, sourceURL, userID string, h3 bool) (string, int64, int64, error) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		return "", 0, 0, fmt.Errorf("ffmpeg is not available")
	}
	tmp, err := os.MkdirTemp("", "manifoldgen-video-av1-*")
	if err != nil {
		return "", 0, 0, err
	}
	defer os.RemoveAll(tmp)
	inputPath := filepath.Join(tmp, "source.mp4")
	outputPath := filepath.Join(tmp, "optimized.webm")
	profile := compactAV1
	if h3 {
		profile = h3AV1
	}
	if h3 && strings.HasSuffix(strings.ToLower(strings.SplitN(sourceURL, "?", 2)[0]), ".webm") {
		sourceBytes, err := downloadGeneratedVideo(ctx, sourceURL, inputPath)
		if err != nil {
			return "", 0, 0, err
		}
		if !remuxH3WebM(ctx, inputPath, outputPath) {
			if err := profile.encodeAV1WebM(ctx, inputPath, outputPath); err != nil {
				return "", 0, sourceBytes, err
			}
		}
		return uploadOptimizedVideo(ctx, outputPath, userID, sourceBytes)
	}
	sourceBytes, streamErr, err := profile.downloadAndEncodeGeneratedVideo(ctx, sourceURL, inputPath, outputPath)
	if err != nil {
		return "", 0, 0, err
	}
	if streamErr != nil {
		log.Printf("video AV1 stream encode fell back to file encode: %v", streamErr)
		if err := profile.encodeAV1WebM(ctx, inputPath, outputPath); err != nil {
			return "", 0, sourceBytes, err
		}
	}
	return uploadOptimizedVideo(ctx, outputPath, userID, sourceBytes)
}

func uploadOptimizedVideo(ctx context.Context, outputPath, userID string, sourceBytes int64) (string, int64, int64, error) {
	info, err := os.Stat(outputPath)
	if err != nil || info.Size() == 0 {
		return "", 0, sourceBytes, fmt.Errorf("AV1 encoder produced no output")
	}
	publicURL, err := uploadAV1ToR2(ctx, outputPath, userID)
	if err != nil {
		return "", 0, sourceBytes, err
	}
	return publicURL, info.Size(), sourceBytes, nil
}

func openGeneratedVideo(ctx context.Context, sourceURL string) (*http.Response, error) {
	parsed, err := url.Parse(sourceURL)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return nil, fmt.Errorf("generated video URL must be public http(s)")
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, sourceURL, nil)
	resp, err := backendClient.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 300 {
		resp.Body.Close()
		return nil, fmt.Errorf("video download returned %d", resp.StatusCode)
	}
	return resp, nil
}

// downloadAndEncodeGeneratedVideo saves the source to destination while
// encoding it to outputPath. err is a download failure; streamErr means the
// download is complete but the encode must be retried from destination.
func (p av1Profile) downloadAndEncodeGeneratedVideo(ctx context.Context, sourceURL, destination, outputPath string) (n int64, streamErr, err error) {
	resp, err := openGeneratedVideo(ctx, sourceURL)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	out, err := os.Create(destination)
	if err != nil {
		return 0, nil, err
	}
	n, streamErr = p.encodeAV1WebMStream(ctx, io.LimitReader(resp.Body, maxGeneratedVideoBytes+1), out, outputPath)
	if closeErr := out.Close(); closeErr != nil {
		return n, nil, closeErr
	}
	if n > maxGeneratedVideoBytes {
		return n, nil, fmt.Errorf("generated video exceeds 256 MiB")
	}
	if ctxErr := ctx.Err(); ctxErr != nil {
		return n, nil, ctxErr
	}
	return n, streamErr, nil
}

func downloadGeneratedVideo(ctx context.Context, sourceURL, destination string) (int64, error) {
	resp, err := openGeneratedVideo(ctx, sourceURL)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	out, err := os.Create(destination)
	if err != nil {
		return 0, err
	}
	defer out.Close()
	n, err := io.Copy(out, io.LimitReader(resp.Body, maxGeneratedVideoBytes+1))
	if err != nil {
		return 0, err
	}
	if n > maxGeneratedVideoBytes {
		return 0, fmt.Errorf("generated video exceeds 256 MiB")
	}
	return n, nil
}

func uploadAV1ToR2(ctx context.Context, filename, userID string) (string, error) {
	shortID := sanitizeUploadName(userID)
	if len(shortID) > 12 {
		shortID = shortID[:12]
	}
	objectKey := fmt.Sprintf("%s/%s/videos/%s.webm", strings.TrimSuffix(r2PathPrefix, "/"), shortID, newUUID())
	uploadURL, err := presignR2PutObject(objectKey, "video/webm", 900)
	if err != nil {
		return "", err
	}
	f, err := os.Open(filename)
	if err != nil {
		return "", err
	}
	defer f.Close()
	// R2 presigned PUTs reject chunked uploads with 411. Go only infers
	// Content-Length for in-memory readers, so set it from the file size.
	info, err := f.Stat()
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, uploadURL, f)
	if err != nil {
		return "", err
	}
	req.ContentLength = info.Size()
	req.Header.Set("Content-Type", "video/webm")
	resp, err := backendClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return "", fmt.Errorf("R2 video upload returned %d: %s", resp.StatusCode, tailOutput(body))
	}
	return fmt.Sprintf("https://%s/%s", r2PublicHost, objectKey), nil
}

func tailOutput(output []byte) string {
	if len(output) > 700 {
		output = output[len(output)-700:]
	}
	return strings.TrimSpace(string(output))
}
