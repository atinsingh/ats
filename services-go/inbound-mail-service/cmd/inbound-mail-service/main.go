// inbound-mail-service receives client replies for reply.<agency-domain> (IATS-273) and hands
// each one to application-service. See services-go/inbound-mail-service/README.md.
package main

import (
	"context"
	"errors"
	"fmt"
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
	"github.com/jobocate/inbound-mail-service/internal/proxyproto"
	"github.com/jobocate/inbound-mail-service/internal/ratelimit"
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

	tlsCfg, err := config.LoadTLS(cfg.TLSCertFile, cfg.TLSKeyFile)
	if err != nil {
		log.Error("tls_load_failed", "error", err)
		os.Exit(2)
	}
	limiter := ratelimit.New(ratelimit.Limits{
		MaxConcurrent: cfg.MaxConnPerIP, ConnsPerMinute: cfg.ConnPerMinute, MessagesPerHour: cfg.MsgPerHour,
		MaxDataPerNetwork: cfg.MaxDataPerNetwork,
		FailedRcpts:       cfg.MaxFailedRcpt, FailWindow: cfg.FailedRcptWindow, Overrides: cfg.RelayOverrides,
		MaxConnections: cfg.MaxConnections, MaxConcurrentData: cfg.MaxConcurrentData, DataByteBudget: cfg.DataByteBudget,
		IPv4Factor24: cfg.IPv4Factor24, IPv6Factor56: cfg.IPv6Factor56, IPv6Factor48: cfg.IPv6Factor48,
	}, nil)

	client := appclient.New(cfg.AppURL, cfg.InboundToken)
	srv := smtpd.New(smtpd.Config{
		Addr: cfg.SMTPAddr, Hostname: cfg.SMTPHostname, MaxBytes: cfg.MaxBytes,
		MaxRecipients: cfg.MaxRecipients, TLS: tlsCfg,
		MaxFailedRcpt: cfg.MaxFailedRcptPerSession, MaxConcurrentData: cfg.MaxConcurrentData,
		DataDeadline: cfg.DataDeadline, DataByteBudget: cfg.DataByteBudget,
	}, smtpd.Deps{
		Recipients: recipients.New(client, cfg.LookupCacheTTL),
		Deliverer:  client,
		Resolver:   net.DefaultResolver,
		Log:        log,
		Limiter:    limiter,
	})

	mux := http.NewServeMux()
	// Prometheus text format; scrape from inside the cluster only.
	mux.HandleFunc("/metrics", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		fmt.Fprintf(w, "# HELP inbound_rcpt_ceiling_hits_total RCPTs answered 450 because the network was over its failed-recipient ceiling.\n"+
			"# TYPE inbound_rcpt_ceiling_hits_total counter\ninbound_rcpt_ceiling_hits_total %d\n", limiter.CeilingHits())
	})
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
			"max_bytes", cfg.MaxBytes, "max_recipients", cfg.MaxRecipients, "max_conn_per_ip", cfg.MaxConnPerIP,
			"conn_per_minute", cfg.ConnPerMinute, "msg_per_hour", cfg.MsgPerHour,
			"max_connections", cfg.MaxConnections, "trusted_proxies", len(cfg.TrustedProxies))
		base, err := net.Listen("tcp", cfg.SMTPAddr)
		if err != nil {
			log.Error("smtp_listen_failed", "error", err)
			os.Exit(1)
		}
		// TCP -> PROXY header (trusted balancers only) -> rate limits -> SMTP.
		proxied := &proxyproto.Listener{Listener: base, Trusted: cfg.TrustedProxies, HeaderTimeout: cfg.ProxyHeaderTimeout,
			MaxPending:    cfg.ProxyMaxPending,
			OnAcceptError: func(err error) { log.Warn("accept_failed_retrying", "error", err) },
			OnReject: func(remote net.Addr, err error) {
				log.Warn("proxy_header_rejected", "source", remote.String(), "error", err)
			}}
		ln := &ratelimit.Listener{Listener: proxied, Limiter: limiter, Hostname: cfg.SMTPHostname,
			OnRefuse: func(ip net.IP, r ratelimit.Reason) {
				log.Info("connection_rate_limited", "network", ratelimit.Key(ip), "limit", string(r))
			}}
		if err := srv.Serve(ln); err != nil && !errors.Is(err, smtp.ErrServerClosed) {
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
