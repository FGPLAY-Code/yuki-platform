package crypto

import (
	"bytes"
	"crypto/ed25519"
	"strings"
	"testing"
)

func TestPasswordHashAndVerify(t *testing.T) {
	hash, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatalf("hash: %v", err)
	}
	if !strings.HasPrefix(hash, "$argon2id$") {
		t.Fatalf("unexpected hash format: %s", hash)
	}
	if !VerifyPassword(hash, "correct horse battery staple") {
		t.Fatal("expected password to verify")
	}
	if VerifyPassword(hash, "wrong password") {
		t.Fatal("wrong password must not verify")
	}
	if VerifyPassword("not-a-hash", "x") {
		t.Fatal("malformed hash must not verify")
	}

	second, _ := HashPassword("correct horse battery staple")
	if hash == second {
		t.Fatal("hashes should use random salts")
	}
}

func TestAPIKeyFormat(t *testing.T) {
	key, prefix, err := GenerateAPIKey()
	if err != nil {
		t.Fatalf("generate: %v", err)
	}
	if !strings.HasPrefix(key, "sk-yuki-") || len(key) != 48 {
		t.Fatalf("unexpected key: %q len=%d", key, len(key))
	}
	if prefix != key[:16] {
		t.Fatalf("prefix mismatch: %q", prefix)
	}
}

func TestRedemptionCodeNormalize(t *testing.T) {
	code, err := GenerateRedemptionCode()
	if err != nil {
		t.Fatalf("generate: %v", err)
	}
	if !strings.HasPrefix(code, "YUKI-") {
		t.Fatalf("unexpected code: %s", code)
	}
	if got := NormalizeCode(strings.ToLower(code)); got != strings.ReplaceAll(code, "-", "") {
		t.Fatalf("normalize mismatch: %s", got)
	}
	if HashSHA256(NormalizeCode(code)) != HashSHA256(NormalizeCode(" "+strings.ToLower(code)+" ")) {
		t.Fatal("hash should be case/separator insensitive")
	}
}

func TestAESGCMVersioning(t *testing.T) {
	key1 := bytes.Repeat([]byte{1}, 32)
	key2 := bytes.Repeat([]byte{2}, 32)

	cipher1, err := NewCipher(key1, nil)
	if err != nil {
		t.Fatalf("cipher1: %v", err)
	}
	plaintext := []byte("sk-upstream-secret")
	encrypted, err := cipher1.Encrypt(plaintext)
	if err != nil {
		t.Fatalf("encrypt: %v", err)
	}
	if encrypted[0] != keyVersionV1 {
		t.Fatalf("unexpected version byte: %d", encrypted[0])
	}
	decrypted, err := cipher1.Decrypt(encrypted)
	if err != nil || !bytes.Equal(decrypted, plaintext) {
		t.Fatalf("decrypt: %v / %q", err, decrypted)
	}

	// 轮换：新密钥为 current，旧密钥仅解密。
	rotated, err := NewCipher(key2, key1)
	if err != nil {
		t.Fatalf("rotated cipher: %v", err)
	}
	if got, err := rotated.Decrypt(encrypted); err != nil || !bytes.Equal(got, plaintext) {
		t.Fatalf("decrypt with previous key: %v", err)
	}
	newCiphertext, _ := rotated.Encrypt(plaintext)
	if newCiphertext[0] != keyVersionV2 {
		t.Fatal("new ciphertext should use the current version")
	}
	if got, err := rotated.Decrypt(newCiphertext); err != nil || !bytes.Equal(got, plaintext) {
		t.Fatalf("decrypt rotated ciphertext: %v", err)
	}

	unrelated, err := NewCipher(bytes.Repeat([]byte{3}, 32), nil)
	if err != nil {
		t.Fatalf("unrelated cipher: %v", err)
	}
	if _, err := unrelated.Decrypt(encrypted); err == nil {
		t.Fatal("decrypt with unrelated key must fail")
	}
	if _, err := NewCipher([]byte("short"), nil); err == nil {
		t.Fatal("short master key must be rejected")
	}

	// 版本判断供批量重加密使用：旧密文需要轮换，新密文不需要。
	if rotated.IsCurrent(encrypted) {
		t.Fatal("v1 ciphertext must not be current while rotating")
	}
	if !rotated.IsCurrent(newCiphertext) {
		t.Fatal("v2 ciphertext should be current while rotating")
	}
	if cipher1.IsCurrent(nil) {
		t.Fatal("empty ciphertext must not be current")
	}
}

func TestEd25519RoundTrip(t *testing.T) {
	privateB64, publicB64, err := GenerateEd25519Keys()
	if err != nil {
		t.Fatalf("generate: %v", err)
	}
	private, err := ParseEd25519Private(privateB64)
	if err != nil {
		t.Fatalf("parse private: %v", err)
	}
	public, err := ParseEd25519Public(publicB64)
	if err != nil {
		t.Fatalf("parse public: %v", err)
	}
	message := []byte("yuki")
	signature := ed25519.Sign(private, message)
	if !ed25519.Verify(public, message, signature) {
		t.Fatal("signature verification failed")
	}
	if KeyID(public) == "" || KeyID(public) != KeyID(public) {
		t.Fatal("kid must be stable and non-empty")
	}
	otherPrivate, otherPublic, err := GenerateEd25519Keys()
	if err != nil {
		t.Fatalf("generate other: %v", err)
	}
	_ = otherPrivate
	parsedOther, err := ParseEd25519Public(otherPublic)
	if err != nil {
		t.Fatalf("parse other: %v", err)
	}
	if KeyID(public) == KeyID(parsedOther) {
		t.Fatal("different keys must have different kids")
	}
}
