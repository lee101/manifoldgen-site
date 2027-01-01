package main

import (
	"regexp"
	"strings"
)

var h3QuotedSpeech = regexp.MustCompile(`(?i)\b(?:says?|asks?|repl(?:y|ies)|whispers?|shouts?|dialogue|dialog)\b[,:\s]*("[^"\n]+"|“[^”\n]+”)`)

var h3NonSpeaker = regexp.MustCompile(`(?i)\b(?:voice[- ]?over|off[- ]?(?:screen|camera)|narrat(?:or|ion)|silent film|no (?:speech|dialogue)|(?:sign|poster|text|caption|title|screen|shirt|banner|label|billboard)\s+says?)\b`)

const h3DialogueDirection = "Keep each speaker's facial features stable and lip movements synchronized to their own words. Speak the quoted lines exactly once in the original language, with natural pauses and clear voices above the background."

func h3RenderPrompt(req ServiceUsageRequest) string {
	prompt := req.Prompt
	if req.Size == "audio" || req.AudioURL != "" || (req.IncludeAudio != nil && !*req.IncludeAudio) ||
		(req.Structured != nil && !*req.Structured) || strings.EqualFold(strings.TrimSpace(req.PromptExpansionMode), "disabled") {
		return prompt
	}
	// A fallback may rebuild the request from a previous provider's payload.
	if strings.Contains(prompt, h3DialogueDirection) || strings.Contains(prompt, h3NarrationDirection) {
		return prompt
	}
	if h3Narration.MatchString(prompt) && !h3QuotedSpeech.MatchString(prompt) && !h3NoVoice.MatchString(prompt) &&
		strings.Count(prompt, `"`)+strings.Count(prompt, "“")+strings.Count(prompt, "”") == 2 {
		return prompt + "\n" + h3NarrationDirection
	}
	if !h3QuotedSpeech.MatchString(prompt) || h3NonSpeaker.MatchString(prompt) {
		return prompt
	}
	return prompt + "\n" + h3DialogueDirection
}

// Explicit voice-over labels distinguish narration from quoted signs, dialogue
// and prose that merely mentions a narrator.
var h3Narration = regexp.MustCompile(`(?im)^[ \t]*(?:off[- ]?screen[ \t]+)?(?:narrator|narration|voice[- ]?over)[ \t]*:[ \t]*(?:"[^"\n]+"|“[^”\n]+”)[ \t]*$`)
var h3NoVoice = regexp.MustCompile(`(?i)\b(?:silent|mute|no (?:speech|audio|voices?|dialogue|narration|voice[- ]?over))\b`)

const h3NarrationDirection = "Use one consistent off-screen narrator. Read the quoted narration once in its original language, with clear consonants, natural pauses and a close, dry voice. Keep ambience low beneath the words. No added speech or lip movement."
