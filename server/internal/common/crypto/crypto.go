package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"strings"

	"golang.org/x/crypto/argon2"
)

const (
	argonMemory      = 64 * 1024
	argonIterations  = 3
	argonParallelism = 4
	argonSaltLength  = 16
	argonKeyLength   = 32

	keyVersionV1 byte = 1
	keyVersionV2 byte = 2
)

var base62Alphabet = []byte("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")

// HashSHA256 返回十六进制 SHA-256，用于 API Key / 兑换码等不可逆凭证。
func HashSHA256(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}

// SecureCompare 常数时间比较两个字符串。
func SecureCompare(a, b string) bool {
	return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

// RandomBase62 生成 n 个字符的 base62 随机串（密钥/邀请码）。
func RandomBase62(n int) (string, error) {
	out := make([]byte, n)
	max := big.NewInt(int64(len(base62Alphabet)))
	for i := range out {
		idx, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", err
		}
		out[i] = base62Alphabet[idx.Int64()]
	}
	return string(out), nil
}

// GenerateAPIKey 生成下游用户密钥，返回完整明文与展示前缀。
func GenerateAPIKey() (key string, prefix string, err error) {
	body, err := RandomBase62(40)
	if err != nil {
		return "", "", err
	}
	key = "sk-yuki-" + body
	prefix = key[:16]
	return key, prefix, nil
}

// GenerateRedemptionCode 生成人类可读的兑换码，如 YUKI-4H7K-9M2Q-...
func GenerateRedemptionCode() (string, error) {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	const groups, groupLen = 5, 4
	var b strings.Builder
	b.WriteString("YUKI")
	max := big.NewInt(int64(len(alphabet)))
	for g := 0; g < groups; g++ {
		b.WriteByte('-')
		for i := 0; i < groupLen; i++ {
			idx, err := rand.Int(rand.Reader, max)
			if err != nil {
				return "", err
			}
			b.WriteByte(alphabet[idx.Int64()])
		}
	}
	return b.String(), nil
}

// NormalizeCode 归一化兑换码：大写并去掉分隔符，便于哈希与用户输入容错。
func NormalizeCode(code string) string {
	code = strings.ToUpper(strings.TrimSpace(code))
	var b strings.Builder
	for _, r := range code {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// HashPassword 使用 Argon2id 生成编码后的密码哈希。
func HashPassword(password string) (string, error) {
	salt := make([]byte, argonSaltLength)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	hash := argon2.IDKey([]byte(password), salt, argonIterations, argonMemory, argonParallelism, argonKeyLength)
	return fmt.Sprintf(
		"$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, argonMemory, argonIterations, argonParallelism,
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(hash),
	), nil
}

// VerifyPassword 校验密码；格式非法或参数不支持时返回 false。
func VerifyPassword(encoded, password string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false
	}

	var version int
	if _, err := fmt.Sscanf(parts[2], "v=%d", &version); err != nil || version != argon2.Version {
		return false
	}

	var memory uint32
	var iterations uint32
	var parallelism uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &memory, &iterations, &parallelism); err != nil {
		return false
	}

	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false
	}
	want, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		return false
	}

	got := argon2.IDKey([]byte(password), salt, iterations, memory, parallelism, uint32(len(want)))
	return hmac.Equal(got, want)
}

// Cipher 负责渠道上游密钥的 AES-256-GCM 加解密。
// 密文格式：[version 1B][nonce 12B][ciphertext+tag]。
type Cipher struct {
	keys           map[byte]cipher.AEAD
	currentVersion byte
}

// NewCipher 构建加解密器。
// 无 previous 时使用 v1；配置了 previous 说明正处于轮换期：
// 旧密钥保留 v1 解密能力，新写入使用 v2。
func NewCipher(currentKey []byte, previousKey []byte) (*Cipher, error) {
	if len(currentKey) != 32 {
		return nil, fmt.Errorf("master key must be 32 bytes, got %d", len(currentKey))
	}
	current, err := newAEAD(currentKey)
	if err != nil {
		return nil, err
	}
	c := &Cipher{
		keys:           map[byte]cipher.AEAD{keyVersionV1: current},
		currentVersion: keyVersionV1,
	}
	if len(previousKey) > 0 {
		if len(previousKey) != 32 {
			return nil, fmt.Errorf("previous master key must be 32 bytes")
		}
		prev, err := newAEAD(previousKey)
		if err != nil {
			return nil, err
		}
		c.keys = map[byte]cipher.AEAD{
			keyVersionV1: prev,
			keyVersionV2: current,
		}
		c.currentVersion = keyVersionV2
	}
	return c, nil
}

func newAEAD(key []byte) (cipher.AEAD, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

func (c *Cipher) Encrypt(plaintext []byte) ([]byte, error) {
	aead, ok := c.keys[c.currentVersion]
	if !ok {
		return nil, errors.New("current master key unavailable")
	}
	nonce := make([]byte, aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	out := make([]byte, 0, 1+len(nonce)+len(plaintext)+aead.Overhead())
	out = append(out, c.currentVersion)
	out = append(out, nonce...)
	return aead.Seal(out, nonce, plaintext, nil), nil
}

func (c *Cipher) Decrypt(data []byte) ([]byte, error) {
	if len(data) < 2 {
		return nil, errors.New("ciphertext too short")
	}
	version := data[0]
	aead, ok := c.keys[version]
	if !ok {
		return nil, fmt.Errorf("unknown master key version %d", version)
	}
	nonceSize := aead.NonceSize()
	if len(data) < 1+nonceSize {
		return nil, errors.New("ciphertext too short")
	}
	nonce := data[1 : 1+nonceSize]
	return aead.Open(nil, nonce, data[1+nonceSize:], nil)
}

// CurrentVersion 返回新写入密文使用的密钥版本。
func (c *Cipher) CurrentVersion() byte { return c.currentVersion }

// IsCurrent 判断密文是否已由当前主密钥加密；空值返回 false。
func (c *Cipher) IsCurrent(data []byte) bool {
	return len(data) > 0 && data[0] == c.currentVersion
}

// KeyID 返回 Ed25519 公钥的稳定短标识（base64url(sha256(pub)[:8])），用作 JWT kid。
func KeyID(pub ed25519.PublicKey) string {
	sum := sha256.Sum256(pub)
	return base64.RawURLEncoding.EncodeToString(sum[:8])
}

// GenerateEd25519Keys 生成 JWT 用的 Ed25519 密钥对（base64 std）。
func GenerateEd25519Keys() (privateB64, publicB64 string, err error) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return "", "", err
	}
	return base64.StdEncoding.EncodeToString(priv),
		base64.StdEncoding.EncodeToString(pub), nil
}

// ParseEd25519Private 接受 64 字节私钥或 32 字节种子。
func ParseEd25519Private(encoded string) (ed25519.PrivateKey, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(encoded))
	if err != nil {
		return nil, fmt.Errorf("decode private key: %w", err)
	}
	switch len(raw) {
	case ed25519.PrivateKeySize:
		return ed25519.PrivateKey(raw), nil
	case ed25519.SeedSize:
		return ed25519.NewKeyFromSeed(raw), nil
	default:
		return nil, fmt.Errorf("invalid ed25519 private key length %d", len(raw))
	}
}

func ParseEd25519Public(encoded string) (ed25519.PublicKey, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(encoded))
	if err != nil {
		return nil, fmt.Errorf("decode public key: %w", err)
	}
	if len(raw) != ed25519.PublicKeySize {
		return nil, fmt.Errorf("invalid ed25519 public key length %d", len(raw))
	}
	return ed25519.PublicKey(raw), nil
}

// ParseMasterKey 解析 base64 32 字节主密钥。
func ParseMasterKey(encoded string) ([]byte, error) {
	if strings.TrimSpace(encoded) == "" {
		return nil, errors.New("master key is empty")
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(encoded))
	if err != nil {
		return nil, fmt.Errorf("decode master key: %w", err)
	}
	if len(raw) != 32 {
		return nil, fmt.Errorf("master key must be 32 bytes, got %d", len(raw))
	}
	return raw, nil
}

// RandomBytes 生成随机字节并 base64 编码，供密钥生成命令使用。
func RandomBytesBase64(n int) (string, error) {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(buf), nil
}

// Base32ID 用于 request id 等短标识。
func Base32ID(n int) (string, error) {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(buf)), nil
}
