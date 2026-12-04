package model

import (
	"database/sql/driver"
	"encoding/json"
	"errors"
)

// JSON 是 jsonb 列的轻量实现，避免引入额外 ORM 扩展。
type JSON []byte

func (j JSON) Value() (driver.Value, error) {
	if len(j) == 0 {
		return nil, nil
	}
	return []byte(j), nil
}

func (j *JSON) Scan(value any) error {
	if value == nil {
		*j = nil
		return nil
	}
	switch v := value.(type) {
	case []byte:
		*j = append((*j)[:0], v...)
	case string:
		*j = append((*j)[:0], v...)
	default:
		return errors.New("unsupported jsonb type")
	}
	return nil
}

func (j JSON) MarshalJSON() ([]byte, error) {
	if len(j) == 0 {
		return []byte("null"), nil
	}
	return j, nil
}

func (j *JSON) UnmarshalJSON(data []byte) error {
	*j = append((*j)[:0], data...)
	return nil
}

// StringSlice 解析 jsonb 数组为字符串切片；空值返回 nil。
func (j JSON) StringSlice() []string {
	if len(j) == 0 {
		return nil
	}
	var out []string
	if err := json.Unmarshal(j, &out); err != nil {
		return nil
	}
	return out
}

// JSONFromStrings 将字符串切片编码为 jsonb。
func JSONFromStrings(values []string) JSON {
	if values == nil {
		return nil
	}
	data, _ := json.Marshal(values)
	return JSON(data)
}

// JSONFromMap 将 map 编码为 jsonb。
func JSONFromMap(values map[string]string) JSON {
	if values == nil {
		return nil
	}
	data, _ := json.Marshal(values)
	return JSON(data)
}

func (j JSON) StringMap() map[string]string {
	if len(j) == 0 {
		return nil
	}
	var out map[string]string
	if err := json.Unmarshal(j, &out); err != nil {
		return nil
	}
	return out
}
