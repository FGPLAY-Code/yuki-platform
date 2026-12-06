package service

import "testing"

func TestEventHubSubscriptionCaps(t *testing.T) {
	hub := NewEventHub()
	cancels := make([]func(), 0, maxEventSubscribersUser)
	for i := 0; i < maxEventSubscribersUser; i++ {
		ch, cancel, ok := hub.SubscribeFor(1)
		if !ok || ch == nil {
			t.Fatalf("subscribe #%d for user 1 should succeed", i+1)
		}
		cancels = append(cancels, cancel)
	}
	if _, _, ok := hub.SubscribeFor(1); ok {
		t.Fatalf("user 1 should hit the per-user cap of %d", maxEventSubscribersUser)
	}
	if _, cancel, ok := hub.SubscribeFor(2); !ok {
		t.Fatal("another user should still be able to subscribe")
	} else {
		cancel()
	}

	cancels[0]()
	if _, cancel, ok := hub.SubscribeFor(1); !ok {
		t.Fatal("subscription should succeed after one is released")
	} else {
		cancel()
	}

	hub.mu.RLock()
	total, users := hub.total, len(hub.perUser)
	hub.mu.RUnlock()
	if total != maxEventSubscribersUser-1 {
		t.Fatalf("total subscribers = %d, want %d", total, maxEventSubscribersUser-1)
	}
	if users != 1 {
		t.Fatalf("tracked users = %d, want 1", users)
	}
}
