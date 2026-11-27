-- 003_phase2_auth_permissions.sql
-- AI-BOS Phase 2: what login, MFA and permission checks need on top of 001/002.
-- Run after 001_initial_schema.sql and 002_seed_portfolio.sql (the migration runner does this in order).
-- Contains NO secrets and NO users. The founder account is created only by `pnpm create-founder`.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- ---------------------------------------------------------------------
-- 1. MFA storage
-- The TOTP seed is a secret. It is stored ENCRYPTED (AES-256-GCM). The encryption key
-- is NOT in the database: it lives in the MFA_ENCRYPTION_KEY environment variable,
-- recorded below as a secret reference (pointer only, never the value).
-- ---------------------------------------------------------------------
CREATE TABLE user_mfa_secrets (
  user_id             BIGINT UNSIGNED NOT NULL,
  method              VARCHAR(16)   NOT NULL DEFAULT 'totp',
  secret_ciphertext   VARCHAR(512)  NOT NULL COMMENT 'base64(iv|tag|ciphertext), AES-256-GCM with MFA_ENCRYPTION_KEY',
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmed_at        DATETIME      NULL,
  PRIMARY KEY (user_id),
  CONSTRAINT chk_user_mfa_secrets_method CHECK (method IN ('totp')),
  CONSTRAINT fk_user_mfa_secrets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Encrypted TOTP seeds. Plaintext seeds never touch the database.';

CREATE TABLE user_recovery_codes (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id             BIGINT UNSIGNED NOT NULL,
  code_sha256         CHAR(64)      NOT NULL COMMENT 'SHA-256 of a high-entropy one-time code; the code itself is shown once',
  used_at             DATETIME      NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_recovery_codes_hash (code_sha256),
  KEY ix_user_recovery_codes_user (user_id, used_at),
  CONSTRAINT fk_user_recovery_codes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO secret_references (name, secret_store, secret_locator, purpose, status)
VALUES ('MFA encryption key', 'env', 'MFA_ENCRYPTION_KEY', 'Encrypts TOTP seeds stored in user_mfa_secrets', 'active');

-- ---------------------------------------------------------------------
-- 2. Permission codes used in Phase 2 (module.resource.action)
-- approval.decide is HUMAN-ONLY: the application refuses it for agents and system
-- identities even if it were ever granted to them by mistake.
-- ---------------------------------------------------------------------
INSERT INTO permissions (code, module, description, is_sensitive) VALUES
  ('business.read',           'portfolio', 'View businesses the user has been granted access to', 0),
  ('business.update_status',  'portfolio', 'Change a business stage or status (founder only)', 1),
  ('audit.read',              'security',  'Read the audit log', 1),
  ('approval.decide',         'approvals', 'Approve or reject a request. Human-only (never agents).', 1),
  ('permission.change',       'security',  'Change roles, permissions or business access. Human-only.', 1);

-- founder: everything above
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
WHERE r.code = 'founder'
  AND p.code IN ('business.read','business.update_status','audit.read','approval.decide','permission.change');

-- portfolio_viewer and business_operator: read businesses they are granted (no status changes)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
WHERE r.code IN ('portfolio_viewer','business_operator') AND p.code = 'business.read';

-- auditor: read the audit log only
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
WHERE r.code = 'auditor' AND p.code = 'audit.read';
