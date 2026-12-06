package apperr

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
)

// 统一错误码（对外稳定，客户端按 code 做 i18n 与分支）。
const (
	CodeInvalidRequest     = "INVALID_REQUEST"
	CodeUnauthorized       = "UNAUTHORIZED"
	CodeForbidden          = "FORBIDDEN"
	CodeNotFound           = "NOT_FOUND"
	CodeConflict           = "CONFLICT"
	CodeInvalidCredentials = "INVALID_CREDENTIALS"
	CodeRegisterDisabled   = "REGISTER_DISABLED"
	CodeLocked             = "ACCOUNT_LOCKED"
	CodeInvalidAPIKey      = "INVALID_API_KEY"
	CodeTokenExpired       = "TOKEN_EXPIRED"
	CodeQuotaInsufficient  = "QUOTA_INSUFFICIENT"
	CodeModelNotAvailable  = "MODEL_NOT_AVAILABLE"
	CodeModelMaintenance   = "MODEL_MAINTENANCE"
	CodeRateLimited        = "RATE_LIMITED"
	CodeUpstreamError      = "UPSTREAM_ERROR"
	CodeUpstreamTimeout    = "UPSTREAM_TIMEOUT"
	CodeRedemptionInvalid  = "REDEMPTION_INVALID"
	CodeRedemptionUsed     = "REDEMPTION_USED"
	CodeInternal           = "INTERNAL_ERROR"
)

// Error 表示一个可以直接返回给客户端的业务错误。
type Error struct {
	Status  int
	Code    string
	Message string
	Cause   error
}

func (e *Error) Error() string {
	if e.Cause != nil {
		return e.Code + ": " + e.Message + ": " + e.Cause.Error()
	}
	return e.Code + ": " + e.Message
}

func (e *Error) Unwrap() error { return e.Cause }

func E(status int, code, message string) *Error {
	return &Error{Status: status, Code: code, Message: message}
}

func Wrap(err error, status int, code, message string) *Error {
	return &Error{Status: status, Code: code, Message: message, Cause: err}
}

func Invalid(message string) *Error {
	return E(http.StatusBadRequest, CodeInvalidRequest, message)
}

func Unauthorized(message string) *Error {
	return E(http.StatusUnauthorized, CodeUnauthorized, message)
}

func Forbidden(message string) *Error {
	return E(http.StatusForbidden, CodeForbidden, message)
}

func NotFound(message string) *Error {
	return E(http.StatusNotFound, CodeNotFound, message)
}

func Conflict(message string) *Error {
	return E(http.StatusConflict, CodeConflict, message)
}

func Quota(message string) *Error {
	return E(http.StatusPaymentRequired, CodeQuotaInsufficient, message)
}

func RateLimited(message string) *Error {
	return E(http.StatusTooManyRequests, CodeRateLimited, message)
}

func Internal(err error) *Error {
	return Wrap(err, http.StatusInternalServerError, CodeInternal, "服务内部错误")
}

// As 提取 *Error，非业务错误统一为 500。
func As(err error) *Error {
	var appErr *Error
	if errors.As(err, &appErr) {
		return appErr
	}
	return Internal(err)
}

type errorBody struct {
	Error errorDetail `json:"error"`
}

type errorDetail struct {
	Message string `json:"message"`
	Type    string `json:"type"`
	Code    string `json:"code"`
}

// Abort 写入统一错误信封并中止请求。
func Abort(c *gin.Context, err error) {
	appErr := As(err)
	c.AbortWithStatusJSON(appErr.Status, errorBody{
		Error: errorDetail{
			Message: appErr.Message,
			Type:    "yuki_error",
			Code:    appErr.Code,
		},
	})
}

// Write 用于非 gin 场景（如 relay 手动构造响应）。
func Write(c *gin.Context, status int, code, message string) {
	c.AbortWithStatusJSON(status, errorBody{
		Error: errorDetail{Message: message, Type: "yuki_error", Code: code},
	})
}
