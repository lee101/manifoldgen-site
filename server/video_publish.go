package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const finalVideoEncodeTimeout = 10 * time.Minute

type av1Profile struct {
	quality, audioRate string
}

var compactAV1 = av1Profile{"38", "96k"}

// H3 masters can already be compressed. Spend more bits on facial motion
// and speech when packet copy isn't possible.
var h3AV1 = av1Profile{"30", "128k"}

// av1EncodeArgs writes a small AV1 + Opus WebM. NVENC is tried first; the
// measured lp=8, preset-10 SVT-AV1 fallback stays under 2 GiB at 2K while
// remaining faster than realtime on many-core hosts.
func (p av1Profile) av1EncodeArgs(input string, nvenc bool) []string {
	args := []string{"-y", "-i", input, "-map", "0:v:0", "-map", "0:a?"}
	if nvenc {
		args = append(args, "-c:v", "av1_nvenc", "-preset", "p5", "-tune", "hq", "-rc", "vbr", "-cq", p.quality, "-b:v", "0")
	} else {
		args = append(args, "-c:v", "libsvtav1", "-crf", p.quality, "-preset", "10", "-svtav1-params", "lp=8")
	}
	return append(args, "-pix_fmt", "yuv420p", "-c:a", "libopus", "-b:a", p.audioRate)
}

func encodeAV1WebM(ctx context.Context, inputPath, outputPath string) error {
	return compactAV1.encodeAV1WebM(ctx, inputPath, outputPath)
}

func (p av1Profile) encodeAV1WebM(ctx context.Context, inputPath, outputPath string) error {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		return fmt.Errorf("ffmpeg is not available")
	}
	output, err := exec.CommandContext(ctx, "ffmpeg", append(p.av1EncodeArgs(inputPath, true), outputPath)...).CombinedOutput()
	if err == nil {
		return nil
	}
	if fallbackOut, fallbackErr := exec.CommandContext(ctx, "ffmpeg", append(p.av1EncodeArgs(inputPath, false), outputPath)...).CombinedOutput(); fallbackErr != nil {
		return fmt.Errorf("AV1 encode failed: %s; fallback: %s", tailOutput(output), tailOutput(fallbackOut))
	}
	return nil
}

// encodeAV1WebMStream runs the NVENC encode while src is still arriving,
// overlapping download and encode for faststart MP4s. Every byte of src is
// also written to spool, so a failed stream (moov at the end, no NVENC) can be
// retried from disk by encodeAV1WebM. It returns the bytes read from src.
func (p av1Profile) encodeAV1WebMStream(ctx context.Context, src io.Reader, spool io.Writer, outputPath string) (int64, error) {
	counted := &countingWriter{w: spool}
	tee := io.TeeReader(src, counted)
	cmd := exec.CommandContext(ctx, "ffmpeg", append(p.av1EncodeArgs("pipe:0", true), outputPath)...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return 0, err
	}
	if err = cmd.Start(); err != nil {
		_, copyErr := io.Copy(io.Discard, tee)
		return counted.n, errors.Join(err, copyErr)
	}
	fed := make(chan struct{})
	go func() {
		_, _ = io.Copy(stdin, tee)
		_ = stdin.Close()
		close(fed)
	}()
	waitErr := cmd.Wait()
	<-fed
	if _, copyErr := io.Copy(io.Discard, tee); copyErr != nil {
		return counted.n, copyErr
	}
	if waitErr != nil {
		return counted.n, fmt.Errorf("streamed AV1 encode: %v: %s", waitErr, tailOutput(stderr.Bytes()))
	}
	return counted.n, nil
}

type countingWriter struct {
	w io.Writer
	n int64
}

func (c *countingWriter) Write(p []byte) (int, error) {
	n, err := c.w.Write(p)
	c.n += int64(n)
	return n, err
}

// publishFinalVideo stores a finished job video as compact AV1 WebM. Users who
// want MP4 convert locally in the browser, so the bucket never holds the large
// H.264 master. If encoding or upload fails, fallback publishes the MP4 so a
// completed job is never lost.
func publishFinalVideo(ctx context.Context, mp4Path, userID string, fallback func() (string, error)) (string, error) {
	encodeCtx, cancel := context.WithTimeout(ctx, finalVideoEncodeTimeout)
	defer cancel()
	dir, err := os.MkdirTemp("", "manifoldgen-final-av1-*")
	if err == nil {
		defer os.RemoveAll(dir)
		webm := filepath.Join(dir, "final.webm")
		if err = encodeAV1WebM(encodeCtx, mp4Path, webm); err == nil {
			var info os.FileInfo
			if info, err = os.Stat(webm); err == nil && info.Size() > 0 {
				var publicURL string
				if publicURL, err = uploadAV1ToR2(ctx, webm, userID); err == nil {
					return publicURL, nil
				}
			}
		}
	}
	log.Printf("final video AV1 publish failed for user=%s, publishing MP4: %v", userID, err)
	return fallback()
}

func finalVideoFormat(videoURL string) string {
	if strings.HasSuffix(strings.ToLower(strings.SplitN(videoURL, "?", 2)[0]), ".webm") {
		return "webm/av1+opus"
	}
	return "mp4/h264+aac"
}
