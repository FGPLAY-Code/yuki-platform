package service

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/crypto"
	"yuki-platform/internal/model"
)

type GenerateRedemptionInput struct {
	AmountUSD     float64 `json:"amountUsd"`
	Count         int     `json:"count"`
	ExpiresInDays int     `json:"expiresInDays"`
	Note          string  `json:"note"`
}

type GeneratedBatch struct {
	BatchNo   string    `json:"batchNo"`
	Quota     int64     `json:"quota"`
	Count     int       `json:"count"`
	Codes     []string  `json:"codes"`
	Note      string    `json:"note"`
	ExpiresAt time.Time `json:"expiresAt"`
}

type RedeemResult struct {
	Quota   int64 `json:"quota"`
	Balance int64 `json:"balance"`
}

type BatchInfo struct {
	BatchNo   string     `json:"batchNo"`
	Quota     int64      `json:"quota"`
	Count     int64      `json:"count"`
	Used      int64      `json:"used"`
	Voided    int64      `json:"voided"`
	Status    string     `json:"status"`
	Note      string     `json:"note"`
	CreatedAt time.Time  `json:"createdAt"`
	ExpiresAt *time.Time `json:"expiresAt,omitempty"`
}

// GenerateRedemptions 批量生成兑换码，明文只在本次返回。
func (s *Service) GenerateRedemptions(ctx context.Context, admin *model.User, in GenerateRedemptionInput, ip string) (*GeneratedBatch, error) {
	if in.AmountUSD < 0.01 {
		return nil, apperr.Invalid("面额至少为 $0.01")
	}
	if in.Count < 1 || in.Count > 500 {
		return nil, apperr.Invalid("生成数量需在 1–500 之间")
	}
	if in.ExpiresInDays < 1 || in.ExpiresInDays > 3650 {
		return nil, apperr.Invalid("有效期需在 1–3650 天之间")
	}
	quota := int64(math.Round(in.AmountUSD * float64(s.Cfg.QuotaPerUnit)))
	if quota < 1 {
		quota = 1
	}
	expiresAt := time.Now().UTC().Add(time.Duration(in.ExpiresInDays) * 24 * time.Hour)

	batchNo := ""
	for attempt := 0; attempt < 5; attempt++ {
		suffix, err := crypto.RandomBase62(4)
		if err != nil {
			return nil, apperr.Internal(err)
		}
		candidate := "RDM-" + time.Now().UTC().Format("20060102") + "-" + strings.ToUpper(suffix)
		var count int64
		if err := s.DB.WithContext(ctx).Model(&model.Redemption{}).Where("batch_no = ?", candidate).Count(&count).Error; err != nil {
			return nil, apperr.Internal(err)
		}
		if count == 0 {
			batchNo = candidate
			break
		}
	}
	if batchNo == "" {
		return nil, apperr.Internal(errors.New("generate batch number failed"))
	}

	codes := make([]string, 0, in.Count)
	rows := make([]model.Redemption, 0, in.Count)
	for i := 0; i < in.Count; i++ {
		code, err := crypto.GenerateRedemptionCode()
		if err != nil {
			return nil, apperr.Internal(err)
		}
		codes = append(codes, code)
		rows = append(rows, model.Redemption{
			CodeHash:  crypto.HashSHA256(crypto.NormalizeCode(code)),
			Quota:     quota,
			Status:    model.RedemptionUnused,
			CreatedBy: &admin.ID,
			BatchNo:   batchNo,
			Note:      strings.TrimSpace(in.Note),
			ExpiresAt: &expiresAt,
			CreatedAt: time.Now().UTC(),
		})
	}
	if err := s.DB.WithContext(ctx).CreateInBatches(&rows, 100).Error; err != nil {
		return nil, apperr.Internal(err)
	}

	s.Audit(ctx, admin, "生成兑换码", "批次 "+batchNo,
		fmt.Sprintf("%d 张 · 面额 %d quota", in.Count, quota), ip)

	return &GeneratedBatch{
		BatchNo:   batchNo,
		Quota:     quota,
		Count:     in.Count,
		Codes:     codes,
		Note:      in.Note,
		ExpiresAt: expiresAt,
	}, nil
}

// Redeem 使用兑换码充值；行锁 + 唯一哈希索引防并发双兑。
func (s *Service) Redeem(ctx context.Context, userID uint64, code, ip string) (*RedeemResult, error) {
	normalized := crypto.NormalizeCode(code)
	if len(normalized) < 12 {
		return nil, apperr.E(404, apperr.CodeRedemptionInvalid, "兑换码无效")
	}
	hash := crypto.HashSHA256(normalized)

	var result RedeemResult
	expired := false
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var redemption model.Redemption
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("code_hash = ?", hash).First(&redemption).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return apperr.E(404, apperr.CodeRedemptionInvalid, "兑换码无效")
			}
			return err
		}
		if redemption.Status == model.RedemptionUsed {
			return apperr.E(409, apperr.CodeRedemptionUsed, "该兑换码已被使用")
		}
		if redemption.Status == model.RedemptionVoid {
			return apperr.E(404, apperr.CodeRedemptionInvalid, "兑换码已作废")
		}
		now := time.Now().UTC()
		if redemption.ExpiresAt != nil && now.After(*redemption.ExpiresAt) {
			// 过期即作废并保留状态：返回 error 会回滚事务，所以这里提交更新，
			// 事务外再返回业务错误，避免过期码一直停留在“未使用”。
			if err := tx.Model(&model.Redemption{}).Where("id = ?", redemption.ID).
				Update("status", model.RedemptionVoid).Error; err != nil {
				return err
			}
			expired = true
			return nil
		}

		if err := tx.Model(&model.Redemption{}).Where("id = ? AND status = ?", redemption.ID, model.RedemptionUnused).
			Updates(map[string]any{
				"status":      model.RedemptionUsed,
				"user_id":     userID,
				"redeemed_at": now,
			}).Error; err != nil {
			return err
		}

		row := tx.Raw(
			`UPDATE users SET quota = quota + ?, updated_at = now() WHERE id = ? RETURNING quota`,
			redemption.Quota, userID,
		).Row()
		if err := row.Scan(&result.Balance); err != nil {
			return err
		}
		result.Quota = redemption.Quota

		return tx.Create(&model.Log{
			Type:      model.LogTypeRecharge,
			UserID:    userID,
			Quota:     redemption.Quota,
			Content:   "兑换码充值 · 批次 " + redemption.BatchNo,
			RequestID: s.newRequestID(),
			IP:        ip,
			Status:    model.LogStatusSuccess,
			CreatedAt: now,
		}).Error
	})
	if err != nil {
		if _, ok := err.(*apperr.Error); ok {
			return nil, err
		}
		return nil, apperr.Internal(err)
	}
	if expired {
		return nil, apperr.E(404, apperr.CodeRedemptionInvalid, "兑换码已过期")
	}

	s.Store.SetQuotaSnapshot(ctx, userID, result.Balance)
	return &result, nil
}

// MyRedemptions 当前用户兑换记录。
func (s *Service) MyRedemptions(ctx context.Context, userID uint64) ([]model.Redemption, error) {
	var rows []model.Redemption
	if err := s.DB.WithContext(ctx).
		Where("user_id = ?", userID).
		Order("redeemed_at DESC").Limit(50).Find(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	return rows, nil
}

// ListRedemptionBatches 管理端按批次聚合。
func (s *Service) ListRedemptionBatches(ctx context.Context) ([]BatchInfo, error) {
	var rows []BatchInfo
	err := s.DB.WithContext(ctx).Raw(`
		SELECT batch_no,
		       MIN(quota) AS quota,
		       COUNT(*) AS count,
		       COUNT(*) FILTER (WHERE status = 2) AS used,
		       COUNT(*) FILTER (WHERE status = 3) AS voided,
		       MIN(note) AS note,
		       MIN(created_at) AS created_at,
		       MAX(expires_at) AS expires_at
		FROM redemptions
		WHERE batch_no <> ''
		GROUP BY batch_no
		ORDER BY MIN(created_at) DESC
		LIMIT 100`).Scan(&rows).Error
	if err != nil {
		return nil, apperr.Internal(err)
	}
	for i := range rows {
		if rows[i].Count > 0 && rows[i].Voided >= rows[i].Count {
			rows[i].Status = "void"
		} else {
			rows[i].Status = "active"
		}
	}
	return rows, nil
}

// VoidBatch 作废一个批次中所有未使用的兑换码。
func (s *Service) VoidBatch(ctx context.Context, admin *model.User, batchNo, ip string) (int64, error) {
	batchNo = strings.TrimSpace(batchNo)
	if batchNo == "" {
		return 0, apperr.Invalid("批次号不能为空")
	}
	res := s.DB.WithContext(ctx).Model(&model.Redemption{}).
		Where("batch_no = ? AND status = ?", batchNo, model.RedemptionUnused).
		Update("status", model.RedemptionVoid)
	if res.Error != nil {
		return 0, apperr.Internal(res.Error)
	}
	s.Audit(ctx, admin, "作废兑换码批次", batchNo, fmt.Sprintf("%d 张未使用兑换码", res.RowsAffected), ip)
	return res.RowsAffected, nil
}

// VoidRedemption 作废单个兑换码。
func (s *Service) VoidRedemption(ctx context.Context, admin *model.User, id uint64, ip string) error {
	res := s.DB.WithContext(ctx).Model(&model.Redemption{}).
		Where("id = ? AND status = ?", id, model.RedemptionUnused).
		Update("status", model.RedemptionVoid)
	if res.Error != nil {
		return apperr.Internal(res.Error)
	}
	if res.RowsAffected == 0 {
		return apperr.Conflict("兑换码不存在或已使用")
	}
	s.Audit(ctx, admin, "作废兑换码", fmt.Sprintf("兑换码 #%d", id), "", ip)
	return nil
}
