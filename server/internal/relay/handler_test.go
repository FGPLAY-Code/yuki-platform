package relay

import (
	"encoding/json"
	"testing"
)

func TestEstimateTextTokens(t *testing.T) {
	cases := []struct {
		text string
		min  int
		max  int
	}{
		{"", 0, 0},
		{"hello world", 2, 4},
		{"你好", 2, 2},
		{"你好，世界", 4, 4},
	}
	for _, tc := range cases {
		got := estimateTextTokens(tc.text)
		if got < tc.min || got > tc.max {
			t.Fatalf("estimateTextTokens(%q)=%d want [%d,%d]", tc.text, got, tc.min, tc.max)
		}
	}
}

func TestEstimatePromptTokens(t *testing.T) {
	messages := []chatMessage{
		{Role: "system", Content: "You are Yuki."},
		{Role: "user", Content: "你好"},
	}
	got := estimatePromptTokens(messages)
	if got < 6 {
		t.Fatalf("prompt estimate too small: %d", got)
	}

	multi := []chatMessage{
		{Role: "user", Content: []any{
			map[string]any{"type": "text", "text": "describe this image"},
			map[string]any{"type": "image_url", "image_url": map[string]any{
				"url": "data:image/png;base64,AAAA",
			}},
		}},
	}
	if got := estimatePromptTokens(multi); got < imagePromptTokens {
		t.Fatalf("image prompt estimate = %d, want >= %d", got, imagePromptTokens)
	}
}

func TestUpstreamURL(t *testing.T) {
	cases := map[string]string{
		"https://api.openai.com":    "https://api.openai.com/v1/chat/completions",
		"https://api.openai.com/v1": "https://api.openai.com/v1/chat/completions",
	}
	for base, want := range cases {
		got, err := upstreamURL(base, "/chat/completions")
		if err != nil {
			t.Fatalf("upstreamURL(%q): %v", base, err)
		}
		if got != want {
			t.Fatalf("upstreamURL(%q)=%q want %q", base, got, want)
		}
	}
}

func TestRewriteModel(t *testing.T) {
	body := []byte(`{"id":"x","model":"gpt-4o-upstream","choices":[]}`)
	updated := rewriteModel(body, "gpt-4o")
	var obj map[string]any
	if err := json.Unmarshal(updated, &obj); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if obj["model"] != "gpt-4o" {
		t.Fatalf("model not rewritten: %v", obj["model"])
	}
	if rewriteModel([]byte("not json"), "gpt-4o") != nil {
		t.Fatal("invalid json should return nil")
	}
}

func TestPromptUpperBound(t *testing.T) {
	if got := promptUpperBound(10, nil); got != 10+promptOverheadTokens {
		t.Fatalf("plain upper bound = %d", got)
	}
	withTools := map[string]any{
		"tools": []any{map[string]any{
			"type": "function",
			"function": map[string]any{
				"name":        "get_weather",
				"description": "Return the weather for a city",
			},
		}},
	}
	if got := promptUpperBound(10, withTools); got <= 10+promptOverheadTokens {
		t.Fatalf("tools should add overhead, got %d", got)
	}
}
