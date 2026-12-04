package authctx

import "github.com/gin-gonic/gin"

const (
	keyUser  = "yuki.auth.user"
	keyToken = "yuki.auth.token"
)

// User 是控制台 JWT 或数据面 API Key 解析出的用户快照。
type User struct {
	ID       uint64
	Username string
	Role     int
	Group    string
	Status   int
	Quota    int64
}

// Token 是数据面 API Key 的授权信息（不含明文与哈希）。
type Token struct {
	ID             uint64
	UserID         uint64
	KeyPrefix      string
	Status         int
	RemainQuota    int64
	UnlimitedQuota bool
	ModelLimits    []string
	IPLimits       []string
}

// AllowsModel 判断密钥白名单；空表示不限。
func (t *Token) AllowsModel(name string) bool {
	if len(t.ModelLimits) == 0 {
		return true
	}
	for _, m := range t.ModelLimits {
		if m == name {
			return true
		}
	}
	return false
}

func SetUser(c *gin.Context, user *User)    { c.Set(keyUser, user) }
func SetToken(c *gin.Context, token *Token) { c.Set(keyToken, token) }

func GetUser(c *gin.Context) (*User, bool) {
	v, ok := c.Get(keyUser)
	if !ok {
		return nil, false
	}
	u, ok := v.(*User)
	return u, ok
}

func MustUser(c *gin.Context) *User {
	u, _ := GetUser(c)
	return u
}

func GetToken(c *gin.Context) (*Token, bool) {
	v, ok := c.Get(keyToken)
	if !ok {
		return nil, false
	}
	t, ok := v.(*Token)
	return t, ok
}

func MustToken(c *gin.Context) *Token {
	t, _ := GetToken(c)
	return t
}
