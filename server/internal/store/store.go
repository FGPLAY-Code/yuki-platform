package store

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
)

const keyPrefix = "yuki:"

// Store 封装 Redis 的缓存、限流、预扣 hold 与会话。
type Store struct {
	client *redis.Client
}

func New(ctx context.Context, url string) (*Store, error) {
	opts, err := redis.ParseURL(url)
	if err != nil {
		return nil, fmt.Errorf("parse redis url: %w", err)
	}
	client := redis.NewClient(opts)
	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := client.Ping(pingCtx).Err(); err != nil {
		_ = client.Close()
		return nil, fmt.Errorf("ping redis: %w", err)
	}
	return &Store{client: client}, nil
}

func (s *Store) Close() error { return s.client.Close() }

func (s *Store) Client() *redis.Client { return s.client }

func key(parts ...string) string {
	out := keyPrefix
	for i, p := range parts {
		if i > 0 {
			out += ":"
		}
		out += p
	}
	return out
}

// ── 通用 JSON 缓存 ─────────────────────────────────────────

func (s *Store) SetJSON(ctx context.Context, k string, value any, ttl time.Duration) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return s.client.Set(ctx, k, data, ttl).Err()
}

func (s *Store) GetJSON(ctx context.Context, k string, dst any) bool {
	raw, err := s.client.Get(ctx, k).Bytes()
	if err != nil {
		return false
	}
	return json.Unmarshal(raw, dst) == nil
}

func (s *Store) Del(ctx context.Context, keys ...string) {
	if len(keys) == 0 {
		return
	}
	_ = s.client.Del(ctx, keys...).Err()
}

// ── 用户额度快照（仅用于快速预检，DB 才是事实源）──────────

func (s *Store) QuotaKey(userID uint64) string {
	return key("quota", strconv.FormatUint(userID, 10))
}

func (s *Store) GetQuotaSnapshot(ctx context.Context, userID uint64) (int64, bool) {
	raw, err := s.client.Get(ctx, s.QuotaKey(userID)).Result()
	if err != nil {
		return 0, false
	}
	v, err := strconv.ParseInt(raw, 10, 64)
	return v, err == nil
}

func (s *Store) SetQuotaSnapshot(ctx context.Context, userID uint64, quota int64) {
	_ = s.client.Set(ctx, s.QuotaKey(userID), quota, time.Minute).Err()
}

func (s *Store) InvalidateQuota(ctx context.Context, userID uint64) {
	_ = s.client.Del(ctx, s.QuotaKey(userID)).Err()
}

// ── API Key 鉴权缓存（60s）────────────────────────────────

func (s *Store) TokenKey(hash string) string { return key("apikey", hash) }

func (s *Store) InvalidateToken(ctx context.Context, hash string) {
	_ = s.client.Del(ctx, s.TokenKey(hash)).Err()
}

// ── 预扣 hold（崩溃兜底回冲）─────────────────────────────

const (
	// HoldTTL 是 hold 被视为“请求已放弃”的时间阈值（写进 zset score）。
	HoldTTL = 15 * time.Minute
	// holdKeyTTL 是 Redis key 的保留时间，远大于 HoldTTL：
	// 这样 score 过期后定时巡检仍能读到 hold 内容并完成回冲，
	// 不会出现“key 先到期、巡检读不到、预扣永远悬挂”的情况。
	holdKeyTTL = 24 * time.Hour
)

// Hold 记录一次预扣，超过 HoldTTL 未结算时由定时任务回冲。
type Hold struct {
	RequestID string `json:"requestId"`
	UserID    uint64 `json:"userId"`
	TokenID   uint64 `json:"tokenId"`
	Estimate  int64  `json:"estimate"`
	CreatedAt int64  `json:"createdAt"`
	ExpiresAt int64  `json:"expiresAt"`
}

func (s *Store) HoldKey(requestID string) string { return key("hold", requestID) }

const holdIndexKey = keyPrefix + "hold:index"

// SaveHold 写入 hold；长流式请求可以用同样的内容重复调用它来“续期”。
func (s *Store) SaveHold(ctx context.Context, hold Hold) error {
	pipe := s.client.TxPipeline()
	pipe.Set(ctx, s.HoldKey(hold.RequestID), mustJSON(hold), holdKeyTTL)
	pipe.ZAdd(ctx, holdIndexKey, redis.Z{
		Score:  float64(hold.ExpiresAt),
		Member: hold.RequestID,
	})
	_, err := pipe.Exec(ctx)
	return err
}

func (s *Store) GetHold(ctx context.Context, requestID string) (*Hold, bool) {
	raw, err := s.client.Get(ctx, s.HoldKey(requestID)).Bytes()
	if err != nil {
		return nil, false
	}
	var h Hold
	if json.Unmarshal(raw, &h) != nil {
		return nil, false
	}
	return &h, true
}

func (s *Store) DeleteHold(ctx context.Context, requestID string) {
	pipe := s.client.TxPipeline()
	pipe.Del(ctx, s.HoldKey(requestID))
	pipe.ZRem(ctx, holdIndexKey, requestID)
	_, _ = pipe.Exec(ctx)
}

// ExpiredHolds 返回 score <= now 的 hold request_id。
func (s *Store) ExpiredHolds(ctx context.Context, now int64) ([]string, error) {
	return s.client.ZRangeByScore(ctx, holdIndexKey, &redis.ZRangeBy{
		Min:   "-inf",
		Max:   strconv.FormatInt(now, 10),
		Count: 200,
	}).Result()
}

// ── 刷新会话（可吊销）────────────────────────────────────

func (s *Store) SessionKey(jti string) string { return key("session", jti) }

func (s *Store) SaveSession(ctx context.Context, jti string, userID uint64, ttl time.Duration) error {
	return s.client.Set(ctx, s.SessionKey(jti), userID, ttl).Err()
}

func (s *Store) SessionExists(ctx context.Context, jti string) bool {
	n, err := s.client.Exists(ctx, s.SessionKey(jti)).Result()
	return err == nil && n > 0
}

func (s *Store) DeleteSession(ctx context.Context, jti string) {
	_ = s.client.Del(ctx, s.SessionKey(jti)).Err()
}

// ── 令牌桶限流 ───────────────────────────────────────────

var tokenBucketScript = redis.NewScript(`
local key = KEYS[1]
local rate = tonumber(ARGV[1])
local burst = tonumber(ARGV[2])
local now_ms = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])
local data = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(data[1])
local ts = tonumber(data[2])
if tokens == nil then
  tokens = burst
  ts = now_ms
end
local elapsed = math.max(0, now_ms - ts) / 1000.0
tokens = math.min(burst, tokens + elapsed * rate)
if tokens < cost then
  redis.call('HMSET', key, 'tokens', tokens, 'ts', now_ms)
  redis.call('EXPIRE', key, math.ceil(burst / rate) + 60)
  return 0
end
tokens = tokens - cost
redis.call('HMSET', key, 'tokens', tokens, 'ts', now_ms)
redis.call('EXPIRE', key, math.ceil(burst / rate) + 60)
return 1
`)

// Allow 以 token bucket 判断是否放行。cost 通常为 1。
func (s *Store) Allow(ctx context.Context, bucket string, ratePerSecond, burst float64, cost int64) (bool, error) {
	now := time.Now().UnixMilli()
	res, err := tokenBucketScript.Run(ctx, s.client,
		[]string{key("rl", bucket)},
		ratePerSecond, burst, now, cost,
	).Int64()
	if err != nil {
		return false, err
	}
	return res == 1, nil
}

// ── 登录失败计数 ─────────────────────────────────────────

func (s *Store) LoginFailKey(ip, account string) string {
	return key("loginfail", ip, account)
}

func (s *Store) IncrLoginFailure(ctx context.Context, ip, account string, ttl time.Duration) (int64, error) {
	k := s.LoginFailKey(ip, account)
	pipe := s.client.TxPipeline()
	incr := pipe.Incr(ctx, k)
	pipe.Expire(ctx, k, ttl)
	if _, err := pipe.Exec(ctx); err != nil {
		return 0, err
	}
	return incr.Val(), nil
}

func (s *Store) ResetLoginFailure(ctx context.Context, ip, account string) {
	_ = s.client.Del(ctx, s.LoginFailKey(ip, account)).Err()
}

// ── 封禁标记（绕过 60s 鉴权缓存）────────────────────────

func (s *Store) BlockUser(ctx context.Context, userID uint64) {
	_ = s.client.Set(ctx, key("blocked", strconv.FormatUint(userID, 10)), "1", 24*time.Hour).Err()
}

func (s *Store) UnblockUser(ctx context.Context, userID uint64) {
	_ = s.client.Del(ctx, key("blocked", strconv.FormatUint(userID, 10))).Err()
}

func (s *Store) IsBlocked(ctx context.Context, userID uint64) bool {
	n, err := s.client.Exists(ctx, key("blocked", strconv.FormatUint(userID, 10))).Result()
	return err == nil && n > 0
}

// ── 最后使用时间节流 ────────────────────────────────────

// MarkLastUsed 每 60s 最多返回一次 true，用于节流写库。
func (s *Store) MarkLastUsed(ctx context.Context, tokenID uint64) bool {
	ok, err := s.client.SetNX(ctx, key("lastused", strconv.FormatUint(tokenID, 10)), "1", time.Minute).Result()
	return err == nil && ok
}

func mustJSON(v any) []byte {
	data, _ := json.Marshal(v)
	return data
}
