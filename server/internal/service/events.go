package service

import (
	"sync"
	"time"
)

const (
	// 事件流连接上限：防止单个用户或整个进程把 SSE 连接/goroutine 开爆。
	// 单用户 6 条是给「一个管理员开多个控制台标签页」留余量。
	maxEventSubscribersTotal = 256
	maxEventSubscribersUser  = 6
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
	mu      sync.RWMutex
	subs    map[chan Event]struct{}
	perUser map[uint64]int
	total   int
}

func NewEventHub() *EventHub {
	return &EventHub{
		subs:    make(map[chan Event]struct{}),
		perUser: make(map[uint64]int),
	}
}

// SubscribeFor 为指定用户建立订阅；超过单用户/全站上限时 ok=false。
// 缓冲 16 条，慢消费者会丢弃新事件而不是阻塞发布。
func (h *EventHub) SubscribeFor(userID uint64) (<-chan Event, func(), bool) {
	ch := make(chan Event, 16)
	h.mu.Lock()
	if h.total >= maxEventSubscribersTotal || h.perUser[userID] >= maxEventSubscribersUser {
		h.mu.Unlock()
		close(ch)
		return nil, func() {}, false
	}
	h.subs[ch] = struct{}{}
	h.perUser[userID]++
	h.total++
	h.mu.Unlock()

	cancel := func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		if _, ok := h.subs[ch]; !ok {
			return
		}
		delete(h.subs, ch)
		h.total--
		if h.perUser[userID] <= 1 {
			delete(h.perUser, userID)
		} else {
			h.perUser[userID]--
		}
		close(ch)
	}
	return ch, cancel, true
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
