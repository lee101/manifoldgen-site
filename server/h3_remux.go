package main

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"strconv"
	"time"
)

type h3MuxMode uint8

const (
	h3FullEncode h3MuxMode = iota
	h3Silent
	h3CopyAV
	h3EncodeAudio
)

// Restrict packet copy to finished, compact H3 outputs. A URL extension
// doesn't establish the container or codecs, and MP4 masters still need encoding.
func h3MuxPlan(probe []byte, size int64) h3MuxMode {
	var info struct {
		Format struct {
			Name     string `json:"format_name"`
			Duration string
		}
		Streams []struct {
			Type     string `json:"codec_type"`
			Codec    string `json:"codec_name"`
			Pixels   string `json:"pix_fmt"`
			Channels int
		}
	}
	if json.Unmarshal(probe, &info) != nil || info.Format.Name != "matroska,webm" || len(info.Streams) < 1 || len(info.Streams) > 2 {
		return h3FullEncode
	}
	duration, err := strconv.ParseFloat(info.Format.Duration, 64)
	if err != nil || !(duration > 0 && duration <= 600) || size <= 0 || float64(size) > duration*1_500_000 {
		return h3FullEncode
	}
	v := info.Streams[0]
	if v.Type != "video" || v.Codec != "av1" || v.Pixels != "yuv420p" {
		return h3FullEncode
	}
	if len(info.Streams) == 1 {
		return h3Silent
	}
	a := info.Streams[1]
	if a.Type != "audio" || a.Channels < 1 || a.Channels > 2 {
		return h3FullEncode
	}
	switch a.Codec {
	case "opus":
		return h3CopyAV
	case "vorbis", "pcm_s16le", "pcm_s24le", "flac", "aac":
		return h3EncodeAudio
	}
	return h3FullEncode
}

func remuxH3WebM(parent context.Context, src, dst string) bool {
	ctx, cancel := context.WithTimeout(parent, 20*time.Second)
	defer cancel()
	st, err := os.Stat(src)
	if err != nil {
		return false
	}
	probe, err := exec.CommandContext(ctx, "ffprobe", "-v", "error", "-protocol_whitelist", "file",
		"-f", "matroska", "-show_entries", "stream=codec_name,codec_type,pix_fmt,channels:format=format_name,duration",
		"-of", "json", src).Output()
	if err != nil {
		return false
	}
	mode := h3MuxPlan(probe, st.Size())
	if mode == h3FullEncode {
		return false
	}
	args := []string{"-v", "error", "-nostdin", "-xerror", "-y",
		"-protocol_whitelist", "file", "-f", "matroska", "-i", src, "-map", "0:v:0",
		"-map_metadata", "-1", "-map_chapters", "-1", "-c:v", "copy"}
	switch mode {
	case h3CopyAV:
		args = append(args, "-map", "0:a:0", "-c:a", "copy")
	case h3EncodeAudio:
		args = append(args, "-map", "0:a:0", "-c:a", "libopus", "-b:a", h3AV1.audioRate, "-ar", "48000", "-vbr", "on")
	}
	args = append(args, "-abort_on", "empty_output_stream", dst)
	return exec.CommandContext(ctx, "ffmpeg", args...).Run() == nil
}
