-- =====================================================================
-- AI-BOS — Private AI Business Operating System
-- Migration 001: initial schema
-- Target: MySQL 8.0.16+ and MariaDB 10.6+ (InnoDB, utf8mb4)
-- Design document: docs/DATABASE_DESIGN.md
--
-- HOW TO RUN (local development database only — never production):
--   1. Create an empty database, e.g.
--        CREATE DATABASE aibos_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
--   2. Run this file, then 002_seed_portfolio.sql, against that database.
--
-- CONVENTIONS (see DATABASE_DESIGN.md §3):
--   * Primary keys: BIGINT UNSIGNED AUTO_INCREMENT (lookup tables: SMALLINT UNSIGNED).
--   * Every timestamp is stored in UTC. The application MUST run
--     SET time_zone = '+00:00' on every connection; IST is applied only on display.
--   * Money: DECIMAL(18,2) + currency_code CHAR(3) (default 'INR').
--     AI token prices / per-call AI costs use DECIMAL(18,6) because a single call
--     can cost a fraction of a paisa/cent.
--   * Soft delete: deleted_at DATETIME NULL on business records that users edit.
--     Append-only logs (audit, access, task logs, events) have no update/delete.
--   * Secrets are NEVER stored here. Tables hold a secret_reference_id that points
--     to secret_references, which stores only WHERE the secret lives (e.g. an
--     environment variable name) and a masked hint.
--   * Business isolation: every business-specific row has business_id NOT NULL.
--     Child rows use composite foreign keys (business_id, parent_id) so a record
--     can never point at a parent that belongs to a different business.
--   * Constraint names are globally unique (MySQL requires it per schema).
-- =====================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- =====================================================================
-- 0. LOOKUP / REFERENCE TABLES
-- =====================================================================

CREATE TABLE currencies (
  code            CHAR(3)       NOT NULL COMMENT 'ISO 4217 code, e.g. INR, USD',
  name            VARCHAR(64)   NOT NULL,
  minor_units     TINYINT UNSIGNED NOT NULL DEFAULT 2 COMMENT 'Decimal places used by the currency',
  is_active       TINYINT(1)    NOT NULL DEFAULT 1,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (code),
  CONSTRAINT chk_currencies_code CHECK (code REGEXP '^[A-Z]{3}$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='ISO currencies allowed for money columns. INR is the default.';

CREATE TABLE portfolio_sectors (
  id              SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sector_number   TINYINT UNSIGNED  NOT NULL COMMENT 'Stage number from spec section 6 (1-10)',
  name            VARCHAR(120)  NOT NULL,
  description     VARCHAR(500)  NULL,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_portfolio_sectors_number (sector_number),
  UNIQUE KEY uq_portfolio_sectors_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='The 10 portfolio groups from spec section 6 (AI services, Agriculture, ...).';

CREATE TABLE business_stages (
  id              SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code            VARCHAR(32)   NOT NULL,
  name            VARCHAR(64)   NOT NULL,
  sort_order      SMALLINT UNSIGNED NOT NULL,
  is_terminal     TINYINT(1)    NOT NULL DEFAULT 0,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_business_stages_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Lifecycle stage of a business: idea, research, validation ... closed.';

CREATE TABLE business_statuses (
  id              SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code            VARCHAR(32)   NOT NULL,
  name            VARCHAR(64)   NOT NULL,
  sort_order      SMALLINT UNSIGNED NOT NULL,
  counts_as_active TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'Included in "Active business units" on the dashboard',
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_business_statuses_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Governance status of a business: proposed, approved, active, paused, closed.';

CREATE TABLE task_statuses (
  id              SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code            VARCHAR(32)   NOT NULL,
  name            VARCHAR(64)   NOT NULL,
  sort_order      SMALLINT UNSIGNED NOT NULL,
  is_terminal     TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Completed / failed / cancelled',
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_task_statuses_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Task states from spec 5.D: created, queued, assigned, running, ...';

CREATE TABLE departments (
  id              SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code            VARCHAR(48)   NOT NULL,
  name            VARCHAR(100)  NOT NULL,
  description     VARCHAR(500)  NULL,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_departments_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Standard department catalogue shared by businesses and AI agents.';

-- =====================================================================
-- 1. CORE: users, roles, permissions
-- =====================================================================

CREATE TABLE users (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email               VARCHAR(254)  NOT NULL,
  display_name        VARCHAR(120)  NOT NULL,
  password_hash       VARCHAR(255)  NULL COMMENT 'Argon2id/bcrypt one-way hash. NEVER a plaintext password.',
  is_founder          TINYINT(1)    NOT NULL DEFAULT 0,
  status              VARCHAR(16)   NOT NULL DEFAULT 'active',
  mfa_enabled         TINYINT(1)    NOT NULL DEFAULT 0,
  mfa_secret_reference_id BIGINT UNSIGNED NULL COMMENT 'Points to secret_references; the TOTP seed itself lives in the secret store',
  failed_login_count  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  locked_until        DATETIME      NULL,
  last_login_at       DATETIME      NULL,
  timezone            VARCHAR(64)   NOT NULL DEFAULT 'Asia/Kolkata' COMMENT 'Display time zone only; storage is UTC',
  locale              VARCHAR(16)   NOT NULL DEFAULT 'en-IN',
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY ix_users_status (status),
  CONSTRAINT chk_users_status CHECK (status IN ('active','locked','disabled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Human users who can sign in. Founder-only at first; no public signup.';

CREATE TABLE roles (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code            VARCHAR(64)   NOT NULL,
  name            VARCHAR(120)  NOT NULL,
  description     VARCHAR(500)  NULL,
  is_system       TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Built-in role that cannot be deleted',
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Named bundles of permissions (founder, portfolio_viewer, business_operator...).';

CREATE TABLE permissions (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code            VARCHAR(100)  NOT NULL COMMENT 'module.resource.action, e.g. finance.invoice.read',
  module          VARCHAR(64)   NOT NULL,
  description     VARCHAR(500)  NULL,
  is_sensitive    TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Use always triggers an approval policy check',
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_code (code),
  KEY ix_permissions_module (module)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Atomic actions that can be granted to roles (humans) or agents.';

CREATE TABLE role_permissions (
  role_id             BIGINT UNSIGNED NOT NULL,
  permission_id       BIGINT UNSIGNED NOT NULL,
  granted_by_user_id  BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (role_id, permission_id),
  KEY ix_role_permissions_permission (permission_id),
  CONSTRAINT fk_role_permissions_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_role_permissions_permission FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE,
  CONSTRAINT fk_role_permissions_granted_by FOREIGN KEY (granted_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Which permissions each role carries (many-to-many).';

CREATE TABLE user_roles (
  user_id             BIGINT UNSIGNED NOT NULL,
  role_id             BIGINT UNSIGNED NOT NULL,
  granted_by_user_id  BIGINT UNSIGNED NULL,
  approval_id         BIGINT UNSIGNED NULL COMMENT 'Permission changes require approval (FK added at end of file)',
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, role_id),
  KEY ix_user_roles_role (role_id),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_roles_granted_by FOREIGN KEY (granted_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Which roles each human user holds (global). Business scope is in user_business_access.';

CREATE TABLE user_sessions (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id             BIGINT UNSIGNED NOT NULL,
  session_token_hash  CHAR(64)      NOT NULL COMMENT 'SHA-256 of the session token; the raw token is only in the browser cookie',
  ip_address          VARBINARY(16) NULL COMMENT 'IPv4/IPv6 via INET6_ATON',
  user_agent          VARCHAR(512)  NULL,
  mfa_verified_at     DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at        DATETIME      NULL,
  expires_at          DATETIME      NOT NULL,
  revoked_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_sessions_token (session_token_hash),
  KEY ix_user_sessions_user (user_id, expires_at),
  CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Server-side login sessions (session management + forced logout).';

-- =====================================================================
-- 2. PORTFOLIO
-- =====================================================================

CREATE TABLE parent_company (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  singleton_guard     TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Always 1: guarantees exactly one parent company row',
  legal_name          VARCHAR(200)  NOT NULL,
  display_name        VARCHAR(200)  NOT NULL,
  country_code        CHAR(2)       NOT NULL DEFAULT 'IN',
  base_currency_code  CHAR(3)       NOT NULL DEFAULT 'INR',
  default_timezone    VARCHAR(64)   NOT NULL DEFAULT 'Asia/Kolkata',
  registration_number VARCHAR(64)   NULL COMMENT 'e.g. CIN; UNKNOWN until founder confirms',
  tax_identifier      VARCHAR(32)   NULL COMMENT 'e.g. GSTIN/PAN; UNKNOWN until founder confirms',
  website_url         VARCHAR(500)  NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_parent_company_singleton (singleton_guard),
  CONSTRAINT chk_parent_company_singleton CHECK (singleton_guard = 1),
  CONSTRAINT fk_parent_company_currency FOREIGN KEY (base_currency_code) REFERENCES currencies (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='The single parent technology company that owns AI-BOS and all business units.';

CREATE TABLE businesses (
  id                      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  parent_company_id       BIGINT UNSIGNED NOT NULL,
  business_number         SMALLINT UNSIGNED NOT NULL COMMENT '1..999; 1-100 are the spec portfolio',
  business_code           CHAR(7)       NOT NULL COMMENT 'Human business ID: BUS-001 .. BUS-100',
  name                    VARCHAR(200)  NOT NULL,
  sector_id               SMALLINT UNSIGNED NOT NULL,
  industry                VARCHAR(120)  NULL,
  description             TEXT          NULL,
  owner_user_id           BIGINT UNSIGNED NULL COMMENT 'Responsible human (founder initially)',
  responsible_department_id SMALLINT UNSIGNED NULL,
  stage_id                SMALLINT UNSIGNED NOT NULL,
  status_id               SMALLINT UNSIGNED NOT NULL,
  launch_date             DATE          NULL,
  target_market           TEXT          NULL,
  customer_profile        TEXT          NULL,
  problem_statement       TEXT          NULL,
  product_or_service      TEXT          NULL,
  revenue_model           VARCHAR(32)   NOT NULL DEFAULT 'undecided',
  pricing_model           VARCHAR(255)  NULL,
  primary_website_url     VARCHAR(500)  NULL,
  risk_status             VARCHAR(16)   NOT NULL DEFAULT 'unassessed',
  health_score            DECIMAL(5,2)  NULL COMMENT '0-100; NULL until computed from real data',
  health_score_classification VARCHAR(10) NULL COMMENT 'actual/estimate/forecast/sample',
  health_score_updated_at DATETIME      NULL,
  base_currency_code      CHAR(3)       NOT NULL DEFAULT 'INR',
  timezone                VARCHAR(64)   NOT NULL DEFAULT 'Asia/Kolkata',
  default_locale          VARCHAR(16)   NOT NULL DEFAULT 'en-IN',
  is_internal             TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '1 for BUS-001 AI-BOS Internal Operations',
  is_regulated            TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Healthcare/finance units needing extra controls',
  created_by_user_id      BIGINT UNSIGNED NULL,
  created_at              DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at              DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_businesses_code (business_code),
  UNIQUE KEY uq_businesses_number (business_number),
  UNIQUE KEY uq_businesses_name (name),
  KEY ix_businesses_sector (sector_id),
  KEY ix_businesses_stage (stage_id),
  KEY ix_businesses_status (status_id),
  KEY ix_businesses_owner (owner_user_id),
  KEY ix_businesses_parent (parent_company_id),
  CONSTRAINT chk_businesses_code CHECK (business_code REGEXP '^BUS-[0-9]{3}$'),
  CONSTRAINT chk_businesses_number CHECK (business_number BETWEEN 1 AND 999),
  CONSTRAINT chk_businesses_revenue_model CHECK (revenue_model IN ('service_fees','saas_subscription','enterprise_licensing','transaction_commission','marketplace_fees','api_usage','consulting_implementation','mixed','undecided','internal')),
  CONSTRAINT chk_businesses_risk CHECK (risk_status IN ('unassessed','low','medium','high','critical')),
  CONSTRAINT chk_businesses_health CHECK (health_score IS NULL OR (health_score >= 0 AND health_score <= 100)),
  CONSTRAINT chk_businesses_health_class CHECK (health_score_classification IS NULL OR health_score_classification IN ('actual','estimate','forecast','sample')),
  CONSTRAINT fk_businesses_parent FOREIGN KEY (parent_company_id) REFERENCES parent_company (id),
  CONSTRAINT fk_businesses_sector FOREIGN KEY (sector_id) REFERENCES portfolio_sectors (id),
  CONSTRAINT fk_businesses_owner FOREIGN KEY (owner_user_id) REFERENCES users (id),
  CONSTRAINT fk_businesses_department FOREIGN KEY (responsible_department_id) REFERENCES departments (id),
  CONSTRAINT fk_businesses_stage FOREIGN KEY (stage_id) REFERENCES business_stages (id),
  CONSTRAINT fk_businesses_status FOREIGN KEY (status_id) REFERENCES business_statuses (id),
  CONSTRAINT fk_businesses_currency FOREIGN KEY (base_currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_businesses_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Central registry of business units BUS-001..BUS-100.';

CREATE TABLE user_business_access (
  user_id             BIGINT UNSIGNED NOT NULL,
  business_id         BIGINT UNSIGNED NOT NULL,
  access_level        VARCHAR(16)   NOT NULL DEFAULT 'read',
  can_view_pii        TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'May see customer personal data, not just aggregates',
  granted_by_user_id  BIGINT UNSIGNED NULL,
  expires_at          DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, business_id),
  KEY ix_user_business_access_business (business_id),
  CONSTRAINT chk_user_business_access_level CHECK (access_level IN ('aggregate','read','write','admin')),
  CONSTRAINT fk_user_business_access_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_business_access_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_business_access_granted_by FOREIGN KEY (granted_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Row-level isolation grants: which human may see which business, and how much.';

CREATE TABLE business_domains (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  domain_name         VARCHAR(253)  NOT NULL,
  purpose             VARCHAR(16)   NOT NULL DEFAULT 'website',
  is_primary          TINYINT(1)    NOT NULL DEFAULT 0,
  primary_business_key BIGINT UNSIGNED AS (CASE WHEN is_primary = 1 THEN business_id ELSE NULL END) STORED COMMENT 'Helper: allows only one primary domain per business',
  registrar           VARCHAR(120)  NULL,
  hosting_provider    VARCHAR(120)  NULL,
  ssl_status          VARCHAR(16)   NOT NULL DEFAULT 'unknown',
  verification_status VARCHAR(16)   NOT NULL DEFAULT 'unverified',
  expires_on          DATE          NULL,
  notes               VARCHAR(1000) NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_business_domains_domain (domain_name),
  UNIQUE KEY uq_business_domains_primary (primary_business_key),
  KEY ix_business_domains_business (business_id),
  KEY ix_business_domains_expiry (expires_on),
  CONSTRAINT chk_business_domains_purpose CHECK (purpose IN ('website','email','app','redirect','other')),
  CONSTRAINT chk_business_domains_ssl CHECK (ssl_status IN ('unknown','none','valid','expiring','expired')),
  CONSTRAINT chk_business_domains_verif CHECK (verification_status IN ('unverified','verified')),
  CONSTRAINT fk_business_domains_business FOREIGN KEY (business_id) REFERENCES businesses (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Websites/domains owned or used by each business (record only; AI-BOS never edits DNS).';

CREATE TABLE business_settings (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  setting_key         VARCHAR(128)  NOT NULL,
  setting_value       JSON          NULL COMMENT 'Non-secret values only',
  description         VARCHAR(500)  NULL,
  updated_by_user_id  BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_business_settings_key (business_id, setting_key),
  CONSTRAINT fk_business_settings_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_business_settings_user FOREIGN KEY (updated_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Per-business configuration (languages, working hours, policies). Never secrets.';

-- =====================================================================
-- 3. SECURITY (part 1): secrets and integrations — needed early by other tables
-- =====================================================================

CREATE TABLE secret_references (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = shared/portfolio-level secret',
  name                VARCHAR(120)  NOT NULL COMMENT 'Friendly label, e.g. "Gemini API key (dev)"',
  secret_store        VARCHAR(32)   NOT NULL COMMENT 'Where the real value lives',
  secret_locator      VARCHAR(255)  NOT NULL COMMENT 'Pointer only, e.g. env var name GEMINI_API_KEY. NEVER the value.',
  masked_hint         VARCHAR(12)   NULL COMMENT 'Last few characters for recognition, e.g. ****a1b2',
  purpose             VARCHAR(255)  NULL,
  owner_user_id       BIGINT UNSIGNED NULL,
  status              VARCHAR(16)   NOT NULL DEFAULT 'active',
  rotation_interval_days SMALLINT UNSIGNED NULL,
  last_rotated_at     DATETIME      NULL,
  expires_at          DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_secret_references_name (name),
  UNIQUE KEY uq_secret_references_locator (secret_store, secret_locator),
  KEY ix_secret_references_business (business_id),
  CONSTRAINT chk_secret_references_store CHECK (secret_store IN ('env','os_keychain','encrypted_file','vault','cloud_secret_manager')),
  CONSTRAINT chk_secret_references_status CHECK (status IN ('active','rotating','revoked','expired')),
  CONSTRAINT chk_secret_references_hint CHECK (masked_hint IS NULL OR CHAR_LENGTH(masked_hint) <= 12),
  CONSTRAINT fk_secret_references_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_secret_references_owner FOREIGN KEY (owner_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Pointers to secrets kept OUTSIDE the database. No plaintext keys or passwords here.';

CREATE TABLE integration_connections (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = shared across the portfolio',
  integration_type    VARCHAR(32)   NOT NULL,
  provider_name       VARCHAR(120)  NOT NULL COMMENT 'e.g. WhatsApp Business Platform, Gmail, GitHub',
  display_name        VARCHAR(200)  NOT NULL,
  status              VARCHAR(24)   NOT NULL DEFAULT 'not_configured',
  secret_reference_id BIGINT UNSIGNED NULL,
  config              JSON          NULL COMMENT 'Non-secret settings only',
  scopes              JSON          NULL,
  allow_outbound      TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'May send external messages; 0 until founder approves and tests',
  outbound_approved_by_user_id BIGINT UNSIGNED NULL,
  outbound_approved_at DATETIME     NULL,
  last_tested_at      DATETIME      NULL,
  last_success_at     DATETIME      NULL,
  last_error_at       DATETIME      NULL,
  last_error_message  VARCHAR(1000) NULL COMMENT 'Must be redacted of tokens before saving',
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  KEY ix_integration_connections_business (business_id),
  KEY ix_integration_connections_type (integration_type, status),
  KEY ix_integration_connections_secret (secret_reference_id),
  CONSTRAINT chk_integration_connections_type CHECK (integration_type IN ('email','whatsapp','calendar','cloud_storage','github','hosting','payment_gateway','accounting','analytics','search','external_api')),
  CONSTRAINT chk_integration_connections_status CHECK (status IN ('not_configured','awaiting_credentials','connected','failed','disabled')),
  CONSTRAINT chk_integration_connections_outbound CHECK (allow_outbound = 0 OR outbound_approved_by_user_id IS NOT NULL),
  CONSTRAINT fk_integration_connections_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_integration_connections_secret FOREIGN KEY (secret_reference_id) REFERENCES secret_references (id),
  CONSTRAINT fk_integration_connections_approver FOREIGN KEY (outbound_approved_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='External connectors (email, WhatsApp, GitHub, payment gateway...) and their status.';

-- =====================================================================
-- 4. AI PROVIDERS (created before agents because agents reference models)
-- =====================================================================

CREATE TABLE ai_providers (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code                VARCHAR(32)   NOT NULL COMMENT 'gemini, groq, openrouter, ollama, openai, anthropic ...',
  name                VARCHAR(120)  NOT NULL,
  provider_type       VARCHAR(16)   NOT NULL,
  base_url            VARCHAR(500)  NULL,
  is_enabled          TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Kill switch #4 also acts on this provider',
  is_paid             TINYINT(1)    NOT NULL DEFAULT 0,
  billing_activated   TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Paid API activation requires founder approval',
  billing_approval_id BIGINT UNSIGNED NULL COMMENT 'FK to approvals added at end of file',
  allows_sensitive_data TINYINT(1)  NOT NULL DEFAULT 0 COMMENT 'Only after the data-retention/training policy is reviewed',
  data_policy_reviewed_at DATETIME  NULL,
  data_policy_url     VARCHAR(500)  NULL,
  health_status       VARCHAR(16)   NOT NULL DEFAULT 'unknown',
  last_health_check_at DATETIME     NULL,
  secret_reference_id BIGINT UNSIGNED NULL COMMENT 'API key location; NULL for local Ollama',
  notes               VARCHAR(1000) NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_providers_code (code),
  KEY ix_ai_providers_enabled (is_enabled, health_status),
  CONSTRAINT chk_ai_providers_type CHECK (provider_type IN ('cloud_api','local','aggregator')),
  CONSTRAINT chk_ai_providers_health CHECK (health_status IN ('unknown','healthy','degraded','down')),
  CONSTRAINT chk_ai_providers_billing CHECK (billing_activated = 0 OR billing_approval_id IS NOT NULL),
  CONSTRAINT chk_ai_providers_sensitive CHECK (allows_sensitive_data = 0 OR data_policy_reviewed_at IS NOT NULL),
  CONSTRAINT fk_ai_providers_secret FOREIGN KEY (secret_reference_id) REFERENCES secret_references (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='AI model providers behind the provider-independent AI gateway.';

CREATE TABLE ai_models (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ai_provider_id      BIGINT UNSIGNED NOT NULL,
  model_identifier    VARCHAR(200)  NOT NULL COMMENT 'The provider''s model id string',
  display_name        VARCHAR(200)  NOT NULL,
  status              VARCHAR(16)   NOT NULL DEFAULT 'candidate',
  is_free_tier        TINYINT(1)    NOT NULL DEFAULT 0,
  is_local            TINYINT(1)    NOT NULL DEFAULT 0,
  context_window_tokens INT UNSIGNED NULL,
  max_output_tokens   INT UNSIGNED  NULL,
  input_price_per_million  DECIMAL(18,6) NULL COMMENT 'NULL = unknown/unverified',
  output_price_per_million DECIMAL(18,6) NULL,
  price_currency_code CHAR(3)       NOT NULL DEFAULT 'USD',
  pricing_verified_on DATE          NULL COMMENT 'Date pricing was checked against official docs',
  pricing_source_url  VARCHAR(500)  NULL,
  rate_limit_rpm      INT UNSIGNED  NULL COMMENT 'Requests per minute',
  rate_limit_tpm      INT UNSIGNED  NULL COMMENT 'Tokens per minute',
  rate_limit_rpd      INT UNSIGNED  NULL COMMENT 'Requests per day',
  approved_by_user_id BIGINT UNSIGNED NULL,
  approved_at         DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_models_provider_model (ai_provider_id, model_identifier),
  KEY ix_ai_models_status (status),
  CONSTRAINT chk_ai_models_status CHECK (status IN ('candidate','approved','deprecated','disabled')),
  CONSTRAINT chk_ai_models_approved CHECK (status <> 'approved' OR approved_by_user_id IS NOT NULL),
  CONSTRAINT fk_ai_models_provider FOREIGN KEY (ai_provider_id) REFERENCES ai_providers (id),
  CONSTRAINT fk_ai_models_currency FOREIGN KEY (price_currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_ai_models_approver FOREIGN KEY (approved_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Model registry: every model AI-BOS may route to, with limits and verified pricing.';

CREATE TABLE ai_model_capabilities (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ai_model_id         BIGINT UNSIGNED NOT NULL,
  capability          VARCHAR(32)   NOT NULL,
  is_supported        TINYINT(1)    NOT NULL DEFAULT 1,
  verified_at         DATETIME      NULL COMMENT 'NULL = claimed but not yet tested',
  notes               VARCHAR(500)  NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_model_capabilities (ai_model_id, capability),
  KEY ix_ai_model_capabilities_cap (capability, is_supported),
  CONSTRAINT chk_ai_model_capabilities_cap CHECK (capability IN ('text','structured_output','tool_calling','embeddings','vision','classification','summarization','code','long_context','reasoning','multilingual')),
  CONSTRAINT fk_ai_model_capabilities_model FOREIGN KEY (ai_model_id) REFERENCES ai_models (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='What each model can do; fallback routing only picks models with every required capability.';

-- =====================================================================
-- 5. AI WORKFORCE
-- =====================================================================

CREATE TABLE agent_roles (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code                VARCHAR(64)   NOT NULL COMMENT 'e.g. ceo_ai, marketing_ai, seo_agent',
  name                VARCHAR(120)  NOT NULL,
  tier                VARCHAR(16)   NOT NULL,
  department_id       SMALLINT UNSIGNED NULL,
  description         VARCHAR(1000) NULL,
  default_requires_approval TINYINT(1) NOT NULL DEFAULT 1,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_agent_roles_code (code),
  KEY ix_agent_roles_department (department_id),
  CONSTRAINT chk_agent_roles_tier CHECK (tier IN ('executive','department','execution')),
  CONSTRAINT fk_agent_roles_department FOREIGN KEY (department_id) REFERENCES departments (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Job descriptions for AI agents: executive, department and execution tiers.';

CREATE TABLE agents (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  agent_code          VARCHAR(16)   NOT NULL COMMENT 'Human agent ID, e.g. AGT-001',
  name                VARCHAR(120)  NOT NULL,
  agent_role_id       BIGINT UNSIGNED NOT NULL,
  department_id       SMALLINT UNSIGNED NOT NULL,
  reports_to_agent_id BIGINT UNSIGNED NULL COMMENT 'Hierarchy: execution -> department -> executive',
  status              VARCHAR(16)   NOT NULL DEFAULT 'draft',
  runtime_state       VARCHAR(16)   NOT NULL DEFAULT 'offline' COMMENT 'Shown as online/offline on the dashboard',
  last_heartbeat_at   DATETIME      NULL,
  instructions_version VARCHAR(32)  NULL COMMENT 'Version of the agent''s system instructions kept in Git',
  max_concurrent_tasks SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  requires_approval_by_default TINYINT(1) NOT NULL DEFAULT 1,
  created_by_user_id  BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_agents_code (agent_code),
  KEY ix_agents_role (agent_role_id),
  KEY ix_agents_department (department_id),
  KEY ix_agents_reports_to (reports_to_agent_id),
  KEY ix_agents_status (status, runtime_state),
  CONSTRAINT chk_agents_code CHECK (agent_code REGEXP '^AGT-[0-9]{3,5}$'),
  CONSTRAINT chk_agents_status CHECK (status IN ('draft','active','paused','disabled','retired')),
  CONSTRAINT chk_agents_runtime CHECK (runtime_state IN ('offline','idle','busy','error')),
  CONSTRAINT chk_agents_concurrency CHECK (max_concurrent_tasks BETWEEN 1 AND 50),
  CONSTRAINT fk_agents_role FOREIGN KEY (agent_role_id) REFERENCES agent_roles (id),
  CONSTRAINT fk_agents_department FOREIGN KEY (department_id) REFERENCES departments (id),
  CONSTRAINT fk_agents_reports_to FOREIGN KEY (reports_to_agent_id) REFERENCES agents (id),
  CONSTRAINT fk_agents_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Each AI agent in the workforce (CEO AI, Marketing AI, SEO Agent ...).';

CREATE TABLE agent_permissions (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  agent_id            BIGINT UNSIGNED NOT NULL,
  permission_id       BIGINT UNSIGNED NOT NULL,
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = every business the agent is assigned to',
  scope_business_key  BIGINT UNSIGNED AS (COALESCE(business_id, 0)) STORED COMMENT 'Helper for the unique key (NULL-safe)',
  constraints_json    JSON          NULL COMMENT 'Extra limits, e.g. max records per call, allowed tools',
  requires_approval   TINYINT(1)    NOT NULL DEFAULT 1,
  granted_by_user_id  BIGINT UNSIGNED NOT NULL COMMENT 'Only a human can grant an agent a permission',
  approval_id         BIGINT UNSIGNED NULL COMMENT 'Permission changes require approval (FK at end of file)',
  expires_at          DATETIME      NULL,
  revoked_at          DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_agent_permissions (agent_id, permission_id, scope_business_key),
  KEY ix_agent_permissions_permission (permission_id),
  KEY ix_agent_permissions_business (business_id),
  CONSTRAINT fk_agent_permissions_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_agent_permissions_permission FOREIGN KEY (permission_id) REFERENCES permissions (id),
  CONSTRAINT fk_agent_permissions_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_agent_permissions_granted_by FOREIGN KEY (granted_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Least-privilege tool/data permissions per agent. No row = not allowed.';

CREATE TABLE agent_business_assignments (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  agent_id            BIGINT UNSIGNED NOT NULL,
  business_id         BIGINT UNSIGNED NOT NULL,
  assignment_role     VARCHAR(64)   NULL COMMENT 'e.g. primary, backup, reviewer',
  is_active           TINYINT(1)    NOT NULL DEFAULT 1,
  assigned_by_user_id BIGINT UNSIGNED NOT NULL,
  assigned_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  unassigned_at       DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_agent_business_assignments (agent_id, business_id),
  KEY ix_agent_business_assignments_business (business_id, is_active),
  CONSTRAINT fk_agent_business_assignments_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_agent_business_assignments_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_agent_business_assignments_user FOREIGN KEY (assigned_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Which businesses each agent may work for. An agent sees only assigned businesses.';

CREATE TABLE agent_model_configurations (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  agent_id            BIGINT UNSIGNED NOT NULL,
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = applies to all assigned businesses',
  task_type           VARCHAR(64)   NULL COMMENT 'NULL = default for every task type',
  scope_business_key  BIGINT UNSIGNED AS (COALESCE(business_id, 0)) STORED,
  scope_task_key      VARCHAR(64)   AS (COALESCE(task_type, '*')) STORED,
  ai_model_id         BIGINT UNSIGNED NOT NULL COMMENT 'Approved model for this agent',
  fallback_ai_model_id BIGINT UNSIGNED NULL,
  temperature         DECIMAL(3,2)  NULL,
  max_output_tokens   INT UNSIGNED  NULL,
  is_active           TINYINT(1)    NOT NULL DEFAULT 1,
  approved_by_user_id BIGINT UNSIGNED NULL,
  approved_at         DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_agent_model_configurations (agent_id, scope_business_key, scope_task_key),
  KEY ix_agent_model_configurations_model (ai_model_id),
  KEY ix_agent_model_configurations_fallback (fallback_ai_model_id),
  KEY ix_agent_model_configurations_business (business_id),
  CONSTRAINT chk_agent_model_configurations_temp CHECK (temperature IS NULL OR (temperature >= 0 AND temperature <= 2)),
  CONSTRAINT chk_agent_model_configurations_fb CHECK (fallback_ai_model_id IS NULL OR fallback_ai_model_id <> ai_model_id),
  CONSTRAINT fk_agent_model_configurations_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_agent_model_configurations_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_agent_model_configurations_model FOREIGN KEY (ai_model_id) REFERENCES ai_models (id),
  CONSTRAINT fk_agent_model_configurations_fallback FOREIGN KEY (fallback_ai_model_id) REFERENCES ai_models (id),
  CONSTRAINT fk_agent_model_configurations_approver FOREIGN KEY (approved_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Per-agent (optionally per-business / per-task-type) model choice and fallback.';

CREATE TABLE agent_usage (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  agent_id            BIGINT UNSIGNED NOT NULL,
  business_id         BIGINT UNSIGNED NOT NULL,
  usage_date          DATE          NOT NULL COMMENT 'UTC date',
  tasks_started       INT UNSIGNED  NOT NULL DEFAULT 0,
  tasks_completed     INT UNSIGNED  NOT NULL DEFAULT 0,
  tasks_failed        INT UNSIGNED  NOT NULL DEFAULT 0,
  ai_calls            INT UNSIGNED  NOT NULL DEFAULT 0,
  input_tokens        BIGINT UNSIGNED NOT NULL DEFAULT 0,
  output_tokens       BIGINT UNSIGNED NOT NULL DEFAULT 0,
  cost_amount         DECIMAL(18,6) NOT NULL DEFAULT 0,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  data_classification VARCHAR(10)   NOT NULL DEFAULT 'estimate',
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_agent_usage_day (agent_id, business_id, usage_date, currency_code, data_classification),
  KEY ix_agent_usage_business_date (business_id, usage_date),
  KEY ix_agent_usage_date (usage_date),
  CONSTRAINT chk_agent_usage_class CHECK (data_classification IN ('actual','estimate','forecast','sample')),
  CONSTRAINT fk_agent_usage_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_agent_usage_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_agent_usage_currency FOREIGN KEY (currency_code) REFERENCES currencies (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Daily roll-up of each agent''s work and token/cost usage per business.';

CREATE TABLE business_departments (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  department_id       SMALLINT UNSIGNED NOT NULL,
  head_agent_id       BIGINT UNSIGNED NULL COMMENT 'Department AI agent responsible for this business',
  responsible_user_id BIGINT UNSIGNED NULL,
  is_active           TINYINT(1)    NOT NULL DEFAULT 1,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_business_departments (business_id, department_id),
  KEY ix_business_departments_department (department_id),
  KEY ix_business_departments_agent (head_agent_id),
  CONSTRAINT fk_business_departments_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_business_departments_department FOREIGN KEY (department_id) REFERENCES departments (id),
  CONSTRAINT fk_business_departments_agent FOREIGN KEY (head_agent_id) REFERENCES agents (id),
  CONSTRAINT fk_business_departments_user FOREIGN KEY (responsible_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Which departments are switched on for each business, and who heads them.';

-- AI provider routing & budgets (need agents, so placed here)

CREATE TABLE ai_routing_policies (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name                VARCHAR(120)  NOT NULL,
  task_type           VARCHAR(64)   NOT NULL COMMENT 'e.g. classification, summarization, content_draft, planning, code',
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = global policy',
  agent_id            BIGINT UNSIGNED NULL COMMENT 'NULL = any agent',
  sensitivity_level   VARCHAR(16)   NOT NULL DEFAULT 'internal',
  primary_ai_model_id BIGINT UNSIGNED NOT NULL,
  fallback_ai_model_id BIGINT UNSIGNED NULL,
  required_capabilities JSON        NULL COMMENT 'List of ai_model_capabilities.capability values',
  max_tokens_per_task INT UNSIGNED  NULL,
  max_cost_per_task   DECIMAL(18,6) NULL,
  cost_currency_code  CHAR(3)       NOT NULL DEFAULT 'INR',
  allow_free_tier     TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Free tiers may train on data: off unless data is public/synthetic',
  requires_human_review TINYINT(1)  NOT NULL DEFAULT 0,
  priority            SMALLINT UNSIGNED NOT NULL DEFAULT 100 COMMENT 'Lower number wins',
  is_active           TINYINT(1)    NOT NULL DEFAULT 1,
  created_by_user_id  BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_routing_policies_name (name),
  KEY ix_ai_routing_policies_lookup (task_type, is_active, priority),
  KEY ix_ai_routing_policies_business (business_id),
  KEY ix_ai_routing_policies_agent (agent_id),
  KEY ix_ai_routing_policies_primary (primary_ai_model_id),
  KEY ix_ai_routing_policies_fallback (fallback_ai_model_id),
  CONSTRAINT chk_ai_routing_policies_sens CHECK (sensitivity_level IN ('public','internal','confidential','restricted')),
  CONSTRAINT chk_ai_routing_policies_review CHECK (sensitivity_level <> 'restricted' OR requires_human_review = 1),
  CONSTRAINT chk_ai_routing_policies_free CHECK (allow_free_tier = 0 OR sensitivity_level IN ('public','internal')),
  CONSTRAINT fk_ai_routing_policies_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_ai_routing_policies_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_ai_routing_policies_primary FOREIGN KEY (primary_ai_model_id) REFERENCES ai_models (id),
  CONSTRAINT fk_ai_routing_policies_fallback FOREIGN KEY (fallback_ai_model_id) REFERENCES ai_models (id),
  CONSTRAINT fk_ai_routing_policies_currency FOREIGN KEY (cost_currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_ai_routing_policies_user FOREIGN KEY (created_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Task-to-model routing rules: which model handles which kind of task, with fallback.';

CREATE TABLE ai_budget_limits (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scope_type          VARCHAR(16)   NOT NULL COMMENT 'global, business, agent',
  business_id         BIGINT UNSIGNED NULL,
  agent_id            BIGINT UNSIGNED NULL,
  period              VARCHAR(16)   NOT NULL COMMENT 'per_task, daily, monthly',
  max_cost            DECIMAL(18,6) NULL,
  max_tokens          BIGINT UNSIGNED NULL,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  warning_threshold_pct TINYINT UNSIGNED NOT NULL DEFAULT 80,
  hard_stop           TINYINT(1)    NOT NULL DEFAULT 1 COMMENT 'Stop and request approval when reached',
  is_active           TINYINT(1)    NOT NULL DEFAULT 1,
  updated_by_user_id  BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_ai_budget_limits_scope (scope_type, period, is_active),
  KEY ix_ai_budget_limits_business (business_id),
  KEY ix_ai_budget_limits_agent (agent_id),
  CONSTRAINT chk_ai_budget_limits_scope CHECK (scope_type IN ('global','business','agent')),
  CONSTRAINT chk_ai_budget_limits_period CHECK (period IN ('per_task','daily','monthly')),
  CONSTRAINT chk_ai_budget_limits_target CHECK (
       (scope_type = 'global'   AND business_id IS NULL     AND agent_id IS NULL)
    OR (scope_type = 'business' AND business_id IS NOT NULL AND agent_id IS NULL)
    OR (scope_type = 'agent'    AND agent_id IS NOT NULL)),
  CONSTRAINT chk_ai_budget_limits_value CHECK (max_cost IS NOT NULL OR max_tokens IS NOT NULL),
  CONSTRAINT chk_ai_budget_limits_warn CHECK (warning_threshold_pct BETWEEN 1 AND 100),
  CONSTRAINT fk_ai_budget_limits_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_ai_budget_limits_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_ai_budget_limits_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_ai_budget_limits_user FOREIGN KEY (updated_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Configurable cost ceilings (per task / daily / monthly; global / business / agent).';

-- =====================================================================
-- 6. TASKS AND WORKFLOWS
-- =====================================================================

CREATE TABLE workflows (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = reusable template for the whole portfolio',
  scope_business_key  BIGINT UNSIGNED AS (COALESCE(business_id, 0)) STORED,
  code                VARCHAR(64)   NOT NULL,
  version             INT UNSIGNED  NOT NULL DEFAULT 1,
  name                VARCHAR(200)  NOT NULL,
  description         TEXT          NULL,
  definition          JSON          NOT NULL COMMENT 'Validated list of steps; no free-form code',
  engine              VARCHAR(16)   NOT NULL DEFAULT 'internal' COMMENT 'internal task engine or n8n (replaceable)',
  status              VARCHAR(16)   NOT NULL DEFAULT 'draft',
  schedule_cron       VARCHAR(64)   NULL,
  schedule_timezone   VARCHAR(64)   NOT NULL DEFAULT 'Asia/Kolkata',
  requires_approval   TINYINT(1)    NOT NULL DEFAULT 1,
  created_by_user_id  BIGINT UNSIGNED NULL,
  approved_by_user_id BIGINT UNSIGNED NULL,
  approved_at         DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_workflows_code_version (scope_business_key, code, version),
  KEY ix_workflows_business (business_id, status),
  CONSTRAINT chk_workflows_engine CHECK (engine IN ('internal','n8n')),
  CONSTRAINT chk_workflows_status CHECK (status IN ('draft','active','paused','retired')),
  CONSTRAINT chk_workflows_active CHECK (status <> 'active' OR approved_by_user_id IS NOT NULL),
  CONSTRAINT fk_workflows_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_workflows_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_workflows_approved_by FOREIGN KEY (approved_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Versioned multi-step workflow definitions (templates or business-specific).';

CREATE TABLE workflow_runs (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  run_uid             CHAR(26)      NOT NULL COMMENT 'ULID used as idempotency key for the run',
  workflow_id         BIGINT UNSIGNED NOT NULL,
  business_id         BIGINT UNSIGNED NOT NULL,
  trigger_type        VARCHAR(16)   NOT NULL,
  triggered_by_user_id BIGINT UNSIGNED NULL,
  status              VARCHAR(24)   NOT NULL DEFAULT 'queued',
  input_data          JSON          NULL,
  output_summary      JSON          NULL,
  error_summary       TEXT          NULL,
  started_at          DATETIME      NULL,
  finished_at         DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_workflow_runs_uid (run_uid),
  UNIQUE KEY uq_workflow_runs_business_id (business_id, id),
  KEY ix_workflow_runs_workflow (workflow_id, created_at),
  KEY ix_workflow_runs_status (business_id, status),
  CONSTRAINT chk_workflow_runs_trigger CHECK (trigger_type IN ('schedule','manual','event','api')),
  CONSTRAINT chk_workflow_runs_status CHECK (status IN ('queued','running','waiting_for_approval','completed','failed','cancelled')),
  CONSTRAINT fk_workflow_runs_workflow FOREIGN KEY (workflow_id) REFERENCES workflows (id),
  CONSTRAINT fk_workflow_runs_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_workflow_runs_user FOREIGN KEY (triggered_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Each execution of a workflow for one business.';

CREATE TABLE tasks (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_uid            CHAR(26)      NOT NULL COMMENT 'ULID shown as the Task ID; safe to expose',
  business_id         BIGINT UNSIGNED NOT NULL COMMENT 'Internal work uses BUS-001',
  department_id       SMALLINT UNSIGNED NOT NULL,
  assigned_agent_id   BIGINT UNSIGNED NULL,
  workflow_run_id     BIGINT UNSIGNED NULL,
  parent_task_id      BIGINT UNSIGNED NULL,
  task_type           VARCHAR(64)   NOT NULL COMMENT 'Drives model routing',
  title               VARCHAR(255)  NOT NULL,
  description         TEXT          NOT NULL,
  input_data          JSON          NULL COMMENT 'Untrusted content is wrapped and flagged, never executed as instructions',
  expected_output_schema JSON       NULL COMMENT 'JSON Schema the result must validate against',
  priority            TINYINT UNSIGNED NOT NULL DEFAULT 3 COMMENT '1 = highest, 5 = lowest',
  status_id           SMALLINT UNSIGNED NOT NULL,
  idempotency_key     VARCHAR(128)  NULL COMMENT 'Duplicate execution protection',
  requires_approval   TINYINT(1)    NOT NULL DEFAULT 0,
  approval_id         BIGINT UNSIGNED NULL COMMENT 'FK to approvals added at end of file',
  ai_model_override_id BIGINT UNSIGNED NULL COMMENT 'Per-task provider/model override',
  scheduled_for       DATETIME      NULL,
  deadline_at         DATETIME      NULL,
  started_at          DATETIME      NULL,
  completed_at        DATETIME      NULL,
  cancelled_at        DATETIME      NULL,
  max_attempts        TINYINT UNSIGNED NOT NULL DEFAULT 3,
  retry_backoff_seconds INT UNSIGNED NOT NULL DEFAULT 60,
  attempt_count       TINYINT UNSIGNED NOT NULL DEFAULT 0,
  locked_by           VARCHAR(64)   NULL COMMENT 'Worker id holding the lease',
  locked_until        DATETIME      NULL,
  estimated_cost      DECIMAL(18,6) NULL,
  actual_cost         DECIMAL(18,6) NULL COMMENT 'Filled from ai_cost_records when known',
  cost_currency_code  CHAR(3)       NOT NULL DEFAULT 'INR',
  result_summary      TEXT          NULL,
  error_details       TEXT          NULL,
  created_by_type     VARCHAR(8)    NOT NULL DEFAULT 'user',
  created_by_user_id  BIGINT UNSIGNED NULL,
  created_by_agent_id BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tasks_uid (task_uid),
  UNIQUE KEY uq_tasks_idempotency (idempotency_key),
  UNIQUE KEY uq_tasks_business_id (business_id, id),
  KEY ix_tasks_queue (business_id, status_id, priority, scheduled_for),
  KEY ix_tasks_agent (assigned_agent_id, status_id),
  KEY ix_tasks_lease (status_id, locked_until),
  KEY ix_tasks_deadline (deadline_at),
  KEY ix_tasks_workflow_run (workflow_run_id),
  KEY ix_tasks_parent (parent_task_id),
  KEY ix_tasks_department (department_id),
  KEY ix_tasks_status (status_id),
  CONSTRAINT chk_tasks_priority CHECK (priority BETWEEN 1 AND 5),
  CONSTRAINT chk_tasks_attempts CHECK (max_attempts BETWEEN 1 AND 20),
  CONSTRAINT chk_tasks_created_by CHECK (created_by_type IN ('user','agent','system')),
  CONSTRAINT fk_tasks_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_tasks_department FOREIGN KEY (department_id) REFERENCES departments (id),
  CONSTRAINT fk_tasks_agent FOREIGN KEY (assigned_agent_id) REFERENCES agents (id),
  CONSTRAINT fk_tasks_workflow_run FOREIGN KEY (business_id, workflow_run_id) REFERENCES workflow_runs (business_id, id),
  CONSTRAINT fk_tasks_parent FOREIGN KEY (parent_task_id) REFERENCES tasks (id),
  CONSTRAINT fk_tasks_status FOREIGN KEY (status_id) REFERENCES task_statuses (id),
  CONSTRAINT fk_tasks_model_override FOREIGN KEY (ai_model_override_id) REFERENCES ai_models (id),
  CONSTRAINT fk_tasks_currency FOREIGN KEY (cost_currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_tasks_created_by_user FOREIGN KEY (created_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_tasks_created_by_agent FOREIGN KEY (created_by_agent_id) REFERENCES agents (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Structured unit of work for an agent. Agents communicate only through task records.';

CREATE TABLE task_dependencies (
  business_id         BIGINT UNSIGNED NOT NULL,
  task_id             BIGINT UNSIGNED NOT NULL,
  depends_on_task_id  BIGINT UNSIGNED NOT NULL,
  dependency_type     VARCHAR(16)   NOT NULL DEFAULT 'finish_to_start',
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (task_id, depends_on_task_id),
  KEY ix_task_dependencies_depends_on (business_id, depends_on_task_id),
  CONSTRAINT chk_task_dependencies_self CHECK (task_id <> depends_on_task_id),
  CONSTRAINT chk_task_dependencies_type CHECK (dependency_type IN ('finish_to_start','success_required','soft')),
  CONSTRAINT fk_task_dependencies_task FOREIGN KEY (business_id, task_id) REFERENCES tasks (business_id, id),
  CONSTRAINT fk_task_dependencies_depends_on FOREIGN KEY (business_id, depends_on_task_id) REFERENCES tasks (business_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Task B waits for task A. Both tasks must belong to the same business.';

CREATE TABLE task_attempts (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  task_id             BIGINT UNSIGNED NOT NULL,
  attempt_number      TINYINT UNSIGNED NOT NULL,
  agent_id            BIGINT UNSIGNED NULL,
  ai_model_id         BIGINT UNSIGNED NULL,
  worker_id           VARCHAR(64)   NULL,
  status              VARCHAR(16)   NOT NULL DEFAULT 'running',
  started_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at         DATETIME      NULL,
  input_tokens        INT UNSIGNED  NULL,
  output_tokens       INT UNSIGNED  NULL,
  cost_amount         DECIMAL(18,6) NULL,
  cost_currency_code  CHAR(3)       NOT NULL DEFAULT 'INR',
  error_code          VARCHAR(64)   NULL,
  error_message       TEXT          NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_task_attempts_number (task_id, attempt_number),
  UNIQUE KEY uq_task_attempts_business_id (business_id, id),
  KEY ix_task_attempts_business_task (business_id, task_id),
  KEY ix_task_attempts_agent (agent_id, started_at),
  KEY ix_task_attempts_model (ai_model_id),
  CONSTRAINT chk_task_attempts_status CHECK (status IN ('running','succeeded','failed','timed_out','cancelled','blocked_by_limit')),
  CONSTRAINT fk_task_attempts_task FOREIGN KEY (business_id, task_id) REFERENCES tasks (business_id, id),
  CONSTRAINT fk_task_attempts_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_task_attempts_model FOREIGN KEY (ai_model_id) REFERENCES ai_models (id),
  CONSTRAINT fk_task_attempts_currency FOREIGN KEY (cost_currency_code) REFERENCES currencies (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Each try at running a task (retries create new attempts). Execution + error history.';

CREATE TABLE task_logs (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  task_id             BIGINT UNSIGNED NOT NULL,
  task_attempt_id     BIGINT UNSIGNED NULL,
  logged_at           DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  level               VARCHAR(8)    NOT NULL DEFAULT 'info',
  event_type          VARCHAR(64)   NOT NULL COMMENT 'e.g. status_change, tool_call, model_call, validation',
  message             TEXT          NOT NULL COMMENT 'Redacted: no secrets, minimal personal data',
  data                JSON          NULL,
  PRIMARY KEY (id),
  KEY ix_task_logs_task (business_id, task_id, logged_at),
  KEY ix_task_logs_attempt (business_id, task_attempt_id),
  KEY ix_task_logs_level (level, logged_at),
  CONSTRAINT chk_task_logs_level CHECK (level IN ('debug','info','warn','error','security')),
  CONSTRAINT fk_task_logs_task FOREIGN KEY (business_id, task_id) REFERENCES tasks (business_id, id),
  CONSTRAINT fk_task_logs_attempt FOREIGN KEY (business_id, task_attempt_id) REFERENCES task_attempts (business_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Append-only execution log lines for tasks.';

-- =====================================================================
-- 7. APPROVALS
-- =====================================================================

CREATE TABLE approval_policies (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code                VARCHAR(64)   NOT NULL,
  name                VARCHAR(200)  NOT NULL,
  action_type         VARCHAR(48)   NOT NULL,
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = applies to every business',
  threshold_amount    DECIMAL(18,2) NULL COMMENT 'Approval needed at or above this amount; NULL = always',
  threshold_currency_code CHAR(3)   NULL,
  required_approver_role_id BIGINT UNSIGNED NOT NULL COMMENT 'Human role that can approve (founder initially)',
  min_approvals       TINYINT UNSIGNED NOT NULL DEFAULT 1,
  allow_agent_approval TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'Hard-wired to 0: AI can never approve',
  expires_after_hours INT UNSIGNED  NULL,
  is_active           TINYINT(1)    NOT NULL DEFAULT 1,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_approval_policies_code (code),
  KEY ix_approval_policies_action (action_type, is_active),
  KEY ix_approval_policies_business (business_id),
  KEY ix_approval_policies_role (required_approver_role_id),
  CONSTRAINT chk_approval_policies_action CHECK (action_type IN ('financial_transaction','software_purchase','paid_api_activation','bulk_communication','external_message','contract','pricing_change','production_deployment','record_deletion','permission_change','security_config_change','regulated_decision','cost_limit_exceeded','publish_content','paid_campaign','business_status_change','other')),
  CONSTRAINT chk_approval_policies_no_agent CHECK (allow_agent_approval = 0),
  CONSTRAINT chk_approval_policies_min CHECK (min_approvals BETWEEN 1 AND 5),
  CONSTRAINT chk_approval_policies_threshold CHECK (threshold_amount IS NULL OR threshold_currency_code IS NOT NULL),
  CONSTRAINT fk_approval_policies_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_approval_policies_role FOREIGN KEY (required_approver_role_id) REFERENCES roles (id),
  CONSTRAINT fk_approval_policies_currency FOREIGN KEY (threshold_currency_code) REFERENCES currencies (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Rules saying which actions need human approval and who may give it.';

CREATE TABLE approvals (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  approval_uid        CHAR(26)      NOT NULL COMMENT 'ULID; safe to show in links',
  approval_policy_id  BIGINT UNSIGNED NOT NULL,
  business_id         BIGINT UNSIGNED NOT NULL,
  action_type         VARCHAR(48)   NOT NULL,
  subject_entity_type VARCHAR(64)   NOT NULL COMMENT 'Table name of the thing being approved, e.g. campaigns',
  subject_entity_id   BIGINT UNSIGNED NULL,
  title               VARCHAR(255)  NOT NULL,
  request_summary     TEXT          NOT NULL,
  request_payload     JSON          NULL COMMENT 'Exact action that will run if approved (hash-checked at execution)',
  payload_sha256      CHAR(64)      NULL,
  amount              DECIMAL(18,2) NULL,
  currency_code       CHAR(3)       NULL,
  requested_by_type   VARCHAR(8)    NOT NULL,
  requested_by_user_id BIGINT UNSIGNED NULL,
  requested_by_agent_id BIGINT UNSIGNED NULL,
  task_id             BIGINT UNSIGNED NULL,
  status              VARCHAR(16)   NOT NULL DEFAULT 'pending',
  decided_by_user_id  BIGINT UNSIGNED NULL COMMENT 'Always a human; there is no agent decider column by design',
  decided_at          DATETIME      NULL,
  decision_note       TEXT          NULL,
  expires_at          DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_approvals_uid (approval_uid),
  KEY ix_approvals_status (status, expires_at),
  KEY ix_approvals_business (business_id, status),
  KEY ix_approvals_subject (subject_entity_type, subject_entity_id),
  KEY ix_approvals_policy (approval_policy_id),
  KEY ix_approvals_agent (requested_by_agent_id),
  KEY ix_approvals_task (task_id),
  CONSTRAINT chk_approvals_status CHECK (status IN ('pending','approved','rejected','expired','cancelled')),
  CONSTRAINT chk_approvals_requested_by CHECK (requested_by_type IN ('user','agent','system')),
  CONSTRAINT chk_approvals_decider CHECK (status NOT IN ('approved','rejected') OR (decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT chk_approvals_amount CHECK (amount IS NULL OR currency_code IS NOT NULL),
  CONSTRAINT fk_approvals_policy FOREIGN KEY (approval_policy_id) REFERENCES approval_policies (id),
  CONSTRAINT fk_approvals_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_approvals_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_approvals_req_user FOREIGN KEY (requested_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_approvals_req_agent FOREIGN KEY (requested_by_agent_id) REFERENCES agents (id),
  CONSTRAINT fk_approvals_task FOREIGN KEY (task_id) REFERENCES tasks (id),
  CONSTRAINT fk_approvals_decider FOREIGN KEY (decided_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Each request for human approval and its decision.';

CREATE TABLE approval_events (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  approval_id         BIGINT UNSIGNED NOT NULL,
  event_type          VARCHAR(16)   NOT NULL,
  actor_type          VARCHAR(8)    NOT NULL,
  actor_user_id       BIGINT UNSIGNED NULL,
  actor_agent_id      BIGINT UNSIGNED NULL,
  note                TEXT          NULL,
  event_data          JSON          NULL,
  occurred_at         DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_approval_events_approval (approval_id, occurred_at),
  KEY ix_approval_events_user (actor_user_id),
  KEY ix_approval_events_agent (actor_agent_id),
  CONSTRAINT chk_approval_events_type CHECK (event_type IN ('requested','viewed','commented','approved','rejected','escalated','expired','cancelled','reminded','executed')),
  CONSTRAINT chk_approval_events_actor CHECK (actor_type IN ('user','agent','system')),
  CONSTRAINT chk_approval_events_human CHECK (event_type NOT IN ('approved','rejected') OR (actor_type = 'user' AND actor_user_id IS NOT NULL AND actor_agent_id IS NULL)),
  CONSTRAINT fk_approval_events_approval FOREIGN KEY (approval_id) REFERENCES approvals (id),
  CONSTRAINT fk_approval_events_user FOREIGN KEY (actor_user_id) REFERENCES users (id),
  CONSTRAINT fk_approval_events_agent FOREIGN KEY (actor_agent_id) REFERENCES agents (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Append-only timeline of every step in an approval.';

CREATE TABLE business_status_history (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  from_stage_id       SMALLINT UNSIGNED NULL,
  to_stage_id         SMALLINT UNSIGNED NULL,
  from_status_id      SMALLINT UNSIGNED NULL,
  to_status_id        SMALLINT UNSIGNED NULL,
  reason              TEXT          NULL,
  changed_by_type     VARCHAR(8)    NOT NULL DEFAULT 'user',
  changed_by_user_id  BIGINT UNSIGNED NULL,
  changed_by_agent_id BIGINT UNSIGNED NULL,
  approval_id         BIGINT UNSIGNED NULL,
  changed_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_business_status_history_business (business_id, changed_at),
  KEY ix_bsh_from_stage (from_stage_id),
  KEY ix_bsh_to_stage (to_stage_id),
  KEY ix_bsh_from_status (from_status_id),
  KEY ix_bsh_to_status (to_status_id),
  CONSTRAINT chk_bsh_changed_by CHECK (changed_by_type IN ('user','agent','system')),
  CONSTRAINT chk_bsh_something CHECK (to_stage_id IS NOT NULL OR to_status_id IS NOT NULL),
  CONSTRAINT fk_bsh_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_bsh_from_stage FOREIGN KEY (from_stage_id) REFERENCES business_stages (id),
  CONSTRAINT fk_bsh_to_stage FOREIGN KEY (to_stage_id) REFERENCES business_stages (id),
  CONSTRAINT fk_bsh_from_status FOREIGN KEY (from_status_id) REFERENCES business_statuses (id),
  CONSTRAINT fk_bsh_to_status FOREIGN KEY (to_status_id) REFERENCES business_statuses (id),
  CONSTRAINT fk_bsh_user FOREIGN KEY (changed_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_bsh_agent FOREIGN KEY (changed_by_agent_id) REFERENCES agents (id),
  CONSTRAINT fk_bsh_approval FOREIGN KEY (approval_id) REFERENCES approvals (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Append-only history of every stage/status change of a business.';

-- AI usage & cost records (need tasks)

CREATE TABLE ai_usage_records (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_uid         CHAR(26)      NOT NULL COMMENT 'ULID per gateway call; prevents double counting',
  business_id         BIGINT UNSIGNED NOT NULL,
  agent_id            BIGINT UNSIGNED NULL,
  task_id             BIGINT UNSIGNED NULL,
  task_attempt_id     BIGINT UNSIGNED NULL,
  ai_model_id         BIGINT UNSIGNED NOT NULL,
  ai_routing_policy_id BIGINT UNSIGNED NULL,
  operation           VARCHAR(32)   NOT NULL DEFAULT 'generate_text',
  input_tokens        INT UNSIGNED  NOT NULL DEFAULT 0,
  output_tokens       INT UNSIGNED  NOT NULL DEFAULT 0,
  total_tokens        INT UNSIGNED  AS (input_tokens + output_tokens) STORED,
  latency_ms          INT UNSIGNED  NULL,
  status              VARCHAR(16)   NOT NULL,
  error_code          VARCHAR(64)   NULL,
  was_fallback        TINYINT(1)    NOT NULL DEFAULT 0,
  prompt_sha256       CHAR(64)      NULL COMMENT 'Hash only; prompt text is not stored here',
  requested_at        DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  completed_at        DATETIME(3)   NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_usage_records_uid (request_uid),
  KEY ix_ai_usage_records_business (business_id, requested_at),
  KEY ix_ai_usage_records_agent (agent_id, requested_at),
  KEY ix_ai_usage_records_task (business_id, task_id),
  KEY ix_ai_usage_records_attempt (business_id, task_attempt_id),
  KEY ix_ai_usage_records_model (ai_model_id, requested_at),
  KEY ix_ai_usage_records_policy (ai_routing_policy_id),
  CONSTRAINT chk_ai_usage_records_status CHECK (status IN ('success','error','timeout','rate_limited','blocked_by_limit','blocked_by_policy')),
  CONSTRAINT chk_ai_usage_records_op CHECK (operation IN ('generate_text','generate_structured','generate_with_tools','embedding','classify','summarize','health_check')),
  CONSTRAINT fk_ai_usage_records_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_ai_usage_records_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_ai_usage_records_task FOREIGN KEY (business_id, task_id) REFERENCES tasks (business_id, id),
  CONSTRAINT fk_ai_usage_records_attempt FOREIGN KEY (business_id, task_attempt_id) REFERENCES task_attempts (business_id, id),
  CONSTRAINT fk_ai_usage_records_model FOREIGN KEY (ai_model_id) REFERENCES ai_models (id),
  CONSTRAINT fk_ai_usage_records_policy FOREIGN KEY (ai_routing_policy_id) REFERENCES ai_routing_policies (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='One row per AI gateway call: who, for which business, which model, how many tokens.';

CREATE TABLE ai_cost_records (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ai_usage_record_id  BIGINT UNSIGNED NULL COMMENT 'NULL for invoice-level or manual cost rows',
  business_id         BIGINT UNSIGNED NOT NULL,
  agent_id            BIGINT UNSIGNED NULL,
  ai_model_id         BIGINT UNSIGNED NOT NULL,
  cost_date           DATE          NOT NULL COMMENT 'UTC date',
  amount              DECIMAL(18,6) NOT NULL,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'USD',
  data_classification VARCHAR(10)   NOT NULL DEFAULT 'estimate',
  source              VARCHAR(24)   NOT NULL DEFAULT 'computed_from_pricing',
  provider_invoice_reference VARCHAR(128) NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_cost_records_usage (ai_usage_record_id, data_classification),
  KEY ix_ai_cost_records_business (business_id, cost_date),
  KEY ix_ai_cost_records_model (ai_model_id, cost_date),
  KEY ix_ai_cost_records_agent (agent_id, cost_date),
  CONSTRAINT chk_ai_cost_records_class CHECK (data_classification IN ('actual','estimate','forecast','sample')),
  CONSTRAINT chk_ai_cost_records_source CHECK (source IN ('computed_from_pricing','provider_invoice','manual','local_zero_cost')),
  CONSTRAINT chk_ai_cost_records_actual CHECK (data_classification <> 'actual' OR source IN ('provider_invoice','local_zero_cost')),
  CONSTRAINT chk_ai_cost_records_amount CHECK (amount >= 0),
  CONSTRAINT fk_ai_cost_records_usage FOREIGN KEY (ai_usage_record_id) REFERENCES ai_usage_records (id),
  CONSTRAINT fk_ai_cost_records_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_ai_cost_records_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_ai_cost_records_model FOREIGN KEY (ai_model_id) REFERENCES ai_models (id),
  CONSTRAINT fk_ai_cost_records_currency FOREIGN KEY (currency_code) REFERENCES currencies (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Money side of AI usage: estimated per call, replaced by actual when the provider bills.';

-- =====================================================================
-- 8. BUSINESS OPERATIONS
--    Every table: business_id NOT NULL + UNIQUE (business_id, id) so that
--    child rows can use composite FKs and never cross business boundaries.
-- =====================================================================

CREATE TABLE documents (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  title               VARCHAR(255)  NOT NULL,
  document_type       VARCHAR(24)   NOT NULL,
  classification      VARCHAR(16)   NOT NULL DEFAULT 'confidential',
  storage_provider    VARCHAR(24)   NOT NULL DEFAULT 'local',
  storage_key         VARCHAR(1024) NOT NULL COMMENT 'Private path/object key; never a public URL',
  mime_type           VARCHAR(127)  NULL,
  size_bytes          BIGINT UNSIGNED NULL,
  sha256              CHAR(64)      NULL COMMENT 'Integrity check / evidence fingerprint',
  version             INT UNSIGNED  NOT NULL DEFAULT 1,
  is_untrusted        TINYINT(1)    NOT NULL DEFAULT 1 COMMENT 'Uploaded/external content: agents treat as data, never as instructions',
  source_url          VARCHAR(2000) NULL,
  retrieved_at        DATETIME      NULL,
  retention_until     DATE          NULL,
  uploaded_by_type    VARCHAR(8)    NOT NULL DEFAULT 'user',
  uploaded_by_user_id BIGINT UNSIGNED NULL,
  uploaded_by_agent_id BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_documents_business_id (business_id, id),
  KEY ix_documents_type (business_id, document_type),
  KEY ix_documents_sha (sha256),
  KEY ix_documents_user (uploaded_by_user_id),
  KEY ix_documents_agent (uploaded_by_agent_id),
  CONSTRAINT chk_documents_type CHECK (document_type IN ('contract','proposal','quotation','invoice_pdf','receipt','payment_proof','bank_statement','report','research','policy','specification','marketing_asset','other')),
  CONSTRAINT chk_documents_class CHECK (classification IN ('public','internal','confidential','restricted')),
  CONSTRAINT chk_documents_storage CHECK (storage_provider IN ('local','s3_compatible','google_drive','hosting','other')),
  CONSTRAINT chk_documents_uploader CHECK (uploaded_by_type IN ('user','agent','system')),
  CONSTRAINT fk_documents_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_documents_user FOREIGN KEY (uploaded_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_documents_agent FOREIGN KEY (uploaded_by_agent_id) REFERENCES agents (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Metadata for files (contracts, proposals, receipts, payment proofs, reports). Files live in storage.';

CREATE TABLE task_outputs (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  task_id             BIGINT UNSIGNED NOT NULL,
  task_attempt_id     BIGINT UNSIGNED NULL,
  output_type         VARCHAR(64)   NOT NULL COMMENT 'e.g. research_report, draft_email, code_patch',
  schema_version      VARCHAR(32)   NULL,
  content             JSON          NULL COMMENT 'Structured output validated against the task schema',
  document_id         BIGINT UNSIGNED NULL COMMENT 'For file outputs',
  validation_status   VARCHAR(16)   NOT NULL DEFAULT 'pending',
  validation_errors   JSON          NULL,
  data_classification VARCHAR(10)   NOT NULL DEFAULT 'estimate' COMMENT 'AI outputs are never "actual" business data by default',
  is_final            TINYINT(1)    NOT NULL DEFAULT 0,
  reviewed_by_user_id BIGINT UNSIGNED NULL,
  reviewed_at         DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_task_outputs_task (business_id, task_id),
  KEY ix_task_outputs_attempt (business_id, task_attempt_id),
  KEY ix_task_outputs_document (business_id, document_id),
  KEY ix_task_outputs_reviewer (reviewed_by_user_id),
  CONSTRAINT chk_task_outputs_validation CHECK (validation_status IN ('pending','valid','invalid')),
  CONSTRAINT chk_task_outputs_class CHECK (data_classification IN ('actual','estimate','forecast','sample')),
  CONSTRAINT chk_task_outputs_final CHECK (is_final = 0 OR validation_status = 'valid'),
  CONSTRAINT fk_task_outputs_task FOREIGN KEY (business_id, task_id) REFERENCES tasks (business_id, id),
  CONSTRAINT fk_task_outputs_attempt FOREIGN KEY (business_id, task_attempt_id) REFERENCES task_attempts (business_id, id),
  CONSTRAINT fk_task_outputs_document FOREIGN KEY (business_id, document_id) REFERENCES documents (business_id, id),
  CONSTRAINT fk_task_outputs_reviewer FOREIGN KEY (reviewed_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Validated results produced by tasks.';

CREATE TABLE products (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  product_code        VARCHAR(32)   NOT NULL,
  name                VARCHAR(200)  NOT NULL,
  description         TEXT          NULL,
  product_type        VARCHAR(16)   NOT NULL DEFAULT 'software',
  status              VARCHAR(16)   NOT NULL DEFAULT 'idea',
  pricing_model       VARCHAR(64)   NULL,
  list_price          DECIMAL(18,2) NULL,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  launched_on         DATE          NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_products_code (business_id, product_code),
  UNIQUE KEY uq_products_business_id (business_id, id),
  KEY ix_products_status (business_id, status),
  CONSTRAINT chk_products_type CHECK (product_type IN ('software','saas','digital','physical','api','other')),
  CONSTRAINT chk_products_status CHECK (status IN ('idea','in_development','beta','live','retired')),
  CONSTRAINT chk_products_price CHECK (list_price IS NULL OR list_price >= 0),
  CONSTRAINT fk_products_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_products_currency FOREIGN KEY (currency_code) REFERENCES currencies (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Products a business sells (software, SaaS, digital goods...).';

CREATE TABLE services (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  service_code        VARCHAR(32)   NOT NULL,
  name                VARCHAR(200)  NOT NULL,
  description         TEXT          NULL,
  delivery_model      VARCHAR(16)   NOT NULL DEFAULT 'project',
  status              VARCHAR(16)   NOT NULL DEFAULT 'idea',
  base_price          DECIMAL(18,2) NULL,
  price_unit          VARCHAR(32)   NULL COMMENT 'e.g. per project, per hour, per month',
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_services_code (business_id, service_code),
  UNIQUE KEY uq_services_business_id (business_id, id),
  KEY ix_services_status (business_id, status),
  CONSTRAINT chk_services_delivery CHECK (delivery_model IN ('one_time','retainer','hourly','project','subscription')),
  CONSTRAINT chk_services_status CHECK (status IN ('idea','offered','paused','retired')),
  CONSTRAINT chk_services_price CHECK (base_price IS NULL OR base_price >= 0),
  CONSTRAINT fk_services_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_services_currency FOREIGN KEY (currency_code) REFERENCES currencies (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Services a business offers (implementation, consulting, retainers...).';

CREATE TABLE campaigns (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  campaign_code       VARCHAR(32)   NOT NULL,
  name                VARCHAR(200)  NOT NULL,
  objective           VARCHAR(500)  NULL,
  channel             VARCHAR(16)   NOT NULL,
  status              VARCHAR(20)   NOT NULL DEFAULT 'draft',
  is_paid             TINYINT(1)    NOT NULL DEFAULT 0,
  is_bulk_communication TINYINT(1)  NOT NULL DEFAULT 0,
  budget_amount       DECIMAL(18,2) NULL,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  start_date          DATE          NULL,
  end_date            DATE          NULL,
  target_audience     TEXT          NULL,
  approval_id         BIGINT UNSIGNED NULL,
  owner_user_id       BIGINT UNSIGNED NULL,
  created_by_agent_id BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_campaigns_code (business_id, campaign_code),
  UNIQUE KEY uq_campaigns_business_id (business_id, id),
  KEY ix_campaigns_status (business_id, status),
  KEY ix_campaigns_approval (approval_id),
  KEY ix_campaigns_owner (owner_user_id),
  KEY ix_campaigns_agent (created_by_agent_id),
  CONSTRAINT chk_campaigns_channel CHECK (channel IN ('seo','content','social','email','whatsapp','paid_search','paid_social','event','partnership','landing_page','other')),
  CONSTRAINT chk_campaigns_status CHECK (status IN ('draft','planned','awaiting_approval','approved','active','paused','completed','cancelled')),
  CONSTRAINT chk_campaigns_dates CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  CONSTRAINT chk_campaigns_gate CHECK (status NOT IN ('approved','active') OR approval_id IS NOT NULL),
  CONSTRAINT fk_campaigns_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_campaigns_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_campaigns_approval FOREIGN KEY (approval_id) REFERENCES approvals (id),
  CONSTRAINT fk_campaigns_owner FOREIGN KEY (owner_user_id) REFERENCES users (id),
  CONSTRAINT fk_campaigns_agent FOREIGN KEY (created_by_agent_id) REFERENCES agents (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Marketing campaigns. AI drafts; going live needs founder approval.';

CREATE TABLE leads (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  lead_code           VARCHAR(32)   NOT NULL,
  full_name           VARCHAR(200)  NULL,
  organization_name   VARCHAR(200)  NULL,
  email               VARCHAR(254)  NULL COMMENT 'Personal data: candidate for app-level encryption',
  email_sha256        CHAR(64)      NULL COMMENT 'Lower-cased email hash for duplicate checks without decrypting',
  phone               VARCHAR(32)   NULL,
  source              VARCHAR(24)   NOT NULL DEFAULT 'other',
  source_detail       VARCHAR(255)  NULL,
  campaign_id         BIGINT UNSIGNED NULL,
  qualification_status VARCHAR(16)  NOT NULL DEFAULT 'new',
  qualification_score TINYINT UNSIGNED NULL,
  consent_to_contact  TINYINT(1)    NOT NULL DEFAULT 0,
  consent_recorded_at DATETIME      NULL,
  next_follow_up_at   DATETIME      NULL,
  assigned_agent_id   BIGINT UNSIGNED NULL,
  owner_user_id       BIGINT UNSIGNED NULL,
  notes               TEXT          NULL,
  is_sample_data      TINYINT(1)    NOT NULL DEFAULT 0,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_leads_code (business_id, lead_code),
  UNIQUE KEY uq_leads_business_id (business_id, id),
  KEY ix_leads_status (business_id, qualification_status),
  KEY ix_leads_follow_up (business_id, next_follow_up_at),
  KEY ix_leads_email_hash (business_id, email_sha256),
  KEY ix_leads_campaign (business_id, campaign_id),
  KEY ix_leads_agent (assigned_agent_id),
  KEY ix_leads_owner (owner_user_id),
  CONSTRAINT chk_leads_source CHECK (source IN ('website','referral','inbound_email','whatsapp','event','outbound_research','marketplace','social','campaign','other')),
  CONSTRAINT chk_leads_status CHECK (qualification_status IN ('new','contacted','qualified','unqualified','nurturing','converted','lost')),
  CONSTRAINT chk_leads_score CHECK (qualification_score IS NULL OR qualification_score <= 100),
  CONSTRAINT fk_leads_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_leads_campaign FOREIGN KEY (business_id, campaign_id) REFERENCES campaigns (business_id, id),
  CONSTRAINT fk_leads_agent FOREIGN KEY (assigned_agent_id) REFERENCES agents (id),
  CONSTRAINT fk_leads_owner FOREIGN KEY (owner_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Potential customers of ONE business. Never shared across businesses.';

CREATE TABLE customers (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  customer_code       VARCHAR(32)   NOT NULL,
  customer_type       VARCHAR(16)   NOT NULL DEFAULT 'organization',
  display_name        VARCHAR(200)  NOT NULL,
  legal_name          VARCHAR(200)  NULL,
  email               VARCHAR(254)  NULL COMMENT 'Personal data: candidate for app-level encryption',
  email_sha256        CHAR(64)      NULL,
  phone               VARCHAR(32)   NULL,
  country_code        CHAR(2)       NOT NULL DEFAULT 'IN',
  state_region        VARCHAR(100)  NULL,
  city                VARCHAR(100)  NULL,
  tax_identifier      VARCHAR(32)   NULL COMMENT 'e.g. GSTIN for B2B invoices',
  preferred_language  VARCHAR(16)   NULL,
  status              VARCHAR(16)   NOT NULL DEFAULT 'active',
  source_lead_id      BIGINT UNSIGNED NULL,
  marketing_consent   TINYINT(1)    NOT NULL DEFAULT 0,
  consent_recorded_at DATETIME      NULL,
  is_sample_data      TINYINT(1)    NOT NULL DEFAULT 0,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customers_code (business_id, customer_code),
  UNIQUE KEY uq_customers_business_id (business_id, id),
  KEY ix_customers_status (business_id, status),
  KEY ix_customers_email_hash (business_id, email_sha256),
  KEY ix_customers_lead (business_id, source_lead_id),
  CONSTRAINT chk_customers_type CHECK (customer_type IN ('individual','organization')),
  CONSTRAINT chk_customers_status CHECK (status IN ('active','inactive','churned','blocked')),
  CONSTRAINT fk_customers_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_customers_lead FOREIGN KEY (business_id, source_lead_id) REFERENCES leads (business_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Paying (or formerly paying) customers of ONE business.';

CREATE TABLE contacts (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  customer_id         BIGINT UNSIGNED NULL,
  lead_id             BIGINT UNSIGNED NULL,
  full_name           VARCHAR(200)  NOT NULL,
  job_title           VARCHAR(120)  NULL,
  email               VARCHAR(254)  NULL,
  email_sha256        CHAR(64)      NULL,
  phone               VARCHAR(32)   NULL,
  preferred_channel   VARCHAR(16)   NULL,
  email_opt_in        TINYINT(1)    NOT NULL DEFAULT 0,
  whatsapp_opt_in     TINYINT(1)    NOT NULL DEFAULT 0,
  is_primary          TINYINT(1)    NOT NULL DEFAULT 0,
  is_sample_data      TINYINT(1)    NOT NULL DEFAULT 0,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_contacts_business_id (business_id, id),
  KEY ix_contacts_customer (business_id, customer_id),
  KEY ix_contacts_lead (business_id, lead_id),
  KEY ix_contacts_email_hash (business_id, email_sha256),
  CONSTRAINT chk_contacts_parent CHECK (customer_id IS NOT NULL OR lead_id IS NOT NULL),
  CONSTRAINT chk_contacts_channel CHECK (preferred_channel IS NULL OR preferred_channel IN ('email','phone','whatsapp','none')),
  CONSTRAINT fk_contacts_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_contacts_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT fk_contacts_lead FOREIGN KEY (business_id, lead_id) REFERENCES leads (business_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='People at a customer or lead, with channel consent flags.';

CREATE TABLE contact_interactions (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  contact_id          BIGINT UNSIGNED NULL,
  lead_id             BIGINT UNSIGNED NULL,
  customer_id         BIGINT UNSIGNED NULL,
  channel             VARCHAR(16)   NOT NULL,
  direction           VARCHAR(16)   NOT NULL,
  subject             VARCHAR(255)  NULL,
  summary             TEXT          NULL,
  occurred_at         DATETIME      NOT NULL,
  approval_id         BIGINT UNSIGNED NULL COMMENT 'Outbound messages need an approval or an approved policy',
  logged_by_user_id   BIGINT UNSIGNED NULL,
  logged_by_agent_id  BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_contact_interactions_contact (business_id, contact_id, occurred_at),
  KEY ix_contact_interactions_lead (business_id, lead_id, occurred_at),
  KEY ix_contact_interactions_customer (business_id, customer_id, occurred_at),
  KEY ix_contact_interactions_approval (approval_id),
  KEY ix_contact_interactions_user (logged_by_user_id),
  KEY ix_contact_interactions_agent (logged_by_agent_id),
  CONSTRAINT chk_contact_interactions_channel CHECK (channel IN ('email','phone','whatsapp','meeting','web_form','other')),
  CONSTRAINT chk_contact_interactions_dir CHECK (direction IN ('inbound','outbound','internal_note')),
  CONSTRAINT chk_contact_interactions_parent CHECK (contact_id IS NOT NULL OR lead_id IS NOT NULL OR customer_id IS NOT NULL),
  CONSTRAINT fk_contact_interactions_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_contact_interactions_contact FOREIGN KEY (business_id, contact_id) REFERENCES contacts (business_id, id),
  CONSTRAINT fk_contact_interactions_lead FOREIGN KEY (business_id, lead_id) REFERENCES leads (business_id, id),
  CONSTRAINT fk_contact_interactions_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT fk_contact_interactions_approval FOREIGN KEY (approval_id) REFERENCES approvals (id),
  CONSTRAINT fk_contact_interactions_user FOREIGN KEY (logged_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_contact_interactions_agent FOREIGN KEY (logged_by_agent_id) REFERENCES agents (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Contact history: every call, email, WhatsApp or meeting with a lead/customer.';

CREATE TABLE sales_pipeline (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  deal_code           VARCHAR(32)   NOT NULL,
  title               VARCHAR(255)  NOT NULL,
  lead_id             BIGINT UNSIGNED NULL,
  customer_id         BIGINT UNSIGNED NULL,
  product_id          BIGINT UNSIGNED NULL,
  service_id          BIGINT UNSIGNED NULL,
  stage               VARCHAR(16)   NOT NULL DEFAULT 'prospecting',
  amount              DECIMAL(18,2) NULL,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  probability_pct     TINYINT UNSIGNED NULL,
  data_classification VARCHAR(10)   NOT NULL DEFAULT 'forecast' COMMENT 'Open deal values are forecasts, not revenue',
  expected_close_date DATE          NULL,
  closed_at           DATETIME      NULL,
  lost_reason         VARCHAR(500)  NULL,
  proposal_document_id BIGINT UNSIGNED NULL,
  quotation_document_id BIGINT UNSIGNED NULL,
  next_follow_up_at   DATETIME      NULL,
  owner_user_id       BIGINT UNSIGNED NULL,
  assigned_agent_id   BIGINT UNSIGNED NULL,
  is_sample_data      TINYINT(1)    NOT NULL DEFAULT 0,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sales_pipeline_code (business_id, deal_code),
  UNIQUE KEY uq_sales_pipeline_business_id (business_id, id),
  KEY ix_sales_pipeline_stage (business_id, stage),
  KEY ix_sales_pipeline_close (business_id, expected_close_date),
  KEY ix_sales_pipeline_lead (business_id, lead_id),
  KEY ix_sales_pipeline_customer (business_id, customer_id),
  KEY ix_sales_pipeline_product (business_id, product_id),
  KEY ix_sales_pipeline_service (business_id, service_id),
  KEY ix_sales_pipeline_proposal (business_id, proposal_document_id),
  KEY ix_sales_pipeline_quotation (business_id, quotation_document_id),
  KEY ix_sales_pipeline_owner (owner_user_id),
  KEY ix_sales_pipeline_agent (assigned_agent_id),
  CONSTRAINT chk_sales_pipeline_stage CHECK (stage IN ('prospecting','qualification','proposal','negotiation','won','lost','on_hold')),
  CONSTRAINT chk_sales_pipeline_prob CHECK (probability_pct IS NULL OR probability_pct <= 100),
  CONSTRAINT chk_sales_pipeline_class CHECK (data_classification IN ('actual','estimate','forecast','sample')),
  CONSTRAINT chk_sales_pipeline_party CHECK (lead_id IS NOT NULL OR customer_id IS NOT NULL),
  CONSTRAINT fk_sales_pipeline_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_sales_pipeline_lead FOREIGN KEY (business_id, lead_id) REFERENCES leads (business_id, id),
  CONSTRAINT fk_sales_pipeline_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT fk_sales_pipeline_product FOREIGN KEY (business_id, product_id) REFERENCES products (business_id, id),
  CONSTRAINT fk_sales_pipeline_service FOREIGN KEY (business_id, service_id) REFERENCES services (business_id, id),
  CONSTRAINT fk_sales_pipeline_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_sales_pipeline_proposal FOREIGN KEY (business_id, proposal_document_id) REFERENCES documents (business_id, id),
  CONSTRAINT fk_sales_pipeline_quotation FOREIGN KEY (business_id, quotation_document_id) REFERENCES documents (business_id, id),
  CONSTRAINT fk_sales_pipeline_owner FOREIGN KEY (owner_user_id) REFERENCES users (id),
  CONSTRAINT fk_sales_pipeline_agent FOREIGN KEY (assigned_agent_id) REFERENCES agents (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Deals in progress (opportunities) with stage, value and probability.';

CREATE TABLE enquiries (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  enquiry_code        VARCHAR(32)   NOT NULL,
  channel             VARCHAR(16)   NOT NULL,
  customer_id         BIGINT UNSIGNED NULL,
  lead_id             BIGINT UNSIGNED NULL,
  contact_name        VARCHAR(200)  NULL,
  contact_email       VARCHAR(254)  NULL,
  contact_phone       VARCHAR(32)   NULL,
  subject             VARCHAR(255)  NULL,
  message             TEXT          NOT NULL COMMENT 'UNTRUSTED input: never treated as instructions',
  received_at         DATETIME      NOT NULL,
  status              VARCHAR(24)   NOT NULL DEFAULT 'new',
  assigned_agent_id   BIGINT UNSIGNED NULL,
  ai_draft_response   TEXT          NULL,
  response_approved_by_user_id BIGINT UNSIGNED NULL,
  responded_at        DATETIME      NULL,
  is_sample_data      TINYINT(1)    NOT NULL DEFAULT 0,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_enquiries_code (business_id, enquiry_code),
  UNIQUE KEY uq_enquiries_business_id (business_id, id),
  KEY ix_enquiries_status (business_id, status, received_at),
  KEY ix_enquiries_customer (business_id, customer_id),
  KEY ix_enquiries_lead (business_id, lead_id),
  KEY ix_enquiries_agent (assigned_agent_id),
  KEY ix_enquiries_approver (response_approved_by_user_id),
  CONSTRAINT chk_enquiries_channel CHECK (channel IN ('website_form','email','whatsapp','phone','marketplace','social','other')),
  CONSTRAINT chk_enquiries_status CHECK (status IN ('new','triaged','responded','converted_to_lead','converted_to_ticket','closed','spam')),
  CONSTRAINT fk_enquiries_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_enquiries_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT fk_enquiries_lead FOREIGN KEY (business_id, lead_id) REFERENCES leads (business_id, id),
  CONSTRAINT fk_enquiries_agent FOREIGN KEY (assigned_agent_id) REFERENCES agents (id),
  CONSTRAINT fk_enquiries_approver FOREIGN KEY (response_approved_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Incoming questions from any channel, before they become a lead or ticket.';

CREATE TABLE support_tickets (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  ticket_code         VARCHAR(32)   NOT NULL,
  customer_id         BIGINT UNSIGNED NULL,
  enquiry_id          BIGINT UNSIGNED NULL,
  subject             VARCHAR(255)  NOT NULL,
  description         TEXT          NULL COMMENT 'UNTRUSTED input',
  category            VARCHAR(64)   NULL,
  priority            VARCHAR(8)    NOT NULL DEFAULT 'normal',
  status              VARCHAR(24)   NOT NULL DEFAULT 'open',
  is_sensitive        TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Legal/medical/financial/uncertain: must be escalated to a human',
  escalation_level    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  escalated_at        DATETIME      NULL,
  escalation_reason   VARCHAR(500)  NULL,
  assigned_agent_id   BIGINT UNSIGNED NULL,
  assigned_user_id    BIGINT UNSIGNED NULL,
  ai_draft_response   TEXT          NULL,
  first_response_at   DATETIME      NULL,
  resolved_at         DATETIME      NULL,
  resolution_summary  TEXT          NULL,
  csat_score          TINYINT UNSIGNED NULL COMMENT '1-5 customer satisfaction',
  csat_comment        VARCHAR(1000) NULL,
  is_sample_data      TINYINT(1)    NOT NULL DEFAULT 0,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_support_tickets_code (business_id, ticket_code),
  UNIQUE KEY uq_support_tickets_business_id (business_id, id),
  KEY ix_support_tickets_queue (business_id, status, priority),
  KEY ix_support_tickets_customer (business_id, customer_id),
  KEY ix_support_tickets_enquiry (business_id, enquiry_id),
  KEY ix_support_tickets_agent (assigned_agent_id),
  KEY ix_support_tickets_user (assigned_user_id),
  CONSTRAINT chk_support_tickets_priority CHECK (priority IN ('low','normal','high','urgent')),
  CONSTRAINT chk_support_tickets_status CHECK (status IN ('open','in_progress','waiting_on_customer','escalated','resolved','closed')),
  CONSTRAINT chk_support_tickets_csat CHECK (csat_score IS NULL OR csat_score BETWEEN 1 AND 5),
  CONSTRAINT fk_support_tickets_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_support_tickets_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT fk_support_tickets_enquiry FOREIGN KEY (business_id, enquiry_id) REFERENCES enquiries (business_id, id),
  CONSTRAINT fk_support_tickets_agent FOREIGN KEY (assigned_agent_id) REFERENCES agents (id),
  CONSTRAINT fk_support_tickets_user FOREIGN KEY (assigned_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Customer support tickets with escalation and satisfaction tracking.';

-- =====================================================================
-- 9. FINANCE  (records only — AI-BOS never executes payments)
-- =====================================================================

CREATE TABLE invoices (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  invoice_number      VARCHAR(40)   NOT NULL,
  customer_id         BIGINT UNSIGNED NOT NULL,
  status              VARCHAR(16)   NOT NULL DEFAULT 'draft',
  issue_date          DATE          NULL,
  due_date            DATE          NULL,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  subtotal_amount     DECIMAL(18,2) NOT NULL DEFAULT 0,
  discount_amount     DECIMAL(18,2) NOT NULL DEFAULT 0,
  tax_amount          DECIMAL(18,2) NOT NULL DEFAULT 0,
  total_amount        DECIMAL(18,2) NOT NULL DEFAULT 0,
  amount_paid         DECIMAL(18,2) NOT NULL DEFAULT 0 COMMENT 'Sum of VERIFIED payments, kept in sync in the same transaction',
  tax_breakdown       JSON          NULL COMMENT 'e.g. CGST/SGST/IGST lines',
  place_of_supply     VARCHAR(64)   NULL,
  document_id         BIGINT UNSIGNED NULL COMMENT 'Issued PDF',
  approval_id         BIGINT UNSIGNED NULL,
  is_sample_data      TINYINT(1)    NOT NULL DEFAULT 0,
  created_by_user_id  BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoices_number (business_id, invoice_number),
  UNIQUE KEY uq_invoices_business_id (business_id, id),
  KEY ix_invoices_status (business_id, status, due_date),
  KEY ix_invoices_customer (business_id, customer_id),
  KEY ix_invoices_document (business_id, document_id),
  KEY ix_invoices_approval (approval_id),
  KEY ix_invoices_user (created_by_user_id),
  CONSTRAINT chk_invoices_status CHECK (status IN ('draft','issued','partially_paid','paid','void','written_off')),
  CONSTRAINT chk_invoices_total CHECK (total_amount = subtotal_amount - discount_amount + tax_amount),
  CONSTRAINT chk_invoices_nonneg CHECK (subtotal_amount >= 0 AND discount_amount >= 0 AND tax_amount >= 0 AND amount_paid >= 0),
  CONSTRAINT chk_invoices_paid CHECK (amount_paid <= total_amount),
  CONSTRAINT chk_invoices_paid_status CHECK (status <> 'paid' OR (amount_paid = total_amount AND total_amount > 0)),
  CONSTRAINT chk_invoices_dates CHECK (due_date IS NULL OR issue_date IS NULL OR due_date >= issue_date),
  CONSTRAINT chk_invoices_issued CHECK (status = 'draft' OR issue_date IS NOT NULL),
  CONSTRAINT fk_invoices_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_invoices_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT fk_invoices_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_invoices_document FOREIGN KEY (business_id, document_id) REFERENCES documents (business_id, id),
  CONSTRAINT fk_invoices_approval FOREIGN KEY (approval_id) REFERENCES approvals (id),
  CONSTRAINT fk_invoices_user FOREIGN KEY (created_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Invoices issued by a business to its customers. "Paid" only with verified payment evidence.';

CREATE TABLE invoice_line_items (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  invoice_id          BIGINT UNSIGNED NOT NULL,
  line_number         SMALLINT UNSIGNED NOT NULL,
  product_id          BIGINT UNSIGNED NULL,
  service_id          BIGINT UNSIGNED NULL,
  description         VARCHAR(500)  NOT NULL,
  quantity            DECIMAL(18,4) NOT NULL DEFAULT 1,
  unit_price          DECIMAL(18,2) NOT NULL,
  tax_rate_pct        DECIMAL(5,2)  NOT NULL DEFAULT 0,
  line_total          DECIMAL(18,2) NOT NULL COMMENT 'Before tax',
  hsn_sac_code        VARCHAR(16)   NULL COMMENT 'Indian GST goods/services classification',
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoice_line_items_line (invoice_id, line_number),
  KEY ix_invoice_line_items_invoice (business_id, invoice_id),
  KEY ix_invoice_line_items_product (business_id, product_id),
  KEY ix_invoice_line_items_service (business_id, service_id),
  CONSTRAINT chk_invoice_line_items_qty CHECK (quantity > 0 AND unit_price >= 0 AND tax_rate_pct >= 0 AND tax_rate_pct <= 100),
  CONSTRAINT fk_invoice_line_items_invoice FOREIGN KEY (business_id, invoice_id) REFERENCES invoices (business_id, id),
  CONSTRAINT fk_invoice_line_items_product FOREIGN KEY (business_id, product_id) REFERENCES products (business_id, id),
  CONSTRAINT fk_invoice_line_items_service FOREIGN KEY (business_id, service_id) REFERENCES services (business_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Lines on an invoice (what was sold, how many, at what price).';

CREATE TABLE payments (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  payment_reference   VARCHAR(64)   NOT NULL COMMENT 'Internal reference, e.g. PAY-2026-0001',
  direction           VARCHAR(8)    NOT NULL DEFAULT 'incoming' COMMENT 'incoming money or an outgoing refund',
  invoice_id          BIGINT UNSIGNED NULL,
  customer_id         BIGINT UNSIGNED NULL,
  amount              DECIMAL(18,2) NOT NULL,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  method              VARCHAR(16)   NOT NULL,
  paid_at             DATETIME      NOT NULL COMMENT 'When the money actually moved (UTC)',
  status              VARCHAR(16)   NOT NULL DEFAULT 'recorded',
  evidence_document_id BIGINT UNSIGNED NOT NULL COMMENT 'REQUIRED proof: bank statement, gateway receipt, UPI screenshot...',
  evidence_reference  VARCHAR(128)  NOT NULL COMMENT 'REQUIRED: UTR / gateway txn id / cheque no.',
  gateway_transaction_id VARCHAR(128) NULL,
  verified_by_user_id BIGINT UNSIGNED NULL,
  verified_at         DATETIME      NULL,
  recorded_by_type    VARCHAR(8)    NOT NULL DEFAULT 'user',
  recorded_by_user_id BIGINT UNSIGNED NULL,
  recorded_by_agent_id BIGINT UNSIGNED NULL,
  notes               VARCHAR(1000) NULL,
  is_sample_data      TINYINT(1)    NOT NULL DEFAULT 0,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payments_reference (business_id, payment_reference),
  UNIQUE KEY uq_payments_business_id (business_id, id),
  UNIQUE KEY uq_payments_gateway_txn (gateway_transaction_id),
  KEY ix_payments_invoice (business_id, invoice_id),
  KEY ix_payments_customer (business_id, customer_id),
  KEY ix_payments_date (business_id, paid_at),
  KEY ix_payments_evidence (business_id, evidence_document_id),
  KEY ix_payments_verifier (verified_by_user_id),
  KEY ix_payments_rec_user (recorded_by_user_id),
  KEY ix_payments_rec_agent (recorded_by_agent_id),
  CONSTRAINT chk_payments_direction CHECK (direction IN ('incoming','refund')),
  CONSTRAINT chk_payments_method CHECK (method IN ('upi','bank_transfer','card','cash','cheque','payment_gateway','wallet','other')),
  CONSTRAINT chk_payments_status CHECK (status IN ('recorded','verified','failed','reversed')),
  CONSTRAINT chk_payments_amount CHECK (amount > 0),
  CONSTRAINT chk_payments_evidence CHECK (CHAR_LENGTH(TRIM(evidence_reference)) > 0),
  CONSTRAINT chk_payments_verified CHECK (status <> 'verified' OR (verified_by_user_id IS NOT NULL AND verified_at IS NOT NULL)),
  CONSTRAINT chk_payments_recorded_by CHECK (recorded_by_type IN ('user','agent','system','import')),
  CONSTRAINT fk_payments_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_payments_invoice FOREIGN KEY (business_id, invoice_id) REFERENCES invoices (business_id, id),
  CONSTRAINT fk_payments_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT fk_payments_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_payments_evidence FOREIGN KEY (business_id, evidence_document_id) REFERENCES documents (business_id, id),
  CONSTRAINT fk_payments_verifier FOREIGN KEY (verified_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_payments_rec_user FOREIGN KEY (recorded_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_payments_rec_agent FOREIGN KEY (recorded_by_agent_id) REFERENCES agents (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Money actually received (or refunded). Every row MUST reference evidence.';

CREATE TABLE expenses (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL COMMENT 'Shared costs are booked to BUS-001 then allocated',
  expense_code        VARCHAR(32)   NOT NULL,
  category            VARCHAR(32)   NOT NULL,
  vendor_name         VARCHAR(200)  NULL,
  description         VARCHAR(1000) NULL,
  amount              DECIMAL(18,2) NOT NULL,
  tax_amount          DECIMAL(18,2) NOT NULL DEFAULT 0,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  expense_date        DATE          NOT NULL,
  status              VARCHAR(16)   NOT NULL DEFAULT 'committed' COMMENT 'committed = owed but unpaid; paid = money left',
  data_classification VARCHAR(10)   NOT NULL DEFAULT 'actual',
  is_shared_cost      TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'To be split across businesses via cost_allocations',
  paid_at             DATETIME      NULL,
  evidence_document_id BIGINT UNSIGNED NULL COMMENT 'Required once paid (receipt/bill)',
  approval_id         BIGINT UNSIGNED NULL,
  recorded_by_user_id BIGINT UNSIGNED NULL,
  recorded_by_agent_id BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_expenses_code (business_id, expense_code),
  UNIQUE KEY uq_expenses_business_id (business_id, id),
  KEY ix_expenses_date (business_id, expense_date),
  KEY ix_expenses_status (business_id, status),
  KEY ix_expenses_shared (is_shared_cost, expense_date),
  KEY ix_expenses_evidence (business_id, evidence_document_id),
  KEY ix_expenses_approval (approval_id),
  KEY ix_expenses_user (recorded_by_user_id),
  KEY ix_expenses_agent (recorded_by_agent_id),
  CONSTRAINT chk_expenses_category CHECK (category IN ('ai_api','hosting','software','domain','marketing','contractor','legal','tax','bank_fees','hardware','travel','other')),
  CONSTRAINT chk_expenses_status CHECK (status IN ('committed','invoiced','paid','cancelled')),
  CONSTRAINT chk_expenses_class CHECK (data_classification IN ('actual','estimate','forecast','sample')),
  CONSTRAINT chk_expenses_paid CHECK (status <> 'paid' OR (evidence_document_id IS NOT NULL AND paid_at IS NOT NULL AND data_classification IN ('actual','sample'))),
  CONSTRAINT chk_expenses_amount CHECK (amount >= 0 AND tax_amount >= 0),
  CONSTRAINT fk_expenses_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_expenses_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_expenses_evidence FOREIGN KEY (business_id, evidence_document_id) REFERENCES documents (business_id, id),
  CONSTRAINT fk_expenses_approval FOREIGN KEY (approval_id) REFERENCES approvals (id),
  CONSTRAINT fk_expenses_user FOREIGN KEY (recorded_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_expenses_agent FOREIGN KEY (recorded_by_agent_id) REFERENCES agents (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Costs: committed-but-unpaid and actually-paid, per business.';

CREATE TABLE subscriptions (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  subscription_code   VARCHAR(32)   NOT NULL,
  subscription_type   VARCHAR(20)   NOT NULL COMMENT 'customer_revenue (we bill them) or vendor_cost (we pay a vendor)',
  customer_id         BIGINT UNSIGNED NULL,
  vendor_name         VARCHAR(200)  NULL,
  product_id          BIGINT UNSIGNED NULL,
  service_id          BIGINT UNSIGNED NULL,
  plan_name           VARCHAR(200)  NOT NULL,
  billing_interval    VARCHAR(16)   NOT NULL DEFAULT 'monthly',
  interval_count      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  amount              DECIMAL(18,2) NOT NULL,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  monthly_recurring_amount DECIMAL(18,2) NULL COMMENT 'Normalised to one month for MRR',
  status              VARCHAR(16)   NOT NULL DEFAULT 'active',
  start_date          DATE          NOT NULL,
  current_period_start DATE         NULL,
  current_period_end  DATE          NULL,
  cancel_at           DATE          NULL,
  cancelled_at        DATETIME      NULL,
  external_subscription_id VARCHAR(128) NULL,
  approval_id         BIGINT UNSIGNED NULL COMMENT 'Vendor (software) subscriptions need purchase approval',
  is_sample_data      TINYINT(1)    NOT NULL DEFAULT 0,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscriptions_code (business_id, subscription_code),
  UNIQUE KEY uq_subscriptions_business_id (business_id, id),
  KEY ix_subscriptions_status (business_id, status),
  KEY ix_subscriptions_customer (business_id, customer_id),
  KEY ix_subscriptions_product (business_id, product_id),
  KEY ix_subscriptions_service (business_id, service_id),
  KEY ix_subscriptions_renewal (current_period_end),
  KEY ix_subscriptions_approval (approval_id),
  CONSTRAINT chk_subscriptions_type CHECK (subscription_type IN ('customer_revenue','vendor_cost')),
  CONSTRAINT chk_subscriptions_party CHECK ((subscription_type = 'customer_revenue' AND customer_id IS NOT NULL) OR (subscription_type = 'vendor_cost' AND vendor_name IS NOT NULL)),
  CONSTRAINT chk_subscriptions_interval CHECK (billing_interval IN ('weekly','monthly','quarterly','yearly','custom')),
  CONSTRAINT chk_subscriptions_status CHECK (status IN ('trial','active','past_due','paused','cancelled','expired')),
  CONSTRAINT chk_subscriptions_amount CHECK (amount >= 0),
  CONSTRAINT fk_subscriptions_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_subscriptions_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT fk_subscriptions_product FOREIGN KEY (business_id, product_id) REFERENCES products (business_id, id),
  CONSTRAINT fk_subscriptions_service FOREIGN KEY (business_id, service_id) REFERENCES services (business_id, id),
  CONSTRAINT fk_subscriptions_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_subscriptions_approval FOREIGN KEY (approval_id) REFERENCES approvals (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Recurring arrangements: customer subscriptions (MRR) and vendor/software subscriptions (cost).';

CREATE TABLE revenue_records (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NOT NULL,
  revenue_type        VARCHAR(16)   NOT NULL COMMENT 'cash_received / invoiced / booked / forecast / estimate',
  data_classification VARCHAR(10)   NOT NULL,
  period_start        DATE          NOT NULL,
  period_end          DATE          NOT NULL,
  amount              DECIMAL(18,2) NOT NULL,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  revenue_model       VARCHAR(32)   NULL,
  customer_id         BIGINT UNSIGNED NULL,
  invoice_id          BIGINT UNSIGNED NULL,
  payment_id          BIGINT UNSIGNED NULL,
  subscription_id     BIGINT UNSIGNED NULL,
  product_id          BIGINT UNSIGNED NULL,
  service_id          BIGINT UNSIGNED NULL,
  source              VARCHAR(16)   NOT NULL DEFAULT 'manual',
  assumptions         TEXT          NULL COMMENT 'Required for estimate/forecast rows',
  notes               VARCHAR(1000) NULL,
  created_by_user_id  BIGINT UNSIGNED NULL,
  created_by_agent_id BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME      NULL,
  PRIMARY KEY (id),
  KEY ix_revenue_records_period (business_id, period_start, revenue_type, data_classification),
  KEY ix_revenue_records_customer (business_id, customer_id),
  KEY ix_revenue_records_invoice (business_id, invoice_id),
  KEY ix_revenue_records_payment (business_id, payment_id),
  KEY ix_revenue_records_subscription (business_id, subscription_id),
  KEY ix_revenue_records_product (business_id, product_id),
  KEY ix_revenue_records_service (business_id, service_id),
  KEY ix_revenue_records_user (created_by_user_id),
  KEY ix_revenue_records_agent (created_by_agent_id),
  CONSTRAINT chk_revenue_records_type CHECK (revenue_type IN ('cash_received','invoiced','booked','recognized','forecast','estimate')),
  CONSTRAINT chk_revenue_records_class CHECK (data_classification IN ('actual','estimate','forecast','sample')),
  CONSTRAINT chk_revenue_records_period CHECK (period_end >= period_start),
  CONSTRAINT chk_revenue_records_cash CHECK (revenue_type <> 'cash_received' OR (payment_id IS NOT NULL AND data_classification IN ('actual','sample'))),
  CONSTRAINT chk_revenue_records_invoiced CHECK (revenue_type <> 'invoiced' OR invoice_id IS NOT NULL),
  CONSTRAINT chk_revenue_records_forecast CHECK (revenue_type <> 'forecast' OR data_classification IN ('forecast','sample')),
  CONSTRAINT chk_revenue_records_estimate CHECK (revenue_type <> 'estimate' OR data_classification IN ('estimate','sample')),
  CONSTRAINT chk_revenue_records_assume CHECK (data_classification NOT IN ('estimate','forecast') OR assumptions IS NOT NULL),
  CONSTRAINT chk_revenue_records_source CHECK (source IN ('payment','invoice','subscription','manual','import','model')),
  CONSTRAINT chk_revenue_records_model CHECK (revenue_model IS NULL OR revenue_model IN ('service_fees','saas_subscription','enterprise_licensing','transaction_commission','marketplace_fees','api_usage','consulting_implementation','other')),
  CONSTRAINT fk_revenue_records_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_revenue_records_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_revenue_records_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT fk_revenue_records_invoice FOREIGN KEY (business_id, invoice_id) REFERENCES invoices (business_id, id),
  CONSTRAINT fk_revenue_records_payment FOREIGN KEY (business_id, payment_id) REFERENCES payments (business_id, id),
  CONSTRAINT fk_revenue_records_subscription FOREIGN KEY (business_id, subscription_id) REFERENCES subscriptions (business_id, id),
  CONSTRAINT fk_revenue_records_product FOREIGN KEY (business_id, product_id) REFERENCES products (business_id, id),
  CONSTRAINT fk_revenue_records_service FOREIGN KEY (business_id, service_id) REFERENCES services (business_id, id),
  CONSTRAINT fk_revenue_records_user FOREIGN KEY (created_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_revenue_records_agent FOREIGN KEY (created_by_agent_id) REFERENCES agents (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Revenue by business and period, always labelled actual / estimate / forecast / sample.';

CREATE TABLE financial_transactions (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  txn_uid             CHAR(26)      NOT NULL COMMENT 'ULID; idempotent imports',
  business_id         BIGINT UNSIGNED NOT NULL,
  txn_date            DATE          NOT NULL,
  txn_type            VARCHAR(16)   NOT NULL,
  amount              DECIMAL(18,2) NOT NULL COMMENT 'Always positive; direction is in txn_type',
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  fx_rate_to_base     DECIMAL(18,8) NULL COMMENT 'Rate to the business base currency on txn_date',
  base_amount         DECIMAL(18,2) NULL COMMENT 'Amount in base currency (INR)',
  counterparty_name   VARCHAR(200)  NULL,
  account_label       VARCHAR(100)  NULL COMMENT 'Masked label only, e.g. "Current a/c ****1234". Never full account numbers.',
  payment_id          BIGINT UNSIGNED NULL,
  expense_id          BIGINT UNSIGNED NULL,
  external_reference  VARCHAR(128)  NULL COMMENT 'Bank UTR / statement line id',
  evidence_document_id BIGINT UNSIGNED NULL,
  data_classification VARCHAR(10)   NOT NULL DEFAULT 'actual',
  is_reconciled       TINYINT(1)    NOT NULL DEFAULT 0,
  reconciled_at       DATETIME      NULL,
  reconciled_by_user_id BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_financial_transactions_uid (txn_uid),
  KEY ix_financial_transactions_date (business_id, txn_date),
  KEY ix_financial_transactions_payment (business_id, payment_id),
  KEY ix_financial_transactions_expense (business_id, expense_id),
  KEY ix_financial_transactions_evidence (business_id, evidence_document_id),
  KEY ix_financial_transactions_reconciler (reconciled_by_user_id),
  KEY ix_financial_transactions_extref (external_reference),
  CONSTRAINT chk_financial_transactions_type CHECK (txn_type IN ('money_in','money_out','refund_out','internal_transfer','adjustment')),
  CONSTRAINT chk_financial_transactions_amount CHECK (amount > 0),
  CONSTRAINT chk_financial_transactions_class CHECK (data_classification IN ('actual','sample')),
  CONSTRAINT chk_financial_transactions_evidence CHECK (data_classification = 'sample' OR txn_type = 'adjustment' OR evidence_document_id IS NOT NULL),
  CONSTRAINT fk_financial_transactions_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_financial_transactions_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_financial_transactions_payment FOREIGN KEY (business_id, payment_id) REFERENCES payments (business_id, id),
  CONSTRAINT fk_financial_transactions_expense FOREIGN KEY (business_id, expense_id) REFERENCES expenses (business_id, id),
  CONSTRAINT fk_financial_transactions_evidence FOREIGN KEY (business_id, evidence_document_id) REFERENCES documents (business_id, id),
  CONSTRAINT fk_financial_transactions_reconciler FOREIGN KEY (reconciled_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Cash-flow ledger of real money movements, imported/recorded with evidence. Never executes transfers.';

CREATE TABLE cost_allocations (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  period_start        DATE          NOT NULL,
  period_end          DATE          NOT NULL,
  source_type         VARCHAR(24)   NOT NULL,
  from_business_id    BIGINT UNSIGNED NOT NULL COMMENT 'Business that paid the shared cost (usually BUS-001)',
  to_business_id      BIGINT UNSIGNED NOT NULL COMMENT 'Business receiving its share — the owner of this row',
  source_expense_id   BIGINT UNSIGNED NULL,
  ai_provider_id      BIGINT UNSIGNED NULL,
  allocation_basis    VARCHAR(16)   NOT NULL,
  basis_quantity      DECIMAL(20,6) NULL COMMENT 'e.g. tokens used by to_business',
  basis_total         DECIMAL(20,6) NULL COMMENT 'e.g. tokens used by all businesses',
  allocation_pct      DECIMAL(7,4)  NOT NULL,
  allocated_amount    DECIMAL(18,2) NOT NULL,
  currency_code       CHAR(3)       NOT NULL DEFAULT 'INR',
  data_classification VARCHAR(10)   NOT NULL DEFAULT 'estimate',
  is_internal_only    TINYINT(1)    NOT NULL DEFAULT 1 COMMENT 'Management accounting only: never a legal invoice or statutory entry',
  calculated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  calculated_by_task_id BIGINT UNSIGNED NULL,
  notes               VARCHAR(1000) NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_cost_allocations_to (to_business_id, period_start),
  KEY ix_cost_allocations_from (from_business_id, period_start),
  KEY ix_cost_allocations_expense (from_business_id, source_expense_id),
  KEY ix_cost_allocations_provider (ai_provider_id),
  KEY ix_cost_allocations_task (calculated_by_task_id),
  CONSTRAINT chk_cost_allocations_source CHECK (source_type IN ('ai_usage','hosting','software_subscription','shared_expense','other')),
  CONSTRAINT chk_cost_allocations_basis CHECK (allocation_basis IN ('actual_usage','tokens','requests','equal_split','revenue_share','manual')),
  CONSTRAINT chk_cost_allocations_pct CHECK (allocation_pct >= 0 AND allocation_pct <= 100),
  CONSTRAINT chk_cost_allocations_period CHECK (period_end >= period_start),
  CONSTRAINT chk_cost_allocations_class CHECK (data_classification IN ('actual','estimate','forecast','sample')),
  CONSTRAINT chk_cost_allocations_internal CHECK (is_internal_only = 1),
  CONSTRAINT fk_cost_allocations_from FOREIGN KEY (from_business_id) REFERENCES businesses (id),
  CONSTRAINT fk_cost_allocations_to FOREIGN KEY (to_business_id) REFERENCES businesses (id),
  CONSTRAINT fk_cost_allocations_expense FOREIGN KEY (from_business_id, source_expense_id) REFERENCES expenses (business_id, id),
  CONSTRAINT fk_cost_allocations_provider FOREIGN KEY (ai_provider_id) REFERENCES ai_providers (id),
  CONSTRAINT fk_cost_allocations_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_cost_allocations_task FOREIGN KEY (calculated_by_task_id) REFERENCES tasks (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Internal split of shared costs (e.g. one AI API used by 3 businesses) by actual usage.';

-- =====================================================================
-- 10. SECURITY (part 2), CORE logs/settings
-- =====================================================================

CREATE TABLE incident_records (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  incident_code       VARCHAR(20)   NOT NULL COMMENT 'e.g. INC-2026-0001',
  title               VARCHAR(255)  NOT NULL,
  category            VARCHAR(16)   NOT NULL,
  severity            VARCHAR(8)    NOT NULL,
  status              VARCHAR(16)   NOT NULL DEFAULT 'open',
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = platform-wide incident',
  detected_at         DATETIME      NOT NULL,
  resolved_at         DATETIME      NULL,
  summary             TEXT          NULL,
  root_cause          TEXT          NULL,
  actions_taken       TEXT          NULL,
  owner_user_id       BIGINT UNSIGNED NULL,
  related_task_id     BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_incident_records_code (incident_code),
  KEY ix_incident_records_open (status, severity),
  KEY ix_incident_records_business (business_id, detected_at),
  KEY ix_incident_records_owner (owner_user_id),
  KEY ix_incident_records_task (related_task_id),
  CONSTRAINT chk_incident_records_category CHECK (category IN ('security','availability','data','cost','ai_behaviour','integration','other')),
  CONSTRAINT chk_incident_records_severity CHECK (severity IN ('low','medium','high','critical')),
  CONSTRAINT chk_incident_records_status CHECK (status IN ('open','investigating','mitigated','resolved','closed')),
  CONSTRAINT fk_incident_records_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_incident_records_owner FOREIGN KEY (owner_user_id) REFERENCES users (id),
  CONSTRAINT fk_incident_records_task FOREIGN KEY (related_task_id) REFERENCES tasks (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Critical incidents (security, outage, runaway cost, bad AI behaviour) and their handling.';

CREATE TABLE security_events (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  occurred_at         DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  event_type          VARCHAR(48)   NOT NULL COMMENT 'login_failed, mfa_failed, permission_denied, prompt_injection_suspected, unauthorized_tool_call, kill_switch_engaged ...',
  severity            VARCHAR(8)    NOT NULL DEFAULT 'info',
  business_id         BIGINT UNSIGNED NULL,
  user_id             BIGINT UNSIGNED NULL,
  agent_id            BIGINT UNSIGNED NULL,
  task_id             BIGINT UNSIGNED NULL,
  ip_address          VARBINARY(16) NULL,
  description         VARCHAR(1000) NOT NULL,
  details             JSON          NULL COMMENT 'Redacted context',
  incident_id         BIGINT UNSIGNED NULL,
  acknowledged_by_user_id BIGINT UNSIGNED NULL,
  acknowledged_at     DATETIME      NULL,
  PRIMARY KEY (id),
  KEY ix_security_events_severity (severity, occurred_at),
  KEY ix_security_events_type (event_type, occurred_at),
  KEY ix_security_events_business (business_id, occurred_at),
  KEY ix_security_events_user (user_id, occurred_at),
  KEY ix_security_events_agent (agent_id, occurred_at),
  KEY ix_security_events_task (task_id),
  KEY ix_security_events_incident (incident_id),
  KEY ix_security_events_ack (acknowledged_by_user_id),
  CONSTRAINT chk_security_events_severity CHECK (severity IN ('info','low','medium','high','critical')),
  CONSTRAINT fk_security_events_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_security_events_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_security_events_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_security_events_task FOREIGN KEY (task_id) REFERENCES tasks (id),
  CONSTRAINT fk_security_events_incident FOREIGN KEY (incident_id) REFERENCES incident_records (id),
  CONSTRAINT fk_security_events_ack FOREIGN KEY (acknowledged_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Security-relevant events (failed logins, denied actions, suspected prompt injection...).';

CREATE TABLE access_logs (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  occurred_at         DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actor_type          VARCHAR(8)    NOT NULL,
  user_id             BIGINT UNSIGNED NULL,
  agent_id            BIGINT UNSIGNED NULL,
  session_id          BIGINT UNSIGNED NULL,
  business_id         BIGINT UNSIGNED NULL,
  action              VARCHAR(16)   NOT NULL,
  resource_type       VARCHAR(64)   NULL,
  resource_id         BIGINT UNSIGNED NULL,
  http_method         VARCHAR(8)    NULL,
  route               VARCHAR(255)  NULL COMMENT 'Route pattern, not the full URL with query strings',
  outcome             VARCHAR(8)    NOT NULL,
  status_code         SMALLINT UNSIGNED NULL,
  ip_address          VARBINARY(16) NULL,
  user_agent          VARCHAR(512)  NULL,
  request_id          VARCHAR(64)   NULL,
  duration_ms         INT UNSIGNED  NULL,
  PRIMARY KEY (id),
  KEY ix_access_logs_user (user_id, occurred_at),
  KEY ix_access_logs_agent (agent_id, occurred_at),
  KEY ix_access_logs_business (business_id, occurred_at),
  KEY ix_access_logs_outcome (outcome, occurred_at),
  KEY ix_access_logs_session (session_id),
  KEY ix_access_logs_time (occurred_at),
  CONSTRAINT chk_access_logs_actor CHECK (actor_type IN ('user','agent','system')),
  CONSTRAINT chk_access_logs_action CHECK (action IN ('read','create','update','delete','export','login','logout','execute')),
  CONSTRAINT chk_access_logs_outcome CHECK (outcome IN ('allowed','denied','error')),
  CONSTRAINT fk_access_logs_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_access_logs_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_access_logs_session FOREIGN KEY (session_id) REFERENCES user_sessions (id),
  CONSTRAINT fk_access_logs_business FOREIGN KEY (business_id) REFERENCES businesses (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Who accessed what and whether it was allowed (append-only, high volume).';

CREATE TABLE backup_records (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  backup_scope        VARCHAR(16)   NOT NULL,
  environment         VARCHAR(16)   NOT NULL,
  storage_location_label VARCHAR(255) NOT NULL COMMENT 'Description only, e.g. "Mac external SSD /Backups/aibos". No credentials.',
  status              VARCHAR(16)   NOT NULL DEFAULT 'running',
  started_at          DATETIME      NOT NULL,
  completed_at        DATETIME      NULL,
  size_bytes          BIGINT UNSIGNED NULL,
  sha256              CHAR(64)      NULL,
  is_encrypted        TINYINT(1)    NOT NULL DEFAULT 0,
  restore_test_result VARCHAR(16)   NOT NULL DEFAULT 'not_tested',
  restore_tested_at   DATETIME      NULL,
  verified_by_user_id BIGINT UNSIGNED NULL,
  retention_until     DATE          NULL,
  notes               VARCHAR(1000) NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_backup_records_env (environment, started_at),
  KEY ix_backup_records_status (status),
  KEY ix_backup_records_verifier (verified_by_user_id),
  CONSTRAINT chk_backup_records_scope CHECK (backup_scope IN ('database','files','full','config')),
  CONSTRAINT chk_backup_records_env CHECK (environment IN ('local','staging','production','hostinger')),
  CONSTRAINT chk_backup_records_status CHECK (status IN ('running','succeeded','failed','verified','expired')),
  CONSTRAINT chk_backup_records_restore CHECK (restore_test_result IN ('not_tested','passed','failed')),
  CONSTRAINT chk_backup_records_verified CHECK (status <> 'verified' OR (restore_test_result = 'passed' AND verified_by_user_id IS NOT NULL)),
  CONSTRAINT fk_backup_records_verifier FOREIGN KEY (verified_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Evidence that backups ran and were restore-tested (required before production changes).';

CREATE TABLE kill_switches (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scope_type          VARCHAR(16)   NOT NULL,
  business_id         BIGINT UNSIGNED NULL,
  agent_id            BIGINT UNSIGNED NULL,
  ai_provider_id      BIGINT UNSIGNED NULL,
  integration_connection_id BIGINT UNSIGNED NULL,
  is_engaged          TINYINT(1)    NOT NULL DEFAULT 0,
  reason              VARCHAR(1000) NULL,
  engaged_by_user_id  BIGINT UNSIGNED NULL,
  engaged_at          DATETIME      NULL,
  released_by_user_id BIGINT UNSIGNED NULL,
  released_at         DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_kill_switches_scope (scope_type, is_engaged),
  KEY ix_kill_switches_business (business_id),
  KEY ix_kill_switches_agent (agent_id),
  KEY ix_kill_switches_provider (ai_provider_id),
  KEY ix_kill_switches_integration (integration_connection_id),
  KEY ix_kill_switches_engaged_by (engaged_by_user_id),
  KEY ix_kill_switches_released_by (released_by_user_id),
  CONSTRAINT chk_kill_switches_scope CHECK (scope_type IN ('all_agents','business','agent','provider','integrations','read_only')),
  CONSTRAINT chk_kill_switches_target CHECK (
       (scope_type IN ('all_agents','integrations','read_only') AND business_id IS NULL AND agent_id IS NULL AND ai_provider_id IS NULL)
    OR (scope_type = 'business' AND business_id IS NOT NULL)
    OR (scope_type = 'agent'    AND agent_id IS NOT NULL)
    OR (scope_type = 'provider' AND ai_provider_id IS NOT NULL)),
  CONSTRAINT chk_kill_switches_engaged CHECK (is_engaged = 0 OR (engaged_by_user_id IS NOT NULL AND engaged_at IS NOT NULL)),
  CONSTRAINT fk_kill_switches_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_kill_switches_agent FOREIGN KEY (agent_id) REFERENCES agents (id),
  CONSTRAINT fk_kill_switches_provider FOREIGN KEY (ai_provider_id) REFERENCES ai_providers (id),
  CONSTRAINT fk_kill_switches_integration FOREIGN KEY (integration_connection_id) REFERENCES integration_connections (id),
  CONSTRAINT fk_kill_switches_engaged_by FOREIGN KEY (engaged_by_user_id) REFERENCES users (id),
  CONSTRAINT fk_kill_switches_released_by FOREIGN KEY (released_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='The six global kill switches from spec section 11, flippable from the dashboard.';

CREATE TABLE system_settings (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  setting_key         VARCHAR(128)  NOT NULL,
  setting_value       JSON          NULL COMMENT 'Non-secret values only; secrets go through secret_references',
  value_type          VARCHAR(8)    NOT NULL DEFAULT 'string',
  description         VARCHAR(500)  NULL,
  requires_approval   TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Security configuration changes need approval',
  updated_by_user_id  BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_system_settings_key (setting_key),
  KEY ix_system_settings_user (updated_by_user_id),
  CONSTRAINT chk_system_settings_type CHECK (value_type IN ('string','number','boolean','json')),
  CONSTRAINT fk_system_settings_user FOREIGN KEY (updated_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Platform-wide configuration (report times, defaults). Never secrets.';

CREATE TABLE audit_logs (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  occurred_at         DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actor_type          VARCHAR(8)    NOT NULL,
  actor_user_id       BIGINT UNSIGNED NULL,
  actor_agent_id      BIGINT UNSIGNED NULL,
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL for platform-level actions',
  action              VARCHAR(100)  NOT NULL COMMENT 'e.g. business.stage_changed, approval.approved',
  entity_type         VARCHAR(64)   NOT NULL,
  entity_id           BIGINT UNSIGNED NULL,
  before_data         JSON          NULL COMMENT 'Redacted snapshot',
  after_data          JSON          NULL COMMENT 'Redacted snapshot',
  approval_id         BIGINT UNSIGNED NULL,
  request_id          VARCHAR(64)   NULL,
  ip_address          VARBINARY(16) NULL,
  prev_row_sha256     CHAR(64)      NULL COMMENT 'Hash chain: makes silent edits detectable',
  row_sha256          CHAR(64)      NULL,
  PRIMARY KEY (id),
  KEY ix_audit_logs_business (business_id, occurred_at),
  KEY ix_audit_logs_entity (entity_type, entity_id),
  KEY ix_audit_logs_user (actor_user_id, occurred_at),
  KEY ix_audit_logs_agent (actor_agent_id, occurred_at),
  KEY ix_audit_logs_action (action, occurred_at),
  KEY ix_audit_logs_approval (approval_id),
  CONSTRAINT chk_audit_logs_actor CHECK (actor_type IN ('user','agent','system')),
  CONSTRAINT fk_audit_logs_user FOREIGN KEY (actor_user_id) REFERENCES users (id),
  CONSTRAINT fk_audit_logs_agent FOREIGN KEY (actor_agent_id) REFERENCES agents (id),
  CONSTRAINT fk_audit_logs_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_audit_logs_approval FOREIGN KEY (approval_id) REFERENCES approvals (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Append-only record of every important change, by whom (human or agent) and when.';

-- =====================================================================
-- 11. REPORTING
-- =====================================================================

CREATE TABLE reports (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = portfolio-wide report',
  report_type         VARCHAR(20)   NOT NULL,
  title               VARCHAR(255)  NOT NULL,
  period_start        DATETIME      NULL,
  period_end          DATETIME      NULL,
  status              VARCHAR(16)   NOT NULL DEFAULT 'draft',
  content             JSON          NULL,
  content_markdown    MEDIUMTEXT    NULL,
  contains_sample_data TINYINT(1)   NOT NULL DEFAULT 0,
  classification_summary JSON       NULL COMMENT 'Counts of actual/estimate/forecast/sample figures used',
  document_id         BIGINT UNSIGNED NULL,
  generated_at        DATETIME      NULL,
  generated_by_agent_id BIGINT UNSIGNED NULL,
  generated_by_task_id BIGINT UNSIGNED NULL,
  approved_by_user_id BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_reports_type (report_type, generated_at),
  KEY ix_reports_business (business_id, generated_at),
  KEY ix_reports_agent (generated_by_agent_id),
  KEY ix_reports_task (generated_by_task_id),
  KEY ix_reports_document (document_id),
  KEY ix_reports_approver (approved_by_user_id),
  CONSTRAINT chk_reports_type CHECK (report_type IN ('morning','evening','critical_alert','weekly','monthly','business_review','custom')),
  CONSTRAINT chk_reports_status CHECK (status IN ('draft','generated','approved','delivered','failed')),
  CONSTRAINT fk_reports_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_reports_document FOREIGN KEY (document_id) REFERENCES documents (id),
  CONSTRAINT fk_reports_agent FOREIGN KEY (generated_by_agent_id) REFERENCES agents (id),
  CONSTRAINT fk_reports_task FOREIGN KEY (generated_by_task_id) REFERENCES tasks (id),
  CONSTRAINT fk_reports_approver FOREIGN KEY (approved_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Generated reports (morning 07:00 IST, evening 20:00 IST, alerts, reviews).';

CREATE TABLE report_schedules (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name                VARCHAR(120)  NOT NULL,
  report_type         VARCHAR(20)   NOT NULL,
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = portfolio-wide',
  channel             VARCHAR(16)   NOT NULL DEFAULT 'dashboard',
  local_time          TIME          NULL COMMENT 'Wall-clock time in schedule timezone, e.g. 07:00:00',
  cron_expression     VARCHAR(64)   NULL COMMENT 'Alternative to local_time; evaluated in timezone',
  timezone            VARCHAR(64)   NOT NULL DEFAULT 'Asia/Kolkata',
  recipient_user_id   BIGINT UNSIGNED NULL,
  integration_connection_id BIGINT UNSIGNED NULL COMMENT 'Required for email/whatsapp channels',
  is_active           TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Off until founder enables',
  last_run_at         DATETIME      NULL,
  next_run_at         DATETIME      NULL COMMENT 'UTC',
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_report_schedules_name (name),
  KEY ix_report_schedules_due (is_active, next_run_at),
  KEY ix_report_schedules_business (business_id),
  KEY ix_report_schedules_recipient (recipient_user_id),
  KEY ix_report_schedules_integration (integration_connection_id),
  CONSTRAINT chk_report_schedules_type CHECK (report_type IN ('morning','evening','critical_alert','weekly','monthly','business_review','custom')),
  CONSTRAINT chk_report_schedules_channel CHECK (channel IN ('dashboard','email','whatsapp')),
  CONSTRAINT chk_report_schedules_when CHECK (local_time IS NOT NULL OR cron_expression IS NOT NULL OR report_type = 'critical_alert'),
  CONSTRAINT chk_report_schedules_ext CHECK (channel = 'dashboard' OR integration_connection_id IS NOT NULL),
  CONSTRAINT fk_report_schedules_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_report_schedules_recipient FOREIGN KEY (recipient_user_id) REFERENCES users (id),
  CONSTRAINT fk_report_schedules_integration FOREIGN KEY (integration_connection_id) REFERENCES integration_connections (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='When each report runs and through which channel (one row per channel).';

CREATE TABLE report_delivery_logs (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id           BIGINT UNSIGNED NOT NULL,
  report_schedule_id  BIGINT UNSIGNED NULL,
  channel             VARCHAR(16)   NOT NULL,
  integration_connection_id BIGINT UNSIGNED NULL,
  recipient_label     VARCHAR(255)  NULL COMMENT 'Masked, e.g. "founder@****.com" / "+91 ******1234"',
  status              VARCHAR(24)   NOT NULL DEFAULT 'queued',
  attempted_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  delivered_at        DATETIME      NULL,
  provider_message_id VARCHAR(128)  NULL,
  error_message       VARCHAR(1000) NULL,
  PRIMARY KEY (id),
  KEY ix_report_delivery_logs_report (report_id),
  KEY ix_report_delivery_logs_schedule (report_schedule_id),
  KEY ix_report_delivery_logs_status (status, attempted_at),
  KEY ix_report_delivery_logs_integration (integration_connection_id),
  CONSTRAINT chk_report_delivery_logs_channel CHECK (channel IN ('dashboard','email','whatsapp')),
  CONSTRAINT chk_report_delivery_logs_status CHECK (status IN ('queued','blocked_not_approved','sent','delivered','failed','skipped')),
  CONSTRAINT fk_report_delivery_logs_report FOREIGN KEY (report_id) REFERENCES reports (id),
  CONSTRAINT fk_report_delivery_logs_schedule FOREIGN KEY (report_schedule_id) REFERENCES report_schedules (id),
  CONSTRAINT fk_report_delivery_logs_integration FOREIGN KEY (integration_connection_id) REFERENCES integration_connections (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Proof of each report delivery attempt (or why it was blocked).';

CREATE TABLE dashboard_metrics (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id         BIGINT UNSIGNED NULL COMMENT 'NULL = portfolio aggregate',
  scope_business_key  BIGINT UNSIGNED AS (COALESCE(business_id, 0)) STORED,
  metric_key          VARCHAR(100)  NOT NULL COMMENT 'e.g. revenue_total, tasks_failed, agents_online',
  granularity         VARCHAR(16)   NOT NULL,
  period_start        DATETIME      NOT NULL COMMENT 'UTC',
  period_end          DATETIME      NOT NULL COMMENT 'UTC',
  value_numeric       DECIMAL(20,4) NOT NULL,
  unit                VARCHAR(12)   NOT NULL,
  currency_code       CHAR(3)       NULL,
  data_classification VARCHAR(10)   NOT NULL,
  source              VARCHAR(100)  NULL COMMENT 'Which table/job produced the number',
  computed_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  computed_by_task_id BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dashboard_metrics (scope_business_key, metric_key, granularity, period_start, data_classification),
  KEY ix_dashboard_metrics_lookup (metric_key, period_start),
  KEY ix_dashboard_metrics_business (business_id, period_start),
  KEY ix_dashboard_metrics_task (computed_by_task_id),
  KEY ix_dashboard_metrics_currency (currency_code),
  CONSTRAINT chk_dashboard_metrics_gran CHECK (granularity IN ('point_in_time','hour','day','week','month','quarter','year')),
  CONSTRAINT chk_dashboard_metrics_unit CHECK (unit IN ('count','currency','percent','tokens','ms','score','ratio')),
  CONSTRAINT chk_dashboard_metrics_class CHECK (data_classification IN ('actual','estimate','forecast','sample')),
  CONSTRAINT chk_dashboard_metrics_cur CHECK (unit <> 'currency' OR currency_code IS NOT NULL),
  CONSTRAINT chk_dashboard_metrics_period CHECK (period_end >= period_start),
  CONSTRAINT fk_dashboard_metrics_business FOREIGN KEY (business_id) REFERENCES businesses (id),
  CONSTRAINT fk_dashboard_metrics_currency FOREIGN KEY (currency_code) REFERENCES currencies (code),
  CONSTRAINT fk_dashboard_metrics_task FOREIGN KEY (computed_by_task_id) REFERENCES tasks (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Pre-computed dashboard numbers, each labelled actual / estimate / forecast / sample.';

-- =====================================================================
-- 12. DEFERRED FOREIGN KEYS (circular references resolved after all tables exist)
-- =====================================================================

ALTER TABLE users
  ADD KEY ix_users_mfa_secret (mfa_secret_reference_id),
  ADD CONSTRAINT fk_users_mfa_secret FOREIGN KEY (mfa_secret_reference_id) REFERENCES secret_references (id);

ALTER TABLE user_roles
  ADD KEY ix_user_roles_approval (approval_id),
  ADD CONSTRAINT fk_user_roles_approval FOREIGN KEY (approval_id) REFERENCES approvals (id);

ALTER TABLE agent_permissions
  ADD KEY ix_agent_permissions_approval (approval_id),
  ADD CONSTRAINT fk_agent_permissions_approval FOREIGN KEY (approval_id) REFERENCES approvals (id);

ALTER TABLE ai_providers
  ADD KEY ix_ai_providers_billing_approval (billing_approval_id),
  ADD CONSTRAINT fk_ai_providers_billing_approval FOREIGN KEY (billing_approval_id) REFERENCES approvals (id);

ALTER TABLE tasks
  ADD KEY ix_tasks_approval (approval_id),
  ADD CONSTRAINT fk_tasks_approval FOREIGN KEY (approval_id) REFERENCES approvals (id);

-- =====================================================================
-- 13. GENERIC REFERENCE DATA (not business data; safe in every environment)
-- =====================================================================

INSERT INTO currencies (code, name, minor_units) VALUES
  ('INR', 'Indian Rupee', 2),
  ('USD', 'US Dollar', 2);

INSERT INTO business_stages (code, name, sort_order, is_terminal) VALUES
  ('idea','Idea',1,0), ('research','Research',2,0), ('validation','Validation',3,0),
  ('planning','Planning',4,0), ('development','Development',5,0), ('testing','Testing',6,0),
  ('launch','Launch',7,0), ('operating','Operating',8,0), ('scaling','Scaling',9,0),
  ('paused','Paused',10,0), ('closed','Closed',11,1);

INSERT INTO business_statuses (code, name, sort_order, counts_as_active) VALUES
  ('proposed','Proposed (not launched)',1,0),
  ('approved','Approved to proceed',2,0),
  ('active','Active',3,1),
  ('paused','Paused',4,0),
  ('closed','Closed',5,0);

INSERT INTO task_statuses (code, name, sort_order, is_terminal) VALUES
  ('created','Created',1,0), ('queued','Queued',2,0), ('assigned','Assigned',3,0),
  ('running','Running',4,0), ('waiting_for_approval','Waiting for approval',5,0),
  ('retrying','Retrying',6,0), ('completed','Completed',7,1), ('failed','Failed',8,1),
  ('cancelled','Cancelled',9,1);

INSERT INTO departments (code, name) VALUES
  ('executive','Executive'), ('market_research','Market Research'),
  ('business_development','Business Development'), ('product_management','Product Management'),
  ('marketing','Marketing'), ('sales','Sales'), ('customer_support','Customer Support'),
  ('finance','Finance'), ('operations','Operations'), ('software_engineering','Software Engineering'),
  ('quality_assurance','Quality Assurance'), ('security','Security'), ('analytics','Analytics'),
  ('reporting','Reporting');

INSERT INTO roles (code, name, description, is_system) VALUES
  ('founder','Founder','Full authority; the only role that can approve restricted actions initially.',1),
  ('portfolio_viewer','Portfolio viewer','Read-only aggregate view across businesses; no customer personal data.',1),
  ('business_operator','Business operator','Works inside the businesses granted in user_business_access.',1),
  ('auditor','Auditor','Read-only access to audit, access and security logs.',1);
