package relay

import (
	"encoding/json"
	"strings"
	"testing"

	"yuki-platform/internal/model"
)

func baseChatRequest() map[string]any {
	return map[string]any{
		"model": "gpt-4o",
		"messages": []any{
			map[string]any{"role": "system", "content": "You are Yuki."},
			map[string]any{"role": "user", "content": "你好"},
			map[string]any{"role": "assistant", "content": "你好，我是 Yuki。"},
			map[string]any{"role": "user", "content": "继续"},
		},
		"max_tokens":  256,
		"temperature": 0.3,
		"stream":      true,
	}
}

func TestPrepareClaudeChat(t *testing.T) {
	req := baseChatRequest()
	ch := &model.Channel{Type: model.ChannelTypeClaude, BaseURL: "https://api.anthropic.com"}
	prep, err := prepareChatUpstream(ch, "sk-ant", "claude-sonnet-4", req, true, 4096)
	if err != nil {
		t.Fatalf("prepare: %v", err)
	}
	if prep.URL != "https://api.anthropic.com/v1/messages" {
		t.Fatalf("unexpected url %q", prep.URL)
	}
	if prep.Headers["x-api-key"] != "sk-ant" || prep.Headers["anthropic-version"] == "" {
		t.Fatalf("missing anthropic headers: %v", prep.Headers)
	}
	var body map[string]any
	if err := json.Unmarshal(prep.Body, &body); err != nil {
		t.Fatalf("body: %v", err)
	}
	if body["model"] != "claude-sonnet-4" || body["max_tokens"].(float64) != 256 {
		t.Fatalf("unexpected body: %v", body)
	}
	if body["system"] != "You are Yuki." || body["stream"] != true {
		t.Fatalf("unexpected system/stream: %v", body)
	}
	msgs, _ := body["messages"].([]any)
	if len(msgs) != 3 {
		t.Fatalf("system message should be hoisted, got %d messages", len(msgs))
	}
	if first := msgs[0].(map[string]any); first["role"] != "user" {
		t.Fatalf("first message role: %v", first["role"])
	}
}

func TestClaudeResponseToOpenAI(t *testing.T) {
	raw := []byte(`{
		"id":"msg_123","type":"message","role":"assistant","model":"claude-upstream",
		"content":[{"type":"text","text":"你好，"},{"type":"text","text":"世界"}],
		"stop_reason":"end_turn",
		"usage":{"input_tokens":11,"output_tokens":7}
	}`)
	out, usage, content, err := convertClaudeResponse(raw, "claude-sonnet-4")
	if err != nil {
		t.Fatalf("convert: %v", err)
	}
	if content != "你好，世界" {
		t.Fatalf("content=%q", content)
	}
	if usage.PromptTokens != 11 || usage.CompletionTokens != 7 || usage.TotalTokens != 18 {
		t.Fatalf("usage=%+v", usage)
	}
	var obj map[string]any
	if err := json.Unmarshal(out, &obj); err != nil {
		t.Fatalf("out: %v", err)
	}
	if obj["model"] != "claude-sonnet-4" || obj["object"] != "chat.completion" {
		t.Fatalf("unexpected object: %v", obj)
	}
	choice := obj["choices"].([]any)[0].(map[string]any)
	if choice["finish_reason"] != "stop" {
		t.Fatalf("finish_reason=%v", choice["finish_reason"])
	}
}

func TestClaudeStreamTranslator(t *testing.T) {
	tr := newStreamTranslator(model.ChannelTypeClaude, "claude-sonnet-4")
	events := []string{
		`{"type":"message_start","message":{"id":"msg_1","model":"claude-upstream","usage":{"input_tokens":9}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"你"}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"好"}}`,
		`{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":2}}`,
		`{"type":"message_stop"}`,
	}
	var chunks [][]byte
	terminal := false
	for _, event := range events {
		out, done := tr.Translate([]byte(event))
		chunks = append(chunks, out...)
		if done {
			terminal = true
		}
	}
	if !terminal {
		t.Fatal("message_stop should terminate the stream")
	}
	if len(chunks) < 3 {
		t.Fatalf("expected role + text + finish chunks, got %d", len(chunks))
	}
	if tr.Content() != "你好" {
		t.Fatalf("content=%q", tr.Content())
	}
	usage := tr.Usage()
	if usage.PromptTokens != 9 || usage.CompletionTokens != 2 {
		t.Fatalf("usage=%+v", usage)
	}
	final := tr.Final()
	if len(final) != 1 || !strings.Contains(string(final[0]), `"total_tokens":11`) {
		t.Fatalf("unexpected final chunk %s", string(final[0]))
	}
}

func TestPrepareGeminiChat(t *testing.T) {
	req := baseChatRequest()
	ch := &model.Channel{Type: model.ChannelTypeGemini, BaseURL: "https://generativelanguage.googleapis.com"}
	prep, err := prepareChatUpstream(ch, "g-key", "gemini-2.5-pro", req, true, 4096)
	if err != nil {
		t.Fatalf("prepare: %v", err)
	}
	wantURL := "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse"
	if prep.URL != wantURL {
		t.Fatalf("url=%q want %q", prep.URL, wantURL)
	}
	if prep.Headers["x-goog-api-key"] != "g-key" {
		t.Fatalf("headers=%v", prep.Headers)
	}
	var body map[string]any
	if err := json.Unmarshal(prep.Body, &body); err != nil {
		t.Fatalf("body: %v", err)
	}
	contents := body["contents"].([]any)
	if len(contents) != 3 {
		t.Fatalf("expected 3 contents, got %d", len(contents))
	}
	if contents[1].(map[string]any)["role"] != "model" {
		t.Fatalf("assistant should map to model role: %v", contents[1])
	}
	if body["systemInstruction"] == nil || body["generationConfig"] == nil {
		t.Fatalf("missing system/generationConfig: %v", body)
	}
}

func TestGeminiResponseToOpenAI(t *testing.T) {
	raw := []byte(`{
		"candidates":[{"content":{"role":"model","parts":[{"text":"Hi"},{"text":" there"}]},"finishReason":"STOP"}],
		"usageMetadata":{"promptTokenCount":5,"candidatesTokenCount":3,"totalTokenCount":8}
	}`)
	out, usage, content, err := convertGeminiResponse(raw, "gemini-2.5-pro")
	if err != nil {
		t.Fatalf("convert: %v", err)
	}
	if content != "Hi there" || usage.TotalTokens != 8 {
		t.Fatalf("content=%q usage=%+v", content, usage)
	}
	if !strings.Contains(string(out), `"model":"gemini-2.5-pro"`) {
		t.Fatalf("model not rewritten: %s", out)
	}
}

func TestGeminiStreamTranslator(t *testing.T) {
	tr := newStreamTranslator(model.ChannelTypeGemini, "gemini-2.5-flash")
	first := []byte(`{"candidates":[{"content":{"parts":[{"text":"Hel"}]}}]}`)
	second := []byte(`{"candidates":[{"content":{"parts":[{"text":"lo"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":2,"candidatesTokenCount":2}}`)
	var chunks [][]byte
	out, _ := tr.Translate(first)
	chunks = append(chunks, out...)
	out, _ = tr.Translate(second)
	chunks = append(chunks, out...)
	if len(chunks) < 3 {
		t.Fatalf("expected role + text + finish chunks, got %d", len(chunks))
	}
	if tr.Content() != "Hello" {
		t.Fatalf("content=%q", tr.Content())
	}
	if tr.Usage().PromptTokens != 2 || tr.Usage().CompletionTokens != 2 {
		t.Fatalf("usage=%+v", tr.Usage())
	}
	if final := tr.Final(); len(final) != 1 || !strings.Contains(string(final[0]), `"total_tokens":4`) {
		t.Fatalf("unexpected final: %s", string(final[0]))
	}
}

func TestAzurePreparedRequest(t *testing.T) {
	ch := &model.Channel{Type: model.ChannelTypeAzure, BaseURL: "https://demo.openai.azure.com"}
	prep, err := prepareChatUpstream(ch, "azure-key", "gpt-4o", baseChatRequest(), false, 4096)
	if err != nil {
		t.Fatalf("prepare: %v", err)
	}
	if prep.URL != "https://demo.openai.azure.com/openai/v1/chat/completions" {
		t.Fatalf("url=%q", prep.URL)
	}
	if prep.Headers["api-key"] != "azure-key" {
		t.Fatalf("headers=%v", prep.Headers)
	}
	if _, err := prepareEmbeddingUpstream(ch, "k", "text-embedding-3-large", map[string]any{"input": "x"}); err != nil {
		t.Fatalf("azure embeddings: %v", err)
	}
	if _, err := prepareEmbeddingUpstream(
		&model.Channel{Type: model.ChannelTypeClaude, BaseURL: "https://api.anthropic.com"},
		"k", "m", map[string]any{"input": "x"},
	); err == nil {
		t.Fatal("claude embeddings should be rejected")
	}
}

func TestOpenAIStreamTranslator(t *testing.T) {
	tr := newStreamTranslator(model.ChannelTypeOpenAI, "gpt-4o")
	chunk := []byte(`{"id":"x","model":"upstream","choices":[{"delta":{"content":"hi"}}],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}`)
	out, terminal := tr.Translate(chunk)
	if terminal || len(out) != 1 {
		t.Fatalf("chunks=%d terminal=%v", len(out), terminal)
	}
	if !strings.Contains(string(out[0]), `"model":"gpt-4o"`) {
		t.Fatalf("model not rewritten: %s", out[0])
	}
	if tr.Content() != "hi" || tr.Usage().TotalTokens != 2 {
		t.Fatalf("content=%q usage=%+v", tr.Content(), tr.Usage())
	}
	if _, terminal := tr.Translate([]byte("[DONE]")); !terminal {
		t.Fatal("[DONE] should terminate")
	}
}
