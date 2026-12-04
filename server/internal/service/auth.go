package service

import (
	"context"
	"errors"
	"fmt"
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"gorm.io/gorm"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/crypto"
	"yuki-platform/internal/model"
)

const (
	tokenTypeAccess  = "access"
	tokenTypeRefresh = "refresh"
	jwtIssuer        = "yuki"
	jwtAudience      = "yuki-console"

	loginFailThreshold = 10
	loginFailWindow    = 5 * time.Minute
)

var usernamePattern = regexp.MustCompile(`^[\p{L}\p{N}_-]{2,64}$`)

type RegisterInput struct {
	Username string `json:"username"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

type AuthResult struct {
	AccessToken  string
	RefreshToken string
	User         *model.User
}

type UpdateSelfInput struct {
	Username        *string `json:"username"`
	Email           *string `json:"email"`
	CurrentPassword string  `json:"currentPassword"`
	NewPassword     string  `json:"newPassword"`
}

// Register 创建账号并赠送体验额度。
func (s *Service) Register(ctx context.Context, in RegisterInput, ip string) (*AuthResult, error) {
	if !s.SettingBool(ctx, "register_enabled", s.Cfg.RegisterEnabled) {
		return nil, apperr.E(403, apperr.CodeRegisterDisabled, "当前站点已关闭注册")
	}

	username := strings.TrimSpace(in.Username)
	if !usernamePattern.MatchString(username) {
		return nil, apperr.Invalid("用户名需为 2–64 位字母、数字、下划线或中文")
	}
	if err := validatePassword(in.Password); err != nil {
		return nil, err
	}

	var emailPtr *string
	if strings.TrimSpace(in.Email) != "" {
		email, err := normalizeEmail(in.Email)
		if err != nil {
			return nil, err
		}
		emailPtr = &email
	}

	var exists int64
	if err := s.DB.WithContext(ctx).Model(&model.User{}).Where("username = ?", username).Count(&exists).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	if exists > 0 {
		return nil, apperr.Conflict("用户名已被占用")
	}
	if emailPtr != nil {
		if err := s.DB.WithContext(ctx).Model(&model.User{}).Where("LOWER(email) = ?", *emailPtr).Count(&exists).Error; err != nil {
			return nil, apperr.Internal(err)
		}
		if exists > 0 {
			return nil, apperr.Conflict("邮箱已被注册")
		}
	}

	hash, err := crypto.HashPassword(in.Password)
	if err != nil {
		return nil, apperr.Internal(err)
	}
	gift := s.SettingInt64(ctx, "register_gift_quota", s.Cfg.RegisterGiftQuota)

	user := &model.User{
		Username:     username,
		PasswordHash: hash,
		Email:        emailPtr,
		Role:         model.RoleUser,
		Status:       model.UserStatusActive,
		Group:        "default",
		Quota:        gift,
	}
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(user).Error; err != nil {
			if errors.Is(err, gorm.ErrDuplicatedKey) {
				return apperr.Conflict("用户名或邮箱已被占用")
			}
			return err
		}
		if gift > 0 {
			return tx.Create(&model.Log{
				Type:      model.LogTypeRecharge,
				UserID:    user.ID,
				Quota:     gift,
				Content:   "注册赠送",
				IP:        ip,
				Status:    model.LogStatusSuccess,
				CreatedAt: time.Now().UTC(),
			}).Error
		}
		return nil
	})
	if err != nil {
		if _, ok := err.(*apperr.Error); ok {
			return nil, err
		}
		return nil, apperr.Internal(err)
	}

	s.Store.SetQuotaSnapshot(ctx, user.ID, user.Quota)
	return s.issuePair(ctx, user)
}

// Login 校验账号密码，签发 access + refresh。
func (s *Service) Login(ctx context.Context, account, password, ip string) (*AuthResult, error) {
	account = strings.TrimSpace(account)
	if account == "" || password == "" {
		return nil, apperr.Invalid("请输入账号与密码")
	}
	if failures, err := s.Store.Client().Get(ctx, s.Store.LoginFailKey(ip, strings.ToLower(account))).Int(); err == nil && failures >= loginFailThreshold {
		return nil, apperr.E(429, apperr.CodeLocked, "尝试次数过多，请 5 分钟后再试")
	}

	query := s.DB.WithContext(ctx)
	var user model.User
	var err error
	if strings.Contains(account, "@") {
		err = query.Where("LOWER(email) = ?", strings.ToLower(account)).First(&user).Error
	} else {
		err = query.Where("username = ?", account).First(&user).Error
	}
	if err != nil {
		_ = crypto.VerifyPassword(s.dummyHash, password)
		s.recordLoginFailure(ctx, ip, account)
		return nil, apperr.E(401, apperr.CodeInvalidCredentials, "账号或密码错误")
	}
	if !crypto.VerifyPassword(user.PasswordHash, password) {
		s.recordLoginFailure(ctx, ip, account)
		return nil, apperr.E(401, apperr.CodeInvalidCredentials, "账号或密码错误")
	}
	if user.Status != model.UserStatusActive {
		return nil, apperr.Forbidden("账号已被禁用或封禁")
	}

	s.Store.ResetLoginFailure(ctx, ip, strings.ToLower(account))
	now := time.Now().UTC()
	user.LastLoginAt = &now
	_ = s.DB.WithContext(ctx).Model(&model.User{}).Where("id = ?", user.ID).Update("last_login_at", now).Error
	s.Store.SetQuotaSnapshot(ctx, user.ID, user.Quota)

	return s.issuePair(ctx, &user)
}

func (s *Service) recordLoginFailure(ctx context.Context, ip, account string) {
	_, _ = s.Store.IncrLoginFailure(ctx, ip, strings.ToLower(account), loginFailWindow)
}

// Refresh 轮换刷新令牌；旧 jti 立即失效。
func (s *Service) Refresh(ctx context.Context, refreshToken string) (*AuthResult, error) {
	claims, err := s.parseToken(refreshToken, tokenTypeRefresh)
	if err != nil {
		return nil, err
	}
	if !s.Store.SessionExists(ctx, claims.ID) {
		return nil, apperr.E(401, apperr.CodeTokenExpired, "登录状态已失效，请重新登录")
	}

	var user model.User
	if err := s.DB.WithContext(ctx).First(&user, claims.UserID).Error; err != nil {
		return nil, apperr.E(401, apperr.CodeTokenExpired, "账号不存在")
	}
	if user.Status != model.UserStatusActive {
		return nil, apperr.Forbidden("账号已被禁用或封禁")
	}

	s.Store.DeleteSession(ctx, claims.ID)
	return s.issuePair(ctx, &user)
}

// Logout 吊销刷新会话；令牌非法时静默忽略。
func (s *Service) Logout(ctx context.Context, refreshToken string) {
	if refreshToken == "" {
		return
	}
	claims, err := s.parseToken(refreshToken, tokenTypeRefresh)
	if err != nil {
		return
	}
	s.Store.DeleteSession(ctx, claims.ID)
}

func (s *Service) Self(ctx context.Context, userID uint64) (*model.User, error) {
	var user model.User
	if err := s.DB.WithContext(ctx).First(&user, userID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, apperr.NotFound("用户不存在")
		}
		return nil, apperr.Internal(err)
	}
	return &user, nil
}

// UpdateSelf 修改用户名 / 邮箱 / 密码。
func (s *Service) UpdateSelf(ctx context.Context, userID uint64, in UpdateSelfInput) (*model.User, error) {
	var user model.User
	if err := s.DB.WithContext(ctx).First(&user, userID).Error; err != nil {
		return nil, apperr.NotFound("用户不存在")
	}

	updates := map[string]any{}

	if in.Username != nil {
		username := strings.TrimSpace(*in.Username)
		if !usernamePattern.MatchString(username) {
			return nil, apperr.Invalid("用户名需为 2–64 位字母、数字、下划线或中文")
		}
		if username != user.Username {
			var count int64
			if err := s.DB.WithContext(ctx).Model(&model.User{}).Where("username = ? AND id <> ?", username, userID).Count(&count).Error; err != nil {
				return nil, apperr.Internal(err)
			}
			if count > 0 {
				return nil, apperr.Conflict("用户名已被占用")
			}
			updates["username"] = username
		}
	}

	if in.Email != nil {
		email, err := normalizeEmail(*in.Email)
		if err != nil {
			return nil, err
		}
		var count int64
		if err := s.DB.WithContext(ctx).Model(&model.User{}).Where("LOWER(email) = ? AND id <> ?", email, userID).Count(&count).Error; err != nil {
			return nil, apperr.Internal(err)
		}
		if count > 0 {
			return nil, apperr.Conflict("邮箱已被注册")
		}
		updates["email"] = email
	}

	if in.NewPassword != "" {
		if err := validatePassword(in.NewPassword); err != nil {
			return nil, err
		}
		if !crypto.VerifyPassword(user.PasswordHash, in.CurrentPassword) {
			return nil, apperr.E(401, apperr.CodeInvalidCredentials, "当前密码不正确")
		}
		hash, err := crypto.HashPassword(in.NewPassword)
		if err != nil {
			return nil, apperr.Internal(err)
		}
		updates["password_hash"] = hash
	}

	if len(updates) > 0 {
		if err := s.DB.WithContext(ctx).Model(&model.User{}).Where("id = ?", userID).Updates(updates).Error; err != nil {
			return nil, apperr.Internal(err)
		}
	}
	return s.Self(ctx, userID)
}

// ParseAccess 校验控制台 access token，供中间件使用。
func (s *Service) ParseAccess(raw string) (*Claims, error) {
	return s.parseToken(raw, tokenTypeAccess)
}

func (s *Service) issuePair(ctx context.Context, user *model.User) (*AuthResult, error) {
	access, _, err := s.signToken(user, tokenTypeAccess, AccessTokenTTL)
	if err != nil {
		return nil, apperr.Internal(err)
	}
	refresh, jti, err := s.signToken(user, tokenTypeRefresh, RefreshTokenTTL)
	if err != nil {
		return nil, apperr.Internal(err)
	}
	if err := s.Store.SaveSession(ctx, jti, user.ID, RefreshTokenTTL); err != nil {
		return nil, apperr.Wrap(err, 500, apperr.CodeInternal, "会话存储失败")
	}
	return &AuthResult{AccessToken: access, RefreshToken: refresh, User: user}, nil
}

func (s *Service) signToken(user *model.User, tokenType string, ttl time.Duration) (raw, jti string, err error) {
	jti = uuid.NewString()
	now := time.Now().UTC()
	claims := Claims{
		UserID: user.ID,
		Role:   user.Role,
		Type:   tokenType,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    jwtIssuer,
			Subject:   strconv.FormatUint(user.ID, 10),
			Audience:  jwt.ClaimStrings{jwtAudience},
			ID:        jti,
			IssuedAt:  jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now.Add(-5 * time.Second)),
			ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodEdDSA, claims)
	// kid 让公钥轮换可平滑进行：旧 token 仍能按 kid 找到对应公钥。
	token.Header["kid"] = s.jwtKid
	signed, err := token.SignedString(s.jwtPrivate)
	if err != nil {
		return "", "", err
	}
	return signed, jti, nil
}

func (s *Service) parseToken(raw, expectedType string) (*Claims, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, apperr.Unauthorized("缺少令牌")
	}
	claims := &Claims{}
	token, err := jwt.ParseWithClaims(raw, claims, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodEd25519); !ok {
			return nil, fmt.Errorf("unexpected signing method %v", t.Header["alg"])
		}
		kid, _ := t.Header["kid"].(string)
		switch {
		case kid == "" || kid == s.jwtKid:
			// 空 kid 兼容启用轮换前签发的 token。
			return s.jwtPublic, nil
		case s.jwtPreviousPub != nil && kid == s.jwtPreviousKid:
			return s.jwtPreviousPub, nil
		default:
			return nil, fmt.Errorf("unknown jwt kid %q", kid)
		}
	},
		jwt.WithValidMethods([]string{"EdDSA"}),
		jwt.WithIssuer(jwtIssuer),
		jwt.WithAudience(jwtAudience),
		jwt.WithLeeway(30*time.Second),
	)
	if err != nil || !token.Valid {
		return nil, apperr.E(401, apperr.CodeTokenExpired, "登录状态已失效，请重新登录")
	}
	if claims.Type != expectedType {
		return nil, apperr.Unauthorized("令牌类型不正确")
	}
	return claims, nil
}

func validatePassword(password string) error {
	if utf8.RuneCountInString(password) < 8 {
		return apperr.Invalid("密码至少 8 位")
	}
	if len(password) > 128 {
		return apperr.Invalid("密码过长")
	}
	return nil
}

func normalizeEmail(raw string) (string, error) {
	raw = strings.TrimSpace(strings.ToLower(raw))
	addr, err := mail.ParseAddress(raw)
	if err != nil || addr.Address != raw {
		return "", apperr.Invalid("请输入有效的邮箱地址")
	}
	return raw, nil
}
