package scheduler

import (
	"context"
	"log/slog"
	"time"

	"yuki-platform/internal/model"
	"yuki-platform/internal/service"
)

// Scheduler 负责健康检查、过期预扣回冲与日志清理。
type Scheduler struct {
	S    *service.Service
	Log  *slog.Logger
	stop context.CancelFunc
	done chan struct{}
}

func Start(parent context.Context, s *service.Service, log *slog.Logger) *Scheduler {
	ctx, cancel := context.WithCancel(parent)
	sc := &Scheduler{S: s, Log: log, stop: cancel, done: make(chan struct{})}
	go sc.loop(ctx)
	return sc
}

func (sc *Scheduler) Stop() {
	sc.stop()
	select {
	case <-sc.done:
	case <-time.After(5 * time.Second):
	}
}

func (sc *Scheduler) loop(ctx context.Context) {
	defer close(sc.done)
	sc.S.RecoverHolds(ctx)

	healthTicker := time.NewTicker(sc.S.Cfg.HealthCheckInterval())
	defer healthTicker.Stop()
	modelTicker := time.NewTicker(sc.S.Cfg.ModelProbeInterval())
	defer modelTicker.Stop()
	holdTicker := time.NewTicker(2 * time.Minute)
	defer holdTicker.Stop()
	retentionTicker := time.NewTicker(6 * time.Hour)
	defer retentionTicker.Stop()

	// 启动后先跑一次渠道健康检查与模型连通性巡检。
	sc.checkChannels(ctx)
	go sc.S.ProbeAllModels(ctx)

	for {
		select {
		case <-ctx.Done():
			return
		case <-healthTicker.C:
			sc.checkChannels(ctx)
		case <-modelTicker.C:
			go sc.S.ProbeAllModels(ctx)
		case <-holdTicker.C:
			sc.S.RecoverHolds(ctx)
		case <-retentionTicker.C:
			sc.cleanupLogs(ctx)
		}
	}
}

func (sc *Scheduler) checkChannels(ctx context.Context) {
	var channels []model.Channel
	if err := sc.S.DB.WithContext(ctx).
		Where("status IN ?", []int{model.ChannelStatusEnabled, model.ChannelStatusAutoBan}).
		Find(&channels).Error; err != nil {
		sc.Log.Error("load channels for health check failed", "err", err)
		return
	}
	for _, ch := range channels {
		if ch.Type != model.ChannelTypeOpenAI && ch.Type != model.ChannelTypeCustom {
			continue
		}
		result, err := sc.S.TestChannel(ctx, &ch)
		if err != nil {
			sc.Log.Warn("channel test failed", "channel", ch.ID, "err", err)
		} else if !result.OK {
			sc.Log.Warn("channel unhealthy", "channel", ch.ID, "message", result.Message)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(300 * time.Millisecond):
		}
	}
}

func (sc *Scheduler) cleanupLogs(ctx context.Context) {
	days := sc.S.Cfg.LogRetentionDays
	if days <= 0 {
		return
	}
	cutoff := time.Now().UTC().AddDate(0, 0, -days)
	for i := 0; i < 20; i++ {
		res := sc.S.DB.WithContext(ctx).Exec(`
			DELETE FROM logs WHERE id IN (
				SELECT id FROM logs WHERE created_at < ? ORDER BY id LIMIT 5000
			)`, cutoff)
		if res.Error != nil {
			sc.Log.Error("cleanup logs failed", "err", res.Error)
			return
		}
		if res.RowsAffected == 0 {
			break
		}
		sc.Log.Info("logs cleaned", "rows", res.RowsAffected, "cutoff", cutoff)
	}
}
