package relay

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"

	"yuki-platform/internal/model"
)

// upstreamRequest 是适配器产出的上游调用描述，屏蔽各厂商的 URL / 鉴权 / 报文差异。
type upstreamRequest struct {
	URL     string
	Headers map[string]string
	Body    []byte
}

func supportsChat(channelType int) bool {
	switch channelType {
	case model.ChannelTypeOpenAI, model.ChannelTypeAzure, model.ChannelTypeClaude,
		model.ChannelTypeGemini, model.ChannelTypeCustom:
		return true
	default:
		return false
	}
}

func supportsEmbeddings(channelType int) bool {
	switch channelType {
	case model.ChannelTypeOpenAI, model.ChannelTypeAzure, model.ChannelTypeCustom:
		return true
	default:
		return false
	}
}

// prepareChatUpstream 将下游 OpenAI chat 请求转换成渠道对应的上游请求。
func prepareChatUpstream(ch *model.Channel, key, upstreamModel string, req map[string]any, stream bool, defaultMaxTokens int) (*upstreamRequest, error) {
	switch ch.Type {
	case model.ChannelTypeOpenAI, model.ChannelTypeCustom:
		body := cloneMap(req)
		body["model"] = upstreamModel
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		target, err := upstreamURL(ch.BaseURL, "/chat/completions")
		if err != nil {
			return nil, err
		}
		return &upstreamRequest{
			URL:     target,
			Body:    encoded,
			Headers: map[string]string{"Authorization": "Bearer " + key},
		}, nil
	case model.ChannelTypeAzure:
		body := cloneMap(req)
		body["model"] = upstreamModel
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		target, err := azureURL(ch.BaseURL, "/chat/completions")
		if err != nil {
			return nil, err
		}
		return &upstreamRequest{
			URL:     target,
			Body:    encoded,
			Headers: map[string]string{"api-key": key},
		}, nil
	case model.ChannelTypeClaude:
		encoded, err := buildClaudeChat(req, upstreamModel, stream, defaultMaxTokens)
		if err != nil {
			return nil, err
		}
		return &upstreamRequest{
			URL:  claudeMessagesURL(ch.BaseURL),
			Body: encoded,
			Headers: map[string]string{
				"x-api-key":         key,
				"anthropic-version": "2023-06-01",
			},
		}, nil
	case model.ChannelTypeGemini:
		target, encoded, err := buildGeminiChat(ch.BaseURL, req, upstreamModel, stream, defaultMaxTokens)
		if err != nil {
			return nil, err
		}
		return &upstreamRequest{
			URL:     target,
			Body:    encoded,
			Headers: map[string]string{"x-goog-api-key": key},
		}, nil
	default:
		return nil, fmt.Errorf("unsupported channel type %d", ch.Type)
	}
}

func prepareEmbeddingUpstream(ch *model.Channel, key, upstreamModel string, req map[string]any) (*upstreamRequest, error) {
	if !supportsEmbeddings(ch.Type) {
		return nil, fmt.Errorf("channel type %d does not support embeddings", ch.Type)
	}
	body := cloneMap(req)
	body["model"] = upstreamModel
	encoded, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	headers := map[string]string{}
	var target string
	switch ch.Type {
	case model.ChannelTypeAzure:
		target, err = azureURL(ch.BaseURL, "/embeddings")
		headers["api-key"] = key
	default:
		target, err = upstreamURL(ch.BaseURL, "/embeddings")
		headers["Authorization"] = "Bearer " + key
	}
	if err != nil {
		return nil, err
	}
	return &upstreamRequest{URL: target, Body: encoded, Headers: headers}, nil
}

// ── Claude ───────────────────────────────────────────────

func claudeMessagesURL(base string) string {
	base = strings.TrimRight(strings.TrimSpace(base), "/")
	if base == "" {
		base = "https://api.anthropic.com"
	}
	if strings.HasSuffix(base, "/v1") {
		return base + "/messages"
	}
	return base + "/v1/messages"
}

func buildClaudeChat(req map[string]any, upstreamModel string, stream bool, defaultMaxTokens int) ([]byte, error) {
	maxTokens := intValue(req["max_completion_tokens"])
	if maxTokens <= 0 {
		maxTokens = intValue(req["max_tokens"])
	}
	if maxTokens <= 0 {
		maxTokens = defaultMaxTokens
	}
	if maxTokens <= 0 {
		maxTokens = 4096
	}
	body := map[string]any{
		"model":      upstreamModel,
		"max_tokens": maxTokens,
		"stream":     stream,
	}

	var systemParts []string
	var messages []map[string]any
	if raw, ok := req["messages"].([]any); ok {
		for _, item := range raw {
			msg, ok := item.(map[string]any)
			if !ok {
				continue
			}
			role, _ := msg["role"].(string)
			switch role {
			case "system", "developer":
				if text := contentText(msg["content"]); text != "" {
					systemParts = append(systemParts, text)
				}
			case "assistant":
				if blocks := claudeBlocks(msg["content"]); len(blocks) > 0 {
					messages = append(messages, map[string]any{"role": "assistant", "content": blocks})
				}
			default: // user / tool / function → user 文本
				if blocks := claudeBlocks(msg["content"]); len(blocks) > 0 {
					messages = append(messages, map[string]any{"role": "user", "content": blocks})
				}
			}
		}
	}
	if len(systemParts) > 0 {
		body["system"] = strings.Join(systemParts, "\n")
	}
	if len(messages) == 0 {
		return nil, errors.New("claude request has no messages")
	}
	body["messages"] = messages

	for _, key := range []string{"temperature", "top_p"} {
		if v, ok := req[key]; ok && v != nil {
			body[key] = v
		}
	}
	if stop, ok := req["stop"]; ok && stop != nil {
		switch v := stop.(type) {
		case string:
			if v != "" {
				body["stop_sequences"] = []string{v}
			}
		case []any:
			body["stop_sequences"] = v
		}
	}
	if v, ok := req["top_k"]; ok && v != nil {
		body["top_k"] = v
	}
	return json.Marshal(body)
}

func claudeBlocks(content any) []map[string]any {
	switch v := content.(type) {
	case string:
		if strings.TrimSpace(v) == "" {
			return nil
		}
		return []map[string]any{{"type": "text", "text": v}}
	case []any:
		out := make([]map[string]any, 0, len(v))
		for _, part := range v {
			m, ok := part.(map[string]any)
			if !ok {
				continue
			}
			typ, _ := m["type"].(string)
			switch typ {
			case "text", "input_text":
				if text, _ := m["text"].(string); text != "" {
					out = append(out, map[string]any{"type": "text", "text": text})
				}
			case "image_url", "input_image":
				if block := claudeImageBlock(m); block != nil {
					out = append(out, block)
				}
			}
		}
		return out
	default:
		if text := contentText(content); text != "" {
			return []map[string]any{{"type": "text", "text": text}}
		}
		return nil
	}
}

func claudeImageBlock(part map[string]any) map[string]any {
	rawURL := ""
	switch v := part["image_url"].(type) {
	case string:
		rawURL = v
	case map[string]any:
		rawURL, _ = v["url"].(string)
	}
	if rawURL == "" {
		return nil
	}
	if strings.HasPrefix(rawURL, "data:") {
		// data:<media-type>;base64,<data>
		header, data, ok := strings.Cut(strings.TrimPrefix(rawURL, "data:"), ",")
		if !ok {
			return nil
		}
		mediaType := strings.TrimSuffix(header, ";base64")
		if mediaType == "" || data == "" {
			return nil
		}
		return map[string]any{
			"type": "image",
			"source": map[string]any{
				"type": "base64", "media_type": mediaType, "data": data,
			},
		}
	}
	// 远程 URL 图床各厂商支持度不一，M2 以文本占位避免上游报错。
	return map[string]any{"type": "text", "text": "[image]"}
}

type claudeUsage struct {
	InputTokens  int `json:"input_tokens"`
	OutputTokens int `json:"output_tokens"`
}

type claudeResponse struct {
	ID         string `json:"id"`
	Model      string `json:"model"`
	StopReason string `json:"stop_reason"`
	Content    []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"content"`
	Usage claudeUsage `json:"usage"`
}

func convertClaudeResponse(body []byte, downstreamModel string) ([]byte, Usage, string, error) {
	var resp claudeResponse
	if err := json.Unmarshal(body, &resp); err != nil {
		return nil, Usage{}, "", fmt.Errorf("decode claude response: %w", err)
	}
	var text strings.Builder
	for _, block := range resp.Content {
		if block.Type == "text" {
			text.WriteString(block.Text)
		}
	}
	usage := Usage{
		PromptTokens:     resp.Usage.InputTokens,
		CompletionTokens: resp.Usage.OutputTokens,
		TotalTokens:      resp.Usage.InputTokens + resp.Usage.OutputTokens,
	}
	finish := openAIFinishReason(resp.StopReason)
	return openAICompletion(resp.ID, downstreamModel, text.String(), finish, usage), usage, text.String(), nil
}

// ── Gemini ───────────────────────────────────────────────

func geminiBaseURL(base string) string {
	base = strings.TrimRight(strings.TrimSpace(base), "/")
	if base == "" {
		base = "https://generativelanguage.googleapis.com"
	}
	return base
}

func geminiChatURL(base, upstreamModel string, stream bool) string {
	action := "generateContent"
	if stream {
		action = "streamGenerateContent"
	}
	base = geminiBaseURL(base)
	prefix := base
	if !strings.HasSuffix(base, "/v1beta") && !strings.HasSuffix(base, "/v1") {
		prefix = base + "/v1beta"
	}
	target := prefix + "/models/" + url.PathEscape(upstreamModel) + ":" + action
	if stream {
		target += "?alt=sse"
	}
	return target
}

func buildGeminiChat(base string, req map[string]any, upstreamModel string, stream bool, defaultMaxTokens int) (string, []byte, error) {
	var systemParts []string
	var contents []map[string]any
	if raw, ok := req["messages"].([]any); ok {
		for _, item := range raw {
			msg, ok := item.(map[string]any)
			if !ok {
				continue
			}
			role, _ := msg["role"].(string)
			if role == "system" || role == "developer" {
				if text := contentText(msg["content"]); text != "" {
					systemParts = append(systemParts, text)
				}
				continue
			}
			geminiRole := "user"
			if role == "assistant" {
				geminiRole = "model"
			}
			parts := geminiParts(msg["content"])
			if len(parts) > 0 {
				contents = append(contents, map[string]any{"role": geminiRole, "parts": parts})
			}
		}
	}
	if len(contents) == 0 {
		return "", nil, errors.New("gemini request has no messages")
	}

	body := map[string]any{"contents": contents}
	if len(systemParts) > 0 {
		body["systemInstruction"] = map[string]any{
			"parts": []map[string]any{{"text": strings.Join(systemParts, "\n")}},
		}
	}
	gen := map[string]any{}
	maxTokens := intValue(req["max_completion_tokens"])
	if maxTokens <= 0 {
		maxTokens = intValue(req["max_tokens"])
	}
	if maxTokens <= 0 {
		maxTokens = defaultMaxTokens
	}
	if maxTokens > 0 {
		gen["maxOutputTokens"] = maxTokens
	}
	if v, ok := req["temperature"]; ok && v != nil {
		gen["temperature"] = v
	}
	if v, ok := req["top_p"]; ok && v != nil {
		gen["topP"] = v
	}
	if stop, ok := req["stop"]; ok && stop != nil {
		switch v := stop.(type) {
		case string:
			if v != "" {
				gen["stopSequences"] = []string{v}
			}
		case []any:
			gen["stopSequences"] = v
		}
	}
	if len(gen) > 0 {
		body["generationConfig"] = gen
	}
	encoded, err := json.Marshal(body)
	return geminiChatURL(base, upstreamModel, stream), encoded, err
}

func geminiParts(content any) []map[string]any {
	switch v := content.(type) {
	case string:
		if strings.TrimSpace(v) == "" {
			return nil
		}
		return []map[string]any{{"text": v}}
	case []any:
		out := make([]map[string]any, 0, len(v))
		for _, item := range v {
			m, ok := item.(map[string]any)
			if !ok {
				continue
			}
			typ, _ := m["type"].(string)
			switch typ {
			case "text", "input_text":
				if text, _ := m["text"].(string); text != "" {
					out = append(out, map[string]any{"text": text})
				}
			case "image_url", "input_image":
				rawURL := ""
				switch img := m["image_url"].(type) {
				case string:
					rawURL = img
				case map[string]any:
					rawURL, _ = img["url"].(string)
				}
				if strings.HasPrefix(rawURL, "data:") {
					header, data, ok := strings.Cut(strings.TrimPrefix(rawURL, "data:"), ",")
					if ok {
						out = append(out, map[string]any{
							"inline_data": map[string]any{
								"mime_type": strings.TrimSuffix(header, ";base64"),
								"data":      data,
							},
						})
					}
				} else if rawURL != "" {
					out = append(out, map[string]any{"text": "[image]"})
				}
			}
		}
		return out
	default:
		if text := contentText(content); text != "" {
			return []map[string]any{{"text": text}}
		}
		return nil
	}
}

type geminiResponse struct {
	Candidates []struct {
		Content struct {
			Parts []struct {
				Text string `json:"text"`
			} `json:"parts"`
			Role string `json:"role"`
		} `json:"content"`
		FinishReason string `json:"finishReason"`
	} `json:"candidates"`
	UsageMetadata struct {
		PromptTokenCount     int `json:"promptTokenCount"`
		CandidatesTokenCount int `json:"candidatesTokenCount"`
		TotalTokenCount      int `json:"totalTokenCount"`
	} `json:"usageMetadata"`
	ModelVersion string `json:"modelVersion"`
}

func convertGeminiResponse(body []byte, downstreamModel string) ([]byte, Usage, string, error) {
	var resp geminiResponse
	if err := json.Unmarshal(body, &resp); err != nil {
		return nil, Usage{}, "", fmt.Errorf("decode gemini response: %w", err)
	}
	var text strings.Builder
	finish := "stop"
	if len(resp.Candidates) > 0 {
		for _, part := range resp.Candidates[0].Content.Parts {
			text.WriteString(part.Text)
		}
		finish = openAIFinishReason(resp.Candidates[0].FinishReason)
	}
	usage := Usage{
		PromptTokens:     resp.UsageMetadata.PromptTokenCount,
		CompletionTokens: resp.UsageMetadata.CandidatesTokenCount,
		TotalTokens:      resp.UsageMetadata.TotalTokenCount,
	}
	if usage.TotalTokens == 0 {
		usage.TotalTokens = usage.PromptTokens + usage.CompletionTokens
	}
	return openAICompletion("", downstreamModel, text.String(), finish, usage), usage, text.String(), nil
}

// ── 统一响应 ─────────────────────────────────────────────

func normalizeOpenAIResponse(body []byte, downstreamModel string) ([]byte, Usage, string, error) {
	updated := rewriteModel(body, downstreamModel)
	if updated == nil {
		return nil, Usage{}, "", errors.New("invalid upstream response")
	}
	var parsed upstreamChunk
	_ = json.Unmarshal(body, &parsed)
	var usage Usage
	content := ""
	if len(parsed.Choices) > 0 {
		content = parsed.Choices[0].Message.Content
	}
	if parsed.Usage != nil {
		usage = *parsed.Usage
	}
	return updated, usage, content, nil
}

// normalizeChatResponse 将不同上游的响应统一成 OpenAI chat.completion。
func normalizeChatResponse(channelType int, body []byte, downstreamModel string) ([]byte, Usage, string, error) {
	switch channelType {
	case model.ChannelTypeClaude:
		return convertClaudeResponse(body, downstreamModel)
	case model.ChannelTypeGemini:
		return convertGeminiResponse(body, downstreamModel)
	default:
		return normalizeOpenAIResponse(body, downstreamModel)
	}
}

func openAICompletion(id, model, content, finish string, usage Usage) []byte {
	if strings.TrimSpace(id) == "" {
		id = "chatcmpl-" + strconv.FormatInt(time.Now().UnixNano(), 36)
	}
	payload := map[string]any{
		"id":      id,
		"object":  "chat.completion",
		"created": time.Now().Unix(),
		"model":   model,
		"choices": []map[string]any{{
			"index": 0,
			"message": map[string]any{
				"role":    "assistant",
				"content": content,
			},
			"finish_reason": finish,
		}},
		"usage": map[string]any{
			"prompt_tokens":     usage.PromptTokens,
			"completion_tokens": usage.CompletionTokens,
			"total_tokens":      usage.TotalTokens,
		},
	}
	encoded, _ := json.Marshal(payload)
	return encoded
}

func openAIFinishReason(reason string) string {
	switch strings.ToLower(reason) {
	case "max_tokens", "max_output_tokens", "length":
		return "length"
	case "tool_use", "tool_calls":
		return "tool_calls"
	case "safety", "recitation", "content_filter":
		return "content_filter"
	case "", "stop", "end_turn", "stop_sequence", "stopsequence":
		return "stop"
	default:
		return "stop"
	}
}

// ── 流式转换 ─────────────────────────────────────────────

type streamTranslator interface {
	// Translate 消费一条上游 SSE data，返回若干 OpenAI chunk 以及是否为终止事件。
	Translate(data []byte) (chunks [][]byte, terminal bool)
	// Final 在流结束前补齐 usage / finish chunk。
	Final() [][]byte
	Usage() Usage
	Content() string
}

func newStreamTranslator(channelType int, downstreamModel string) streamTranslator {
	switch channelType {
	case model.ChannelTypeClaude:
		return &claudeStream{model: downstreamModel, id: "chatcmpl-" + strconv.FormatInt(time.Now().UnixNano(), 36)}
	case model.ChannelTypeGemini:
		return &geminiStream{model: downstreamModel, id: "chatcmpl-" + strconv.FormatInt(time.Now().UnixNano(), 36)}
	default:
		return &openAIStream{model: downstreamModel}
	}
}

type openAIStream struct {
	model   string
	usage   Usage
	content strings.Builder
}

func (t *openAIStream) Translate(data []byte) ([][]byte, bool) {
	if bytes.Equal(bytes.TrimSpace(data), []byte("[DONE]")) {
		return nil, true
	}
	var obj map[string]any
	if err := json.Unmarshal(data, &obj); err != nil {
		return nil, false
	}
	obj["model"] = t.model
	var chunk upstreamChunk
	_ = json.Unmarshal(data, &chunk)
	if chunk.Usage != nil {
		t.usage = *chunk.Usage
	}
	for _, choice := range chunk.Choices {
		t.content.WriteString(choice.Delta.Content)
		t.content.WriteString(choice.Delta.ReasoningContent)
	}
	encoded, err := json.Marshal(obj)
	if err != nil {
		return nil, false
	}
	return [][]byte{encoded}, false
}

func (t *openAIStream) Final() [][]byte { return nil }
func (t *openAIStream) Usage() Usage    { return t.usage }
func (t *openAIStream) Content() string { return t.content.String() }

type claudeStream struct {
	model   string
	id      string
	usage   Usage
	content strings.Builder
	started bool
}

func (t *claudeStream) Translate(data []byte) ([][]byte, bool) {
	if bytes.Equal(bytes.TrimSpace(data), []byte("[DONE]")) {
		return nil, true
	}
	var ev struct {
		Type    string `json:"type"`
		Message struct {
			ID    string      `json:"id"`
			Model string      `json:"model"`
			Usage claudeUsage `json:"usage"`
		} `json:"message"`
		Delta struct {
			Type       string `json:"type"`
			Text       string `json:"text"`
			StopReason string `json:"stop_reason"`
		} `json:"delta"`
		Usage claudeUsage `json:"usage"`
	}
	if err := json.Unmarshal(data, &ev); err != nil {
		return nil, false
	}
	switch ev.Type {
	case "message_start":
		if ev.Message.Usage.InputTokens > 0 {
			t.usage.PromptTokens = ev.Message.Usage.InputTokens
		}
		if ev.Message.ID != "" {
			t.id = ev.Message.ID
		}
		if !t.started {
			t.started = true
			return [][]byte{t.chunk(map[string]any{"role": "assistant", "content": ""}, nil)}, false
		}
	case "content_block_delta":
		if ev.Delta.Type == "text_delta" && ev.Delta.Text != "" {
			t.content.WriteString(ev.Delta.Text)
			return [][]byte{t.chunk(map[string]any{"content": ev.Delta.Text}, nil)}, false
		}
	case "message_delta":
		if ev.Usage.OutputTokens > 0 {
			t.usage.CompletionTokens = ev.Usage.OutputTokens
		}
		if ev.Delta.StopReason != "" {
			return [][]byte{t.chunk(map[string]any{}, openAIFinishReason(ev.Delta.StopReason))}, false
		}
	case "message_stop":
		return nil, true
	}
	return nil, false
}

func (t *claudeStream) Final() [][]byte {
	t.usage.TotalTokens = t.usage.PromptTokens + t.usage.CompletionTokens
	if t.usage.TotalTokens == 0 {
		return nil
	}
	return [][]byte{streamUsageChunk(t.model, t.usage)}
}

func (t *claudeStream) chunk(delta map[string]any, finish any) []byte {
	chunk := map[string]any{
		"id":      t.id,
		"object":  "chat.completion.chunk",
		"created": time.Now().Unix(),
		"model":   t.model,
		"choices": []map[string]any{{
			"index":         0,
			"delta":         delta,
			"finish_reason": finish,
		}},
	}
	encoded, _ := json.Marshal(chunk)
	return encoded
}

func (t *claudeStream) Usage() Usage    { return t.usage }
func (t *claudeStream) Content() string { return t.content.String() }

type geminiStream struct {
	model     string
	id        string
	usage     Usage
	content   strings.Builder
	started   bool
	finished  bool
	usageSent bool
}

func (t *geminiStream) Translate(data []byte) ([][]byte, bool) {
	if bytes.Equal(bytes.TrimSpace(data), []byte("[DONE]")) {
		return nil, true
	}
	var resp geminiResponse
	if err := json.Unmarshal(data, &resp); err != nil {
		return nil, false
	}
	var chunks [][]byte
	if !t.started {
		t.started = true
		chunks = append(chunks, t.chunk(map[string]any{"role": "assistant", "content": ""}, nil))
	}
	if len(resp.Candidates) > 0 {
		text := ""
		for _, part := range resp.Candidates[0].Content.Parts {
			text += part.Text
		}
		if text != "" {
			t.content.WriteString(text)
			chunks = append(chunks, t.chunk(map[string]any{"content": text}, nil))
		}
		if resp.Candidates[0].FinishReason != "" && !t.finished {
			t.finished = true
			chunks = append(chunks, t.chunk(map[string]any{}, openAIFinishReason(resp.Candidates[0].FinishReason)))
		}
	}
	if resp.UsageMetadata.PromptTokenCount > 0 {
		t.usage.PromptTokens = resp.UsageMetadata.PromptTokenCount
	}
	if resp.UsageMetadata.CandidatesTokenCount > 0 {
		t.usage.CompletionTokens = resp.UsageMetadata.CandidatesTokenCount
	}
	if resp.UsageMetadata.TotalTokenCount > 0 {
		t.usage.TotalTokens = resp.UsageMetadata.TotalTokenCount
	}
	return chunks, false
}

func (t *geminiStream) Final() [][]byte {
	if t.usage.TotalTokens == 0 {
		t.usage.TotalTokens = t.usage.PromptTokens + t.usage.CompletionTokens
	}
	if t.usage.TotalTokens == 0 {
		return nil
	}
	return [][]byte{streamUsageChunk(t.model, t.usage)}
}

func (t *geminiStream) chunk(delta map[string]any, finish any) []byte {
	chunk := map[string]any{
		"id":      t.id,
		"object":  "chat.completion.chunk",
		"created": time.Now().Unix(),
		"model":   t.model,
		"choices": []map[string]any{{
			"index":         0,
			"delta":         delta,
			"finish_reason": finish,
		}},
	}
	encoded, _ := json.Marshal(chunk)
	return encoded
}

func (t *geminiStream) Usage() Usage    { return t.usage }
func (t *geminiStream) Content() string { return t.content.String() }

func streamUsageChunk(model string, usage Usage) []byte {
	chunk := map[string]any{
		"id":      "chatcmpl-" + strconv.FormatInt(time.Now().UnixNano(), 36),
		"object":  "chat.completion.chunk",
		"created": time.Now().Unix(),
		"model":   model,
		"choices": []map[string]any{},
		"usage": map[string]any{
			"prompt_tokens":     usage.PromptTokens,
			"completion_tokens": usage.CompletionTokens,
			"total_tokens":      usage.TotalTokens,
		},
	}
	encoded, _ := json.Marshal(chunk)
	return encoded
}

// ── 工具 ─────────────────────────────────────────────────

func azureURL(base, endpoint string) (string, error) {
	base = strings.TrimRight(strings.TrimSpace(base), "/")
	if base == "" {
		return "", errors.New("empty azure base url")
	}
	if strings.HasSuffix(base, "/openai/v1") {
		return base + endpoint, nil
	}
	return base + "/openai/v1" + endpoint, nil
}

func contentText(content any) string {
	switch v := content.(type) {
	case string:
		return v
	case []any:
		var b strings.Builder
		for _, part := range v {
			if m, ok := part.(map[string]any); ok {
				if text, _ := m["text"].(string); text != "" {
					b.WriteString(text)
				}
			}
		}
		return b.String()
	default:
		return ""
	}
}

func intValue(v any) int {
	switch n := v.(type) {
	case float64:
		return int(n)
	case int:
		return n
	case json.Number:
		i, _ := n.Int64()
		return int(i)
	default:
		return 0
	}
}
