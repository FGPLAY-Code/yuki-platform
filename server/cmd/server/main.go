package main

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"yuki-platform/internal/common/crypto"
	"yuki-platform/internal/common/logger"
	"yuki-platform/internal/config"
	"yuki-platform/internal/metrics"
	"yuki-platform/internal/model"
	"yuki-platform/internal/router"
	"yuki-platform/internal/scheduler"
	"yuki-platform/internal/service"
	"yuki-platform/internal/store"
)

func main() {
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "genkeys":
			genKeys()
			return
		case "healthcheck":
			healthcheck()
			return
		case "reencrypt":
			if err := reencryptKeys(); err != nil {
				fmt.Fprintln(os.Stderr, "reencrypt failed:", err)
				os.Exit(1)
			}
			return
		}
	}
	if err := run(); err != nil {
		slog.Error("server exited", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := logger.New(cfg.Env)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// 主密钥：生产必须注入；开发态缺失时临时生成（重启后旧渠道密钥不可解）。
	var masterKey []byte
	if cfg.MasterKey == "" {
		if cfg.IsProduction() {
			return errors.New("MASTER_KEY is required in production")
		}
		masterKey = make([]byte, 32)
		if _, err := rand.Read(masterKey); err != nil {
			return err
		}
		log.Warn("MASTER_KEY is empty; generated an ephemeral key (channel keys will be unreadable after restart)")
	} else {
		masterKey, err = crypto.ParseMasterKey(cfg.MasterKey)
		if err != nil {
			return err
		}
	}
	var previousKey []byte
	if cfg.MasterKeyPrevious != "" {
		previousKey, err = crypto.ParseMasterKey(cfg.MasterKeyPrevious)
		if err != nil {
			return fmt.Errorf("parse previous master key: %w", err)
		}
	}
	cipher, err := crypto.NewCipher(masterKey, previousKey)
	if err != nil {
		return err
	}

	db, err := model.Open(cfg.DatabaseURL)
	if err != nil {
		return err
	}
	sqlDB, _ := db.DB()
	defer sqlDB.Close()

	if cfg.AutoMigrate {
		if err := model.AutoMigrate(db); err != nil {
			return fmt.Errorf("auto migrate: %w", err)
		}
	}

	redisStore, err := store.New(ctx, cfg.RedisURL)
	if err != nil {
		return err
	}
	defer redisStore.Close()

	svc, err := service.New(db, redisStore, cfg, cipher, log)
	if err != nil {
		return err
	}
	if err := svc.Bootstrap(ctx); err != nil {
		return fmt.Errorf("bootstrap: %w", err)
	}

	sched := scheduler.Start(ctx, svc, log)
	defer sched.Stop()

	handler := router.New(svc, cfg, log)
	server := &http.Server{
		Addr:              fmt.Sprintf(":%d", cfg.Port),
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}

	// Prometheus 指标走独立回环端口，避免随业务域名暴露。
	var metricsServer *http.Server
	if cfg.MetricsPort > 0 {
		metricsServer = &http.Server{
			Addr:              fmt.Sprintf("127.0.0.1:%d", cfg.MetricsPort),
			Handler:           metrics.Handler(),
			ReadHeaderTimeout: 5 * time.Second,
		}
		go func() {
			log.Info("metrics listening", "addr", metricsServer.Addr)
			if err := metricsServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
				log.Error("metrics server failed", "err", err)
			}
		}()
	}

	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(),
			time.Duration(cfg.ShutdownSeconds)*time.Second)
		defer cancel()
		log.Info("shutting down")
		if metricsServer != nil {
			_ = metricsServer.Shutdown(shutdownCtx)
		}
		if err := server.Shutdown(shutdownCtx); err != nil {
			log.Error("graceful shutdown failed", "err", err)
			_ = server.Close()
		}
	}()

	log.Info("yuki platform starting", "port", cfg.Port, "env", cfg.Env)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	log.Info("server stopped")
	return nil
}

func genKeys() {
	master, err := crypto.RandomBytesBase64(32)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	private, public, err := crypto.GenerateEd25519Keys()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	pubKey, err := crypto.ParseEd25519Public(public)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Printf("MASTER_KEY=%s\n", master)
	fmt.Printf("JWT_PRIVATE_KEY=%s\n", private)
	fmt.Printf("JWT_PUBLIC_KEY=%s\n", public)
	fmt.Printf("JWT_KID=%s\n", crypto.KeyID(pubKey))
	fmt.Println("# 轮换 JWT 密钥时，把旧 JWT_PUBLIC_KEY 填到 JWT_PREVIOUS_PUBLIC_KEY；旧 token 全部过期后移除。")
	fmt.Println("# 轮换 MASTER_KEY 时，新密钥填 MASTER_KEY、旧密钥填 MASTER_KEY_PREVIOUS，然后执行: yuki-server reencrypt")
}

func healthcheck() {
	port := os.Getenv("SERVER_PORT")
	if port == "" {
		port = "8080"
	}
	client := &http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get("http://127.0.0.1:" + port + "/healthz")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		fmt.Fprintln(os.Stderr, "unhealthy status:", strconv.Itoa(resp.StatusCode))
		os.Exit(1)
	}
}
