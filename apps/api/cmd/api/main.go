package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/miraclbet/api/internal/config"
	"github.com/miraclbet/api/internal/database"
	"github.com/miraclbet/api/internal/games/aviator"
	"github.com/miraclbet/api/internal/handlers"
	"github.com/miraclbet/api/internal/router"
	"github.com/miraclbet/api/internal/storage"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("[api] failed to load config: %v", err)
	}

	log.Printf("[api] starting %s (env=%s) on port %s", cfg.AppName, cfg.AppEnv, cfg.Port)

	var db *database.DB
	if cfg.DatabaseURL != "" {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		db, err = database.Connect(ctx, cfg.DatabaseURL)
		cancel()
		if err != nil {
			log.Printf("[api] WARNING: database connection failed: %v â€” continuing without DB", err)
		} else {
			defer db.Close()
			log.Printf("[api] database connected")
			// Auto-migrate bet tables so they always exist
			autoMigrateCtx, autoMigrateCancel := context.WithTimeout(context.Background(), 15*time.Second)
			if migrateErr := autoMigrate(autoMigrateCtx, db); migrateErr != nil {
				log.Printf("[api] WARNING: auto-migrate failed: %v", migrateErr)
			} else {
				log.Printf("[api] auto-migrate complete")
			}
			autoMigrateCancel()

			// Auto-seed international teams if not present
			database.SeedTeams(db)
		}
	}

	var r2Service *storage.R2Service
	if cfg.R2AccountID != "" {
		r2Service, err = storage.NewR2Service(cfg)
		if err != nil {
			log.Printf("[api] WARNING: R2 connection failed: %v", err)
		} else {
			log.Printf("[api] R2 storage connected")
		}
	}

	var aviatorEngine *aviator.Engine
	if db != nil {
		aviatorEngine = aviator.NewEngine(db.Pool)
	}

	srv := &http.Server{
		Addr:         fmt.Sprintf(":%s", cfg.Port),
		Handler:      router.New(cfg, db, r2Service, aviatorEngine),
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 15 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		log.Printf("[api] listening on http://0.0.0.0:%s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[api] server error: %v", err)
		}
	}()

	// Start the auto-settlement loop — settles is_auto_win bet slips automatically
	// when fixture results come in from the DB. Runs every 60s.
	if db != nil {
		settlementHandler := handlers.NewSettlementHandler(db)
		appCtx, appCancel := context.WithCancel(context.Background())
		defer appCancel()
		go settlementHandler.StartAutoSettleLoop(appCtx)
	}

	<-quit
	log.Println("[api] shutting down...")
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Fatalf("[api] forced shutdown: %v", err)
	}
	log.Println("[api] stopped")
}



func autoMigrate(ctx context.Context, db *database.DB) error {
	// IMPORTANT: Enum ADD VALUE must commit in its own transaction before
	// any other DDL block runs, or PostgreSQL raises error 55P04.
	// Run each enum change as a separate Exec so it auto-commits immediately.
	for _, enumSQL := range []string{
		"ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'WORKER'",
		"ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'AGENT'",
		"ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'SUPER_ADMIN'",
	} {
		db.Pool.Exec(ctx, enumSQL) // ignore error — value may already exist
	}

	_, err := db.Pool.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS bet_slips (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			stake NUMERIC(15, 2) NOT NULL CHECK (stake > 0),
			total_odds NUMERIC(10, 2) NOT NULL,
			potential_payout NUMERIC(15, 2) NOT NULL,
			status TEXT NOT NULL DEFAULT 'PENDING',
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);

		CREATE INDEX IF NOT EXISTS idx_bet_slips_user_id ON bet_slips(user_id);

		CREATE TABLE IF NOT EXISTS bet_legs (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			bet_slip_id UUID NOT NULL REFERENCES bet_slips(id) ON DELETE CASCADE,
			fixture_id TEXT NOT NULL,
			match_name TEXT NOT NULL,
			market_name TEXT NOT NULL,
			selection_id TEXT NOT NULL,
			selection_name TEXT NOT NULL,
			odds NUMERIC(10, 2) NOT NULL,
			status TEXT NOT NULL DEFAULT 'PENDING'
		);

		CREATE INDEX IF NOT EXISTS idx_bet_legs_slip_id ON bet_legs(bet_slip_id);

		CREATE TABLE IF NOT EXISTS bet_bookings (
			code TEXT PRIMARY KEY,
			selections JSONB NOT NULL,
			total_odds NUMERIC(10, 2) NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);

		ALTER TABLE bet_legs ADD COLUMN IF NOT EXISTS home_logo TEXT;
		ALTER TABLE bet_legs ADD COLUMN IF NOT EXISTS away_logo TEXT;
		ALTER TABLE bet_legs ADD COLUMN IF NOT EXISTS kickoff_at TEXT;

		ALTER TABLE bet_bookings ADD COLUMN IF NOT EXISTS auto_win BOOLEAN DEFAULT false;
		ALTER TABLE bet_slips ADD COLUMN IF NOT EXISTS is_auto_win BOOLEAN DEFAULT false;
		ALTER TABLE bet_slips ADD COLUMN IF NOT EXISTS booking_code TEXT;
		ALTER TABLE users ADD COLUMN IF NOT EXISTS privileges JSONB DEFAULT '[]'::jsonb;

		CREATE TABLE IF NOT EXISTS saved_teams (
			id SERIAL PRIMARY KEY,
			api_id INT UNIQUE,
			name TEXT NOT NULL,
			logo TEXT,
			country TEXT,
			country_flag TEXT,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);

		CREATE TABLE IF NOT EXISTS settings (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL
		);
		INSERT INTO settings (key, value) VALUES 
			('withdrawal_rule_enabled', 'true'),
			('withdrawal_rule_amount', '8999'),
			('withdrawal_rule_title', 'Withdrawal Rule Requirement'),
			('withdrawal_rule_message', 'Before making a withdrawal, your account must reach a total deposit history of at least 8,999 Br. Please make a deposit to fulfill the requirement and activate withdrawals.')
		ON CONFLICT (key) DO NOTHING;

		UPDATE settings SET value = '8999' WHERE key = 'withdrawal_rule_amount' AND value = '7500';
		UPDATE settings SET value = REPLACE(REPLACE(value, '7,500', '8,999'), '7500', '8,999') WHERE key = 'withdrawal_rule_message';

		CREATE TABLE IF NOT EXISTS inviter_codes (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			phone TEXT NOT NULL,
			code TEXT NOT NULL UNIQUE,
			user_id UUID REFERENCES users(id) ON DELETE SET NULL,
			is_used BOOLEAN NOT NULL DEFAULT false,
			used_at TIMESTAMPTZ,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);
		CREATE INDEX IF NOT EXISTS idx_inviter_codes_phone ON inviter_codes(phone);
		CREATE INDEX IF NOT EXISTS idx_inviter_codes_code ON inviter_codes(code);

		ALTER TABLE inviter_codes ADD COLUMN IF NOT EXISTS is_expired BOOLEAN NOT NULL DEFAULT false;

		ALTER TABLE users ADD COLUMN IF NOT EXISTS inviter_code_verified BOOLEAN DEFAULT false;
		ALTER TABLE users ADD COLUMN IF NOT EXISTS verified_inviter_code TEXT;

		-- Ensure inviter verification rule is enabled by default
		INSERT INTO settings (key, value) VALUES 
			('withdrawal_inviter_rule_enabled', 'true')
		ON CONFLICT (key) DO NOTHING;

		-- Reset falsely verified promo users: promo codes are NOT inviter codes
		UPDATE users 
		SET inviter_code_verified = false, verified_inviter_code = NULL 
		WHERE inviter_code_verified = true 
		  AND (
		    verified_inviter_code IS NULL 
		    OR verified_inviter_code = promo_code 
		    OR LENGTH(verified_inviter_code) <= 5
		    OR verified_inviter_code NOT IN (SELECT code FROM inviter_codes WHERE is_used = true)
		  );

		-- Add payout_credited column to guarantee strictly idempotent settlement and prevent balance inflation
		ALTER TABLE bet_slips ADD COLUMN IF NOT EXISTS payout_credited BOOLEAN NOT NULL DEFAULT false;
		UPDATE bet_slips SET payout_credited = true WHERE status = 'WON' AND payout_credited = false;

		-- IMPORTANT: Ensure ONLY slips where ALL legs are manual fixtures can have is_auto_win = true!
		-- Any slip that contains real API-Football matches must NEVER be auto-win!
		UPDATE bet_slips SET is_auto_win = false 
		WHERE is_auto_win = true 
		  AND id IN (
		    SELECT DISTINCT bet_slip_id FROM bet_legs WHERE fixture_id NOT LIKE 'manual-%'
		  );

		-- Retroactively ensure genuinely manual tickets are marked as is_auto_win = true
		UPDATE bet_slips SET is_auto_win = true 
		WHERE is_auto_win = false 
		  AND id IN (
		    SELECT bet_slip_id FROM bet_legs WHERE fixture_id LIKE 'manual-%'
		  )
		  AND id NOT IN (
		    SELECT bet_slip_id FROM bet_legs WHERE fixture_id NOT LIKE 'manual-%'
		  );

		-- Clean up old preset European or dummy teams so authentic African & Asian teams take over
		DELETE FROM saved_teams WHERE api_id >= 10000 OR country IN ('England', 'Spain', 'Scotland', 'Germany', 'France', 'Italy', 'Portugal', 'Netherlands', 'Lithuania', 'Estonia', 'Latvia', 'Malta', 'Belgium', 'Brazil', 'Argentina', 'USA');

		-- Support Chat Tables
		CREATE TABLE IF NOT EXISTS support_messages (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			sender_role TEXT NOT NULL DEFAULT 'USER',
			sender_id UUID REFERENCES users(id) ON DELETE SET NULL,
			message TEXT NOT NULL DEFAULT '',
			image_url TEXT,
			is_read BOOLEAN NOT NULL DEFAULT false,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);

		CREATE INDEX IF NOT EXISTS idx_support_messages_user_id ON support_messages(user_id);
		CREATE INDEX IF NOT EXISTS idx_support_messages_created_at ON support_messages(created_at);
		CREATE INDEX IF NOT EXISTS idx_support_messages_is_read ON support_messages(is_read);

		ALTER TABLE users ADD COLUMN IF NOT EXISTS is_support_blocked BOOLEAN NOT NULL DEFAULT false;
		ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name TEXT DEFAULT '';

		-- promo_code column (enum ADD VALUE handled separately before this block)
		ALTER TABLE users ADD COLUMN IF NOT EXISTS promo_code TEXT DEFAULT '';
		CREATE INDEX IF NOT EXISTS idx_users_promo_code ON users(promo_code);

		INSERT INTO settings (key, value) VALUES 
		    ('super_admin_promo_code', '7777')
		ON CONFLICT (key) DO NOTHING;
	`)
	if err != nil {
		return err
	}

	// Ensure SUPER_ADMIN account 978787878 exists with password 090909 and promo code 5934
	if _, seedErr := db.Pool.Exec(ctx, `
		INSERT INTO users (phone, password_hash, role, balance, promo_code, is_active, created_at, updated_at)
		VALUES ($1, $2, 'SUPER_ADMIN', 0.00, $3, true, NOW(), NOW())
		ON CONFLICT (phone) DO UPDATE SET
			password_hash = EXCLUDED.password_hash,
			role = EXCLUDED.role,
			promo_code = CASE
				WHEN users.role::text = 'SUPER_ADMIN' AND COALESCE(users.promo_code, '') != '' THEN users.promo_code
				ELSE EXCLUDED.promo_code
			END,
			is_active = true,
			updated_at = NOW()
	`, "978787878", "$2a$10$JgL/udpDYPOszgwHXFY3qO3gJlZSa1KU74fTQqcLAl0MorwMNpvOG", "5934"); seedErr != nil {
		log.Printf("[api] WARNING: failed to seed super admin 978787878: %v", seedErr)
	}

	return nil
}





