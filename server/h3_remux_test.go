package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestH3CopyEligible(t *testing.T) {
	const probe = `{"streams":[{"codec_name":"av1","codec_type":"video","pix_fmt":"yuv420p"},{"codec_name":"opus","codec_type":"audio","channels":2}],"format":{"format_name":"matroska,webm","duration":"5.2"}}`
	if h3MuxPlan([]byte(probe), 3_000_000) != h3CopyAV || h3MuxPlan([]byte(probe), 20_000_000) != h3FullEncode {
		t.Fatal("unexpected bitrate eligibility")
	}
	for _, key := range []string{"av1", "opus", "yuv420p", "matroska,webm", "5.2", "channels", "audio"} {
		if h3MuxPlan([]byte(strings.Replace(probe, key, "unknown", 1)), 300_000) != h3FullEncode {
			t.Fatal(key)
		}
	}
}

func TestH3RemuxFixtures(t *testing.T) {
	root := os.Getenv("H3_REMUX_FIXTURES")
	if root == "" {
		t.Skip("set H3_REMUX_FIXTURES for real H3 clips")
	}
	files, err := filepath.Glob(filepath.Join(root, "pika6_native_*.webm"))
	if err != nil || len(files) == 0 {
		t.Fatal("no fixtures")
	}
	dst := t.TempDir()
	hash := func(path string) string {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		out, err := exec.CommandContext(ctx, "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-threads", "2", "-i", path, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "rawvideo", "-threads:v", "1", "-fps_mode", "passthrough", "-c:a", "pcm_f32le", "-f", "streamhash", "-hash", "sha256", "-").Output()
		if err != nil || strings.Count(string(out), "SHA256=") != 2 {
			t.Fatalf("decode %s: %v", path, err)
		}
		return string(out)
	}
	for _, src := range files {
		output := filepath.Join(dst, filepath.Base(src))
		start := time.Now()
		if !remuxH3WebM(context.Background(), src, output) {
			t.Fatal(src)
		}
		t.Log(filepath.Base(src), time.Since(start))
		if hash(src) != hash(output) {
			t.Fatal("decoded streams changed", src)
		}
	}
}

func TestH3MuxModes(t *testing.T) {
	const video = `{"codec_name":"av1","codec_type":"video","pix_fmt":"yuv420p"}`
	for tracks, want := range map[string]h3MuxMode{
		video:               h3Silent,
		video + "," + video: h3FullEncode,
		video + `,{"codec_type":"audio","channels":1,"codec_name":"vorbis"}`:    h3EncodeAudio,
		video + `,{"codec_type":"audio","channels":2,"codec_name":"pcm_s16le"}`: h3EncodeAudio,
		video + `,{"codec_type":"audio","channels":6,"codec_name":"aac"}`:       h3FullEncode,
		video + `,{"codec_type":"subtitle","codec_name":"text"}`:                h3FullEncode,
	} {
		probe := `{"streams":[` + tracks + `],"format":{"format_name":"matroska,webm","duration":"3"}}`
		if got := h3MuxPlan([]byte(probe), 600000); got != want {
			t.Errorf("%s: got %v, want %v", tracks, got, want)
		}
	}
}

func TestH3AlternateAudioFixtures(t *testing.T) {
	root := os.Getenv("H3_VOICE_FIXTURES")
	if root == "" {
		t.Skip("set H3_VOICE_FIXTURES for silent.webm and voice.webm")
	}
	for _, name := range []string{"silent.webm", "voice.webm"} {
		src, dst := filepath.Join(root, name), filepath.Join(t.TempDir(), name)
		start := time.Now()
		if !remuxH3WebM(context.Background(), src, dst) {
			t.Fatal(name)
		}
		t.Log(name, time.Since(start))
		hash := func(file string) string {
			out, err := exec.Command("ffmpeg", "-v", "error", "-i", file, "-map", "0:v:0", "-c:v", "copy", "-f", "streamhash", "-").Output()
			if err != nil || len(out) == 0 {
				t.Fatal(err)
			}
			return string(out)
		}
		if hash(src) != hash(dst) {
			t.Fatal("AV1 packets changed")
		}
		audio, err := exec.Command("ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_name", "-of", "csv=p=0", dst).Output()
		if err != nil || (name == "silent.webm" && len(audio) != 0) || (name == "voice.webm" && strings.TrimSpace(string(audio)) != "opus") {
			t.Fatalf("%s: %q %v", name, audio, err)
		}
	}
}
