// inbound-mail-service receives client replies for reply.<agency-domain> (IATS-273) and hands
// each one to application-service. See services-go/inbound-mail-service/README.md.
package main

import (
	"context"
	"crypto/tls"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/emersion/go-smtp"

	"github.com/jobocate/inbound-mail-service/internal/appclient"
	"github.com/jobocate/inbound-mail-service/internal/config"
	"github.com/jobocate/inbound-mail-service/internal/recipients"
	"github.com/jobocate/inbound-mail-service/internal/smtpd"
)

func main() {
	cfg, err := config.Load(os.Getenv)
	level := slog.LevelInfo
	_ = level.UnmarshalText([]byte(cfg.LogLevel))
	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: level}))
	if err != nil {
		log.Error("config_invalid", "error", err)
		os.Exit(2)
	}

	var tlsCfg *tls.Config
	if cfg.TLSCertFile != "" {
		cert, err := tls.LoadX509KeyPair(cfg.TLSCertFile, cfg.TLSKeyFile)
		if err != nil {
			log.Error("tls_load_failed", "error", err)
			os.Exit(2)
		}
		tlsCfg = &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}
	}

	client := appclient.New(cfg.AppURL, cfg.InternalToken)
	srv := smtpd.New(smtpd.Config{
		Addr: cfg.SMTPAddr, Hostname: cfg.SMTPHostname, MaxBytes: cfg.MaxBytes,
		MaxRecipients: cfg.MaxRecipients, TLS: tlsCfg,
	}, smtpd.Deps{
		Recipients: recipients.New(client, cfg.LookupCacheTTL),
		Deliverer:  client,
		Resolver:   net.DefaultResolver,
		Log:        log,
	})

	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	health := &http.Server{Addr: cfg.HTTPAddr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}

	go func() {
		log.Info("http_listen", "addr", cfg.HTTPAddr)
		if err := health.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("http_stopped", "error", err)
			os.Exit(1)
		}
	}()
	go func() {
		log.Info("smtp_listen", "addr", cfg.SMTPAddr, "hostname", cfg.SMTPHostname, "starttls", tlsCfg != nil,
			"max_bytes", cfg.MaxBytes, "max_recipients", cfg.MaxRecipients)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, smtp.ErrServerClosed) {
			log.Error("smtp_stopped", "error", err)
			os.Exit(1)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
	_ = health.Shutdown(ctx)
}
