package main

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func framemd5(t *testing.T, path string) []byte {
	t.Helper()
	out, err := exec.Command("ffmpeg", "-v", "error", "-i", path, "-f", "framemd5", "-").Output()
	if err != nil {
		t.Fatalf("framemd5 %s: %v", path, err)
	}
	return out
}

func TestStreamedAV1EncodeMatchesFileEncode(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg unavailable")
	}
	dir := t.TempDir()
	for _, tc := range []struct {
		name      string
		faststart bool
		profile   av1Profile
	}{{"faststart", true, compactAV1}, {"moov-at-end", false, compactAV1},
		{"h3-faststart", true, h3AV1}, {"h3-moov-at-end", false, h3AV1}} {
		t.Run(tc.name, func(t *testing.T) {
			src := filepath.Join(dir, tc.name+".mp4")
			args := []string{"-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac"}
			if tc.faststart {
				args = append(args, "-movflags", "+faststart")
			}
			if out, err := exec.Command("ffmpeg", append(args, src)...).CombinedOutput(); err != nil {
				t.Skipf("ffmpeg cannot build fixture: %s", tailOutput(out))
			}
			ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
			defer cancel()
			ref := filepath.Join(dir, tc.name+"-ref.webm")
			if err := tc.profile.encodeAV1WebM(ctx, src, ref); err != nil {
				t.Skipf("no AV1 encoder: %v", err)
			}
			body, _ := os.ReadFile(src)
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				for i := 0; i < len(body); i += 64 << 10 {
					end := min(i+64<<10, len(body))
					_, _ = w.Write(body[i:end])
					w.(http.Flusher).Flush()
				}
			}))
			defer srv.Close()
			spool, out := filepath.Join(dir, tc.name+"-spool.mp4"), filepath.Join(dir, tc.name+"-out.webm")
			n, streamErr, err := tc.profile.downloadAndEncodeGeneratedVideo(ctx, srv.URL+"/v.mp4", spool, out)
			if err != nil {
				t.Fatal(err)
			}
			got, _ := os.ReadFile(spool)
			if n != int64(len(body)) || !bytes.Equal(got, body) {
				t.Fatalf("spool has %d bytes, want exact %d-byte source", n, len(body))
			}
			if tc.faststart && streamErr != nil {
				t.Fatalf("faststart stream encode failed: %v", streamErr)
			}
			if streamErr != nil {
				if err := tc.profile.encodeAV1WebM(ctx, spool, out); err != nil {
					t.Fatal(err)
				}
			}
			if !bytes.Equal(framemd5(t, out), framemd5(t, ref)) {
				t.Fatal("streamed encode decodes differently from file encode")
			}
		})
	}
}
