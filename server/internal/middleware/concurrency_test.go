package middleware

import "testing"

func TestUserConcurrencyLimiter(t *testing.T) {
	limiter := &userConcurrencyLimiter{counts: make(map[uint64]int)}

	if !limiter.acquire(1, 1) {
		t.Fatal("first acquire should succeed")
	}
	if limiter.acquire(1, 1) {
		t.Fatal("second acquire for the same user should be rejected")
	}
	if !limiter.acquire(2, 1) {
		t.Fatal("a different user should still be allowed")
	}

	limiter.release(1)
	if !limiter.acquire(1, 1) {
		t.Fatal("slot should be reusable after release")
	}
	limiter.release(1)
	limiter.release(1) // 多余的释放必须安全
	limiter.release(2)
	if len(limiter.counts) != 0 {
		t.Fatalf("counts should be empty, got %v", limiter.counts)
	}
}

func TestUserConcurrencyLimiterLimitAboveOne(t *testing.T) {
	limiter := &userConcurrencyLimiter{counts: make(map[uint64]int)}
	if !limiter.acquire(7, 2) || !limiter.acquire(7, 2) {
		t.Fatal("two slots should be available")
	}
	if limiter.acquire(7, 2) {
		t.Fatal("third slot should be rejected")
	}
}
