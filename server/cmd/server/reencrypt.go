package main

import (
	"errors"
	"fmt"
	"os"

	"yuki-platform/internal/common/crypto"
	"yuki-platform/internal/config"
	"yuki-platform/internal/model"
)

// reencryptKeys 把渠道密钥从旧主密钥（v1）批量迁移到当前主密钥（v2）。
// 前提：MASTER_KEY 为新密钥，MASTER_KEY_PREVIOUS 为旧密钥；
// 命令可重复执行，已是当前版本的密文会被跳过。
func reencryptKeys() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	if cfg.MasterKey == "" {
		return errors.New("MASTER_KEY is required")
	}
	if cfg.MasterKeyPrevious == "" {
		return errors.New("MASTER_KEY_PREVIOUS is required for re-encryption")
	}
	current, err := crypto.ParseMasterKey(cfg.MasterKey)
	if err != nil {
		return fmt.Errorf("parse MASTER_KEY: %w", err)
	}
	previous, err := crypto.ParseMasterKey(cfg.MasterKeyPrevious)
	if err != nil {
		return fmt.Errorf("parse MASTER_KEY_PREVIOUS: %w", err)
	}
	cipher, err := crypto.NewCipher(current, previous)
	if err != nil {
		return err
	}

	dryRun := false
	for _, arg := range os.Args[2:] {
		if arg == "--dry-run" {
			dryRun = true
		}
	}

	db, err := model.Open(cfg.DatabaseURL)
	if err != nil {
		return err
	}
	sqlDB, _ := db.DB()
	defer sqlDB.Close()

	var channels []model.Channel
	if err := db.Select("id", "name", "api_key_enc").Find(&channels).Error; err != nil {
		return fmt.Errorf("load channels: %w", err)
	}

	var rotated, skipped, failed int
	for _, ch := range channels {
		if len(ch.APIKeyEnc) == 0 || cipher.IsCurrent(ch.APIKeyEnc) {
			skipped++
			continue
		}
		plain, err := cipher.Decrypt(ch.APIKeyEnc)
		if err != nil {
			failed++
			fmt.Fprintf(os.Stderr, "channel %d (%s): decrypt: %v\n", ch.ID, ch.Name, err)
			continue
		}
		encrypted, err := cipher.Encrypt(plain)
		if err != nil {
			failed++
			fmt.Fprintf(os.Stderr, "channel %d (%s): encrypt: %v\n", ch.ID, ch.Name, err)
			continue
		}
		if !dryRun {
			if err := db.Model(&model.Channel{}).Where("id = ?", ch.ID).
				Update("api_key_enc", encrypted).Error; err != nil {
				failed++
				fmt.Fprintf(os.Stderr, "channel %d (%s): update: %v\n", ch.ID, ch.Name, err)
				continue
			}
		}
		rotated++
	}

	action := "rotated"
	if dryRun {
		action = "would rotate"
	}
	fmt.Printf("reencrypt: %s=%d skipped=%d failed=%d current_version=v%d\n",
		action, rotated, skipped, failed, cipher.CurrentVersion())
	if failed > 0 {
		return fmt.Errorf("%d channel(s) failed to re-encrypt", failed)
	}
	return nil
}
