package service

import (
	"sync"
	"time"
)

// Event 是推送到控制台的实时事件（SSE）。
type Event struct {
	Type      string    `json:"type"`
	Level     string    `json:"level"`
	Title     string    `json:"title"`
	Detail    string    `json:"detail,omitempty"`
	ChannelID uint64    `json:"channelId,omitempty"`
	At        time.Time `json:"at"`
}

// EventHub 是进程内发布/订阅中心。多节点部署时需替换为 Redis Stream / 消息队列。
type EventHub struct {
	mu   sync.RWMutex
	subs map[chan Event]struct{}
}

func NewEventHub() *EventHub {
	return &EventHub{subs: make(map[chan Event]struct{})}
}

// Subscribe 返回事件通道与取消函数。缓冲 16 条，慢消费者会丢弃新事件而不是阻塞发布。
func (h *EventHub) Subscribe() (<-chan Event, func()) {
	ch := make(chan Event, 16)
	h.mu.Lock()
	h.subs[ch] = struct{}{}
	h.mu.Unlock()
	return ch, func() {
		h.mu.Lock()
		if _, ok := h.subs[ch]; ok {
			delete(h.subs, ch)
			close(ch)
		}
		h.mu.Unlock()
	}
}

// Publish 非阻塞广播。
func (h *EventHub) Publish(event Event) {
	if event.At.IsZero() {
		event.At = time.Now().UTC()
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	for ch := range h.subs {
		select {
		case ch <- event:
		default:
		}
	}
}
