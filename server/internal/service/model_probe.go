package service

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"gorm.io/gorm"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/model"
)

// modelProbeTimeout 是首字节（TTFB）上限：60 秒内拿不到第一个输出即判定不可用。
const modelProbeTimeout = 60 * time.Second

// ModelProbeResult 是模型级巡检结果（仅管理端可见）。
type ModelProbeResult struct {
	ModelName string    `json:"modelName"`
	OK        bool      `json:"ok"`
	Status    int       `json:"status"`
	Changed   bool      `json:"changed"`
	ChannelID uint64    `json:"channelId,omitempty"`
	LatencyMs int       `json:"latencyMs"`
	Message   string    `json:"message"`
	CheckedAt time.Time `json:"checkedAt"`
}

func modelStatusName(status int) string {
	switch status {
	case model.ModelStatusActive:
		return "active"
	case model.ModelStatusSuspended:
		return "suspended"
	case model.ModelStatusDelisted:
		return "delisted"
	default:
		return "unknown"
	}
}

// ProbeModel 检测单个模型：任一启用渠道在 60 秒内返回首个输出即视为连通。
// 状态迁移：已上架 ↔ 暂停服务；已下架不参与探测。
func (s *Service) ProbeModel(ctx context.Context, modelName string) (*ModelProbeResult, error) {
	modelName = strings.TrimSpace(modelName)
	if modelName == "" {
		return nil, apperr.Invalid("模型名不能为空")
	}
	var pricing model.ModelPricing
	if err := s.DB.WithContext(ctx).Where("model_name = ?", modelName).First(&pricing).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, apperr.NotFound("模型不存在")
		}
		return nil, apperr.Internal(err)
	}

	result := &ModelProbeResult{
		ModelName: modelName,
		Status:    pricing.Status,
		CheckedAt: time.Now().UTC(),
	}
	if pricing.Status == model.ModelStatusDelisted {
		result.Message = "已下架，跳过探测"
		return result, nil
	}

	var channels []model.Channel
	if err := s.DB.WithContext(ctx).
		Joins("JOIN abilities ON abilities.channel_id = channels.id").
		Where("abilities.model = ? AND abilities.enabled = true AND channels.status = ?",
			modelName, model.ChannelStatusEnabled).
		Order("channels.priority DESC, channels.weight DESC, channels.id ASC").
		Find(&channels).Error; err != nil {
		return nil, apperr.Internal(err)
	}

	failures := make([]string, 0, len(channels))
	for i := range channels {
		ch := &channels[i]
		ok, latency, message := s.probeModelOnChannel(ctx, ch, modelName)
		if ok {
			result.OK = true
			result.ChannelID = ch.ID
			result.LatencyMs = latency
			result.Message = "连接正常"
			break
		}
		failures = append(failures, fmt.Sprintf("渠道 #%d: %s", ch.ID, message))
	}
	if !result.OK {
		if len(failures) == 0 {
			result.Message = "没有可用的上游渠道"
		} else {
			result.Message = strings.Join(failures, "；")
		}
	}

	nextStatus := model.ModelStatusSuspended
	if result.OK {
		nextStatus = model.ModelStatusActive
	}
	previous := pricing.Status
	if nextStatus != previous {
		if err := s.DB.WithContext(ctx).Model(&model.ModelPricing{}).
			Where("model_name = ?", modelName).Update("status", nextStatus).Error; err != nil {
			s.Log.Error("update model status failed", "err", err, "model", modelName)
		} else {
			result.Changed = true
			result.Status = nextStatus
			s.InvalidatePricing()
			s.Log.Warn("model status changed",
				"model", modelName, "from", modelStatusName(previous), "to", modelStatusName(nextStatus),
				"ok", result.OK, "latency_ms", result.LatencyMs, "message", result.Message)
			if nextStatus == model.ModelStatusSuspended {
				s.Events.Publish(Event{
					Type: "model", Level: "warning", Title: "模型已暂停服务",
					Detail: fmt.Sprintf("%s · %s", modelName, result.Message),
				})
			} else {
				s.Events.Publish(Event{
					Type: "model", Level: "info", Title: "模型已恢复服务",
					Detail: modelName,
				})
			}
		}
	}
	return result, nil
}

// probeModelOnChannel 对单个渠道做流式首字节探测；非 OpenAI/Custom 协议退化为原有探活。
func (s *Service) probeModelOnChannel(ctx context.Context, ch *model.Channel, modelName string) (bool, int, string) {
	key, err := s.DecryptChannelKey(ch)
	if err != nil {
		return false, 0, "渠道密钥解密失败"
	}
	if ch.Type != model.ChannelTypeOpenAI && ch.Type != model.ChannelTypeCustom {
		req, err := channelProbe(ch, key)
		if err != nil {
			return false, 0, "Base URL 不合法"
		}
		probeCtx, cancel := context.WithTimeout(ctx, modelProbeTimeout)
		defer cancel()
		start := time.Now()
		resp, err := (&http.Client{Timeout: modelProbeTimeout}).Do(req.WithContext(probeCtx))
		latency := int(time.Since(start).Milliseconds())
		if err != nil {
			return false, latency, "连接失败"
		}
		defer resp.Body.Close()
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 8*1024))
		if resp.StatusCode >= 200 && resp.StatusCode < 300 {
			return true, latency, "连接正常"
		}
		return false, latency, fmt.Sprintf("上游返回 %d", resp.StatusCode)
	}

	upstreamModel := modelName
	if mapped := ch.ModelMapping.StringMap()[modelName]; mapped != "" {
		upstreamModel = mapped
	}
	payload, _ := json.Marshal(map[string]any{
		"model":      upstreamModel,
		"messages":   []map[string]any{{"role": "user", "content": "ping"}},
		"max_tokens": 16,
		"stream":     true,
	})

	probeCtx, cancel := context.WithTimeout(ctx, modelProbeTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(probeCtx, http.MethodPost, modelChatURL(ch.BaseURL), strings.NewReader(string(payload)))
	if err != nil {
		return false, 0, "请求构造失败"
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Accept", "text/event-stream")

	transport := &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           (&net.Dialer{Timeout: 10 * time.Second}).DialContext,
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: modelProbeTimeout,
	}
	client := &http.Client{Transport: transport, Timeout: modelProbeTimeout + 15*time.Second}
	start := time.Now()
	resp, err := client.Do(req)
	if err != nil {
		return false, int(time.Since(start).Milliseconds()), "连接失败或首字节超时"
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 2*1024))
		return false, int(time.Since(start).Milliseconds()),
			fmt.Sprintf("上游返回 %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	reader := bufio.NewReader(resp.Body)
	for {
		line, readErr := reader.ReadString('\n')
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "data:") {
			data := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
			if data != "" && data != "[DONE]" {
				return true, int(time.Since(start).Milliseconds()), "连接正常"
			}
		}
		if readErr != nil {
			break
		}
	}
	return false, int(time.Since(start).Milliseconds()), "未收到输出"
}

// modelChatURL 拼接 OpenAI 兼容 chat 地址，兼容 base 已带 /v1 的情况。
func modelChatURL(base string) string {
	base = strings.TrimRight(strings.TrimSpace(base), "/")
	if strings.HasSuffix(base, "/v1") {
		return base + "/chat/completions"
	}
	return base + "/v1/chat/completions"
}

// ProbeAllModels 巡检所有已上架与暂停服务的模型（已下架跳过），最多 4 个并发。
func (s *Service) ProbeAllModels(ctx context.Context) {
	var rows []model.ModelPricing
	if err := s.DB.WithContext(ctx).
		Where("enabled = true AND status IN ?", []int{model.ModelStatusActive, model.ModelStatusSuspended}).
		Find(&rows).Error; err != nil {
		s.Log.Error("load models for probe failed", "err", err)
		return
	}
	if len(rows) == 0 {
		return
	}
	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
	var mu sync.Mutex
	okCount, failCount := 0, 0
	for i := range rows {
		name := rows[i].ModelName
		wg.Add(1)
		go func() {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
			case <-ctx.Done():
				return
			}
			defer func() { <-sem }()
			result, err := s.ProbeModel(ctx, name)
			if err != nil {
				s.Log.Warn("model probe failed", "model", name, "err", err)
				mu.Lock()
				failCount++
				mu.Unlock()
				return
			}
			mu.Lock()
			if result.OK {
				okCount++
			} else {
				failCount++
			}
			mu.Unlock()
			if !result.OK && result.Status != model.ModelStatusDelisted {
				s.Log.Warn("model unavailable", "model", name, "message", result.Message)
			}
		}()
	}
	wg.Wait()
	s.Log.Info("model probe cycle finished", "models", len(rows), "ok", okCount, "failed", failCount)
}
