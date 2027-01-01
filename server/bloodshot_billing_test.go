package main

import (
	"math"
	"testing"
)

func TestBloodshotBilling(t *testing.T) {
	state := &dramatizeJobState{Shots: []dramatizeShotResult{{Shot: DramatizeShot{Seconds: 5}, ImageURL: "still", ClipURL: "clip"}}}
	charge := func() float64 { return trailerRenderedUSD(state) }
	full := charge()
	state.Shots[0].Error = "failed"
	still := charge()
	if !(full > still && still > 0) {
		t.Fatalf("full=%v still=%v", full, still)
	}
	state.Shots[0].Regenerations = 1
	repair := charge()
	if repair <= still {
		t.Fatal("repair was free")
	}
	state.AudioURL = "music"
	if charge() <= repair {
		t.Fatal("generated music was free")
	}
	state.Request.SoundtrackURL = "provided"
	state.SpeechUSD = .05
	if math.Abs(charge()-repair-.05) > 1e-8 {
		t.Fatal("wrong speech or uploaded soundtrack charge")
	}
	state.Request.Sketch = true
	state.Shots[0].Error = ""
	state.SpeechUSD = 0
	sketch := charge()
	state.Shots[0].ClipURL = ""
	if charge() != sketch || sketch <= 0 {
		t.Fatal("sketch must be charged without H3")
	}
}
