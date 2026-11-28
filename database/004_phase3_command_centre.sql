-- 004_phase3_command_centre.sql
-- AI-BOS Phase 3 (Command Centre): what the task board and approval centre need on top of 001-003.
-- Contains NO business data, NO tasks and NO approvals. Optional demo data comes only from
-- `pnpm seed:sample` (clearly labelled SAMPLE) and is never run by the migration runner.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- ---------------------------------------------------------------------
-- 1. Tasks: a human owner and a data label.
--    owner_user_id : the person responsible for a task (founder initially). Agents are
--                    still assigned through assigned_agent_id (Phase 5).
--    data_label    : 'actual' for real records, 'sample' for demo records created by the
--                    optional sample script. Dashboards never add SAMPLE rows to ACTUAL counts.
-- ---------------------------------------------------------------------
ALTER TABLE tasks
  ADD COLUMN owner_user_id BIGINT UNSIGNED NULL COMMENT 'Responsible human (Phase 3 task board)' AFTER assigned_agent_id,
  ADD COLUMN data_label VARCHAR(8) NOT NULL DEFAULT 'actual' COMMENT 'actual | sample (demo only, never counted as actual)' AFTER priority,
  ADD KEY ix_tasks_owner (owner_user_id, status_id),
  ADD KEY ix_tasks_label (data_label),
  ADD CONSTRAINT chk_tasks_data_label CHECK (data_label IN ('actual','sample')),
  ADD CONSTRAINT fk_tasks_owner FOREIGN KEY (owner_user_id) REFERENCES users (id);

ALTER TABLE approvals
  ADD COLUMN data_label VARCHAR(8) NOT NULL DEFAULT 'actual' COMMENT 'actual | sample (demo only, never counted as actual)' AFTER status,
  ADD KEY ix_approvals_label (data_label),
  ADD CONSTRAINT chk_approvals_data_label CHECK (data_label IN ('actual','sample'));

-- ---------------------------------------------------------------------
-- 2. Permission codes used in Phase 3
-- ---------------------------------------------------------------------
INSERT INTO permissions (code, module, description, is_sensitive) VALUES
  ('task.read',     'tasks',     'View tasks of businesses the user has been granted access to', 0),
  ('task.manage',   'tasks',     'Create and edit tasks and change their status (founder only in Phase 3)', 1),
  ('approval.read', 'approvals', 'View approval requests of businesses the user has been granted access to', 0);

-- founder: all three
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
WHERE r.code = 'founder' AND p.code IN ('task.read','task.manage','approval.read');

-- portfolio_viewer and business_operator: read only (still limited to their granted businesses)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
WHERE r.code IN ('portfolio_viewer','business_operator') AND p.code IN ('task.read','approval.read');
