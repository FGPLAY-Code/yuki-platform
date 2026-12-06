package metrics

import (
	"fmt"
	"strings"
	"testing"
)

func TestModelLabelIsBounded(t *testing.T) {
	if got := modelLabel(""); got != "unknown" {
		t.Fatalf("empty model label = %q, want unknown", got)
	}
	long := strings.Repeat("x", maxModelLabelLen+32)
	if got := modelLabel(long); len(got) != maxModelLabelLen {
		t.Fatalf("long model label length = %d, want %d", len(got), maxModelLabelLen)
	}

	for i := 0; i < maxModelLabels*4; i++ {
		modelLabel(fmt.Sprintf("model-%03d", i))
	}
	modelLabelsMu.Lock()
	seen := len(modelLabels)
	modelLabelsMu.Unlock()
	if seen > maxModelLabels {
		t.Fatalf("tracked model labels = %d, want <= %d", seen, maxModelLabels)
	}

	// 超过基数上限后，新模型统一落到 other，不会继续增长。
	before := seen
	for i := 0; i < 20; i++ {
		if got := modelLabel(fmt.Sprintf("extra-%03d", i)); got != "other" {
			t.Fatalf("overflow model label = %q, want other", got)
		}
	}
	modelLabelsMu.Lock()
	after := len(modelLabels)
	modelLabelsMu.Unlock()
	if after != before {
		t.Fatalf("model label set grew from %d to %d after limit", before, after)
	}
}
