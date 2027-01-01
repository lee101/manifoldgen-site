package main

import (
	"strings"
	"testing"
)

func TestH3DialoguePrompt(t *testing.T) {
	const line = `She whispers, “Already?” He replies: "Yes."`
	req := ServiceUsageRequest{Prompt: line}
	want := line + "\n" + h3DialogueDirection
	for _, payload := range []map[string]interface{}{appNZH3Input(req), h3FalPayload(req)} {
		if payload["prompt"] != want {
			t.Fatal(payload["prompt"])
		}
	}
	off := false
	for _, r := range []ServiceUsageRequest{
		{Prompt: want}, {Prompt: line, Structured: &off}, {Prompt: line, IncludeAudio: &off},
		{Prompt: line, Size: "audio"}, {Prompt: line, AudioURL: "voice.wav"},
		{Prompt: line, PromptExpansionMode: "disabled"},
		{Prompt: `A sign says "Exit"`}, {Prompt: `The narrator says "Listen"`},
		{Prompt: `An actor holding "The Book"`},
	} {
		if got := h3RenderPrompt(r); got != r.Prompt {
			t.Fatal(got)
		}
	}
}

func TestH3EncodeProfile(t *testing.T) {
	for _, nv := range []bool{true, false} {
		flag := "-crf"
		if nv {
			flag = "-cq"
		}
		for _, tc := range []struct {
			p       av1Profile
			q, rate string
		}{{compactAV1, "38", "96k"}, {h3AV1, "30", "128k"}} {
			args := strings.Join(tc.p.av1EncodeArgs("pipe:0", nv), " ")
			if !strings.Contains(args, flag+" "+tc.q+" ") || !strings.Contains(args, "-b:a "+tc.rate) {
				t.Fatal(args)
			}
		}
	}
}

func TestH3Narration(t *testing.T) {
	const line = "River at dusk.\nVoice-over: “The letter came back.”"
	req := ServiceUsageRequest{Prompt: line}
	want := line + "\n" + h3NarrationDirection
	for _, payload := range []map[string]interface{}{appNZH3Input(req), h3FalPayload(req)} {
		if payload["prompt"] != want {
			t.Fatal(payload["prompt"])
		}
	}
	off := false
	for _, r := range []ServiceUsageRequest{
		{Prompt: want}, {Prompt: line, IncludeAudio: &off}, {Prompt: line, Structured: &off},
		{Prompt: line, AudioURL: "read.wav"}, {Prompt: line, PromptExpansionMode: "disabled"},
		{Prompt: "Silent film.\n" + line}, {Prompt: line + "\nShe says “Wait.”"}, {Prompt: line + "\nNarrator: “Again.”"},
	} {
		if got := h3RenderPrompt(r); got != r.Prompt {
			t.Fatal(got)
		}
	}
}
