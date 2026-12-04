package service

import (
	"crypto/ed25519"
	"log/slog"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"yuki-platform/internal/common/crypto"
	"yuki-platform/internal/config"
	"yuki-platform/internal/model"
)

func testJWTService(t *testing.T, privateB64, publicB64, previousPublicB64 string) (*Service, ed25519.PrivateKey) {
	t.Helper()
	cfg := &config.Config{
		JWTPrivateKey:        privateB64,
		JWTPublicKey:         publicB64,
		JWTPreviousPublicKey: previousPublicB64,
	}
	svc, err := New(nil, nil, cfg, nil, slog.Default())
	if err != nil {
		t.Fatalf("new service: %v", err)
	}
	priv, err := crypto.ParseEd25519Private(privateB64)
	if err != nil {
		t.Fatalf("parse private key: %v", err)
	}
	return svc, priv
}

func rawToken(t *testing.T, priv ed25519.PrivateKey, kid string) string {
	t.Helper()
	now := time.Now().UTC()
	claims := Claims{
		UserID: 9,
		Role:   model.RoleUser,
		Type:   tokenTypeAccess,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    jwtIssuer,
			Subject:   "9",
			Audience:  jwt.ClaimStrings{jwtAudience},
			ID:        "test-jti",
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(time.Minute)),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodEdDSA, claims)
	if kid != "" {
		token.Header["kid"] = kid
	}
	signed, err := token.SignedString(priv)
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return signed
}

func TestJWTKidRotation(t *testing.T) {
	privateA, publicA, err := crypto.GenerateEd25519Keys()
	if err != nil {
		t.Fatalf("generate A: %v", err)
	}
	privateB, publicB, err := crypto.GenerateEd25519Keys()
	if err != nil {
		t.Fatalf("generate B: %v", err)
	}

	svcA, _ := testJWTService(t, privateA, publicA, "")
	tokenA, _, err := svcA.signToken(&model.User{ID: 7, Role: model.RoleUser}, tokenTypeAccess, time.Minute)
	if err != nil {
		t.Fatalf("sign through service: %v", err)
	}

	// 签发的 token 必须带当前 kid。
	parsed, _, err := jwt.NewParser().ParseUnverified(tokenA, &Claims{})
	if err != nil {
		t.Fatalf("parse unverified: %v", err)
	}
	pubA, _ := crypto.ParseEd25519Public(publicA)
	if kid, _ := parsed.Header["kid"].(string); kid != crypto.KeyID(pubA) {
		t.Fatalf("unexpected kid %q", kid)
	}
	claims, err := svcA.ParseAccess(tokenA)
	if err != nil || claims.UserID != 7 {
		t.Fatalf("parse same key: %v", err)
	}

	// 轮换：B 为当前密钥，A 仅保留校验能力。
	svcB, privB := testJWTService(t, privateB, publicB, publicA)
	if claims, err := svcB.ParseAccess(tokenA); err != nil || claims.UserID != 7 {
		t.Fatalf("old token should still verify during rotation: %v", err)
	}
	tokenB, _, err := svcB.signToken(&model.User{ID: 7, Role: model.RoleUser}, tokenTypeAccess, time.Minute)
	if err != nil {
		t.Fatalf("sign with new key: %v", err)
	}
	if _, err := svcB.ParseAccess(tokenB); err != nil {
		t.Fatalf("new token should verify: %v", err)
	}

	// 启用轮换前签发的无 kid token 仍需兼容。
	if _, err := svcB.ParseAccess(rawToken(t, privB, "")); err != nil {
		t.Fatalf("legacy token without kid should verify: %v", err)
	}

	// 未知 kid 必须拒绝。
	if _, err := svcB.ParseAccess(rawToken(t, privB, "bogus-kid")); err == nil {
		t.Fatal("unknown kid must be rejected")
	}

	// 未配置 previous 时，旧 kid token 必须失效。
	svcBOnly, _ := testJWTService(t, privateB, publicB, "")
	if _, err := svcBOnly.ParseAccess(tokenA); err == nil {
		t.Fatal("old kid must be rejected without JWT_PREVIOUS_PUBLIC_KEY")
	}

	// 相同密钥配置为 previous 属于误配。
	if _, err := New(nil, nil, &config.Config{
		JWTPrivateKey:        privateB,
		JWTPublicKey:         publicB,
		JWTPreviousPublicKey: publicB,
	}, nil, slog.Default()); err == nil {
		t.Fatal("duplicate previous key must be rejected")
	}

	_ = privateA
}
