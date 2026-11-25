-- 002_seed_portfolio.sql
-- AI-BOS: seeds the 10 portfolio sectors, a placeholder parent company and the
-- 100 business units from spec section 6. All units are PROPOSED (not launched), stage IDEA.
-- No metrics are seeded: health_score stays NULL (NOT CONNECTED). Run after 001_initial_schema.sql.
-- Regulated units (extra controls): Healthcare (BUS-031..040) and Finance (BUS-041..050).
SET NAMES utf8mb4;
START TRANSACTION;

INSERT INTO portfolio_sectors (sector_number, name) VALUES
  (1, 'AI and Business Services'),
  (2, 'Agriculture'),
  (3, 'Education'),
  (4, 'Healthcare'),
  (5, 'Finance'),
  (6, 'Construction'),
  (7, 'Manufacturing and Robotics'),
  (8, 'Commerce and International Trade'),
  (9, 'Logistics'),
  (10, 'Developer Technology');

-- Placeholder only: legal name, CIN and GSTIN are UNKNOWN until the founder confirms them.
INSERT INTO parent_company (legal_name, display_name) VALUES ('UNKNOWN - to be confirmed by founder', 'AI-BOS Parent Company');

SET @pc := (SELECT id FROM parent_company LIMIT 1);
SET @stage_idea := (SELECT id FROM business_stages WHERE code = 'idea');
SET @status_proposed := (SELECT id FROM business_statuses WHERE code = 'proposed');

INSERT INTO businesses (parent_company_id, business_number, business_code, name, sector_id, stage_id, status_id, revenue_model, is_internal, is_regulated)
SELECT @pc, 1, 'BUS-001', 'AI-BOS Internal Operations', (SELECT id FROM portfolio_sectors WHERE sector_number = 1), @stage_idea, @status_proposed, 'internal', 1, 0
UNION ALL SELECT @pc, 2, 'BUS-002', 'AI Automation Agency', (SELECT id FROM portfolio_sectors WHERE sector_number = 1), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 3, 'BUS-003', 'Website Development Studio', (SELECT id FROM portfolio_sectors WHERE sector_number = 1), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 4, 'BUS-004', 'AI Lead Generation Service', (SELECT id FROM portfolio_sectors WHERE sector_number = 1), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 5, 'BUS-005', 'WhatsApp Business Automation', (SELECT id FROM portfolio_sectors WHERE sector_number = 1), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 6, 'BUS-006', 'CRM Implementation Service', (SELECT id FROM portfolio_sectors WHERE sector_number = 1), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 7, 'BUS-007', 'AI SEO and Content Studio', (SELECT id FROM portfolio_sectors WHERE sector_number = 1), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 8, 'BUS-008', 'Invoice and Document Automation', (SELECT id FROM portfolio_sectors WHERE sector_number = 1), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 9, 'BUS-009', 'Online Booking Solutions', (SELECT id FROM portfolio_sectors WHERE sector_number = 1), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 10, 'BUS-010', 'Business Intelligence Reports', (SELECT id FROM portfolio_sectors WHERE sector_number = 1), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 11, 'BUS-011', 'Agri Intelligence Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 2), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 12, 'BUS-012', 'AI Crop Advisory', (SELECT id FROM portfolio_sectors WHERE sector_number = 2), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 13, 'BUS-013', 'Crop Disease Identification Assistant', (SELECT id FROM portfolio_sectors WHERE sector_number = 2), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 14, 'BUS-014', 'Agricultural Market Price Intelligence', (SELECT id FROM portfolio_sectors WHERE sector_number = 2), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 15, 'BUS-015', 'Farm Management Software', (SELECT id FROM portfolio_sectors WHERE sector_number = 2), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 16, 'BUS-016', 'FPO Management Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 2), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 17, 'BUS-017', 'Farmer-Buyer Marketplace', (SELECT id FROM portfolio_sectors WHERE sector_number = 2), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 18, 'BUS-018', 'Agricultural Input Directory', (SELECT id FROM portfolio_sectors WHERE sector_number = 2), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 19, 'BUS-019', 'Harvest Logistics Coordination', (SELECT id FROM portfolio_sectors WHERE sector_number = 2), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 20, 'BUS-020', 'Agricultural Export Sourcing', (SELECT id FROM portfolio_sectors WHERE sector_number = 2), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 21, 'BUS-021', 'EduVara Global', (SELECT id FROM portfolio_sectors WHERE sector_number = 3), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 22, 'BUS-022', 'AI Personal Tutor', (SELECT id FROM portfolio_sectors WHERE sector_number = 3), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 23, 'BUS-023', 'AI Exam Preparation', (SELECT id FROM portfolio_sectors WHERE sector_number = 3), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 24, 'BUS-024', 'Question Paper Generator', (SELECT id FROM portfolio_sectors WHERE sector_number = 3), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 25, 'BUS-025', 'AI Lesson Planning', (SELECT id FROM portfolio_sectors WHERE sector_number = 3), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 26, 'BUS-026', 'School Management Software', (SELECT id FROM portfolio_sectors WHERE sector_number = 3), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 27, 'BUS-027', 'Coaching Institute CRM', (SELECT id FROM portfolio_sectors WHERE sector_number = 3), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 28, 'BUS-028', 'Online Skill Development', (SELECT id FROM portfolio_sectors WHERE sector_number = 3), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 29, 'BUS-029', 'AI Career Guidance', (SELECT id FROM portfolio_sectors WHERE sector_number = 3), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 30, 'BUS-030', 'Multilingual Learning', (SELECT id FROM portfolio_sectors WHERE sector_number = 3), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 31, 'BUS-031', 'HealthGrid Healthcare Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 4), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 32, 'BUS-032', 'Clinic Appointment System', (SELECT id FROM portfolio_sectors WHERE sector_number = 4), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 33, 'BUS-033', 'Patient Engagement Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 4), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 34, 'BUS-034', 'Hospital Enquiry CRM', (SELECT id FROM portfolio_sectors WHERE sector_number = 4), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 35, 'BUS-035', 'Medical Tourism Coordination', (SELECT id FROM portfolio_sectors WHERE sector_number = 4), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 36, 'BUS-036', 'Diagnostic Booking Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 4), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 37, 'BUS-037', 'Healthcare Provider Directory', (SELECT id FROM portfolio_sectors WHERE sector_number = 4), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 38, 'BUS-038', 'Patient Follow-up Automation', (SELECT id FROM portfolio_sectors WHERE sector_number = 4), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 39, 'BUS-039', 'Healthcare Administration Automation', (SELECT id FROM portfolio_sectors WHERE sector_number = 4), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 40, 'BUS-040', 'Hospital Analytics', (SELECT id FROM portfolio_sectors WHERE sector_number = 4), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 41, 'BUS-041', 'FinGrid Financial Intelligence', (SELECT id FROM portfolio_sectors WHERE sector_number = 5), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 42, 'BUS-042', 'AI Invoice Management', (SELECT id FROM portfolio_sectors WHERE sector_number = 5), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 43, 'BUS-043', 'Cash Flow Forecasting', (SELECT id FROM portfolio_sectors WHERE sector_number = 5), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 44, 'BUS-044', 'Expense Intelligence', (SELECT id FROM portfolio_sectors WHERE sector_number = 5), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 45, 'BUS-045', 'Receivables Management', (SELECT id FROM portfolio_sectors WHERE sector_number = 5), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 46, 'BUS-046', 'GST Document Organizer', (SELECT id FROM portfolio_sectors WHERE sector_number = 5), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 47, 'BUS-047', 'Vendor Payment Planning', (SELECT id FROM portfolio_sectors WHERE sector_number = 5), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 48, 'BUS-048', 'SME Financial Dashboard', (SELECT id FROM portfolio_sectors WHERE sector_number = 5), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 49, 'BUS-049', 'Business Credit Readiness Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 5), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 50, 'BUS-050', 'Financial Integration Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 5), @stage_idea, @status_proposed, 'undecided', 0, 1
UNION ALL SELECT @pc, 51, 'BUS-051', 'BuildGrid Construction OS', (SELECT id FROM portfolio_sectors WHERE sector_number = 6), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 52, 'BUS-052', 'AI BOQ and Estimation', (SELECT id FROM portfolio_sectors WHERE sector_number = 6), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 53, 'BUS-053', 'Construction Material Marketplace', (SELECT id FROM portfolio_sectors WHERE sector_number = 6), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 54, 'BUS-054', 'Contractor CRM', (SELECT id FROM portfolio_sectors WHERE sector_number = 6), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 55, 'BUS-055', 'Site Progress Management', (SELECT id FROM portfolio_sectors WHERE sector_number = 6), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 56, 'BUS-056', 'Construction Expense Tracker', (SELECT id FROM portfolio_sectors WHERE sector_number = 6), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 57, 'BUS-057', 'Equipment Rental Marketplace', (SELECT id FROM portfolio_sectors WHERE sector_number = 6), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 58, 'BUS-058', 'Construction Procurement Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 6), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 59, 'BUS-059', 'Construction Document Management', (SELECT id FROM portfolio_sectors WHERE sector_number = 6), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 60, 'BUS-060', 'Construction Analytics', (SELECT id FROM portfolio_sectors WHERE sector_number = 6), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 61, 'BUS-061', 'IndustryOS Manufacturing Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 7), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 62, 'BUS-062', 'Machine Maintenance Software', (SELECT id FROM portfolio_sectors WHERE sector_number = 7), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 63, 'BUS-063', 'Production Downtime Monitor', (SELECT id FROM portfolio_sectors WHERE sector_number = 7), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 64, 'BUS-064', 'AI Quality Inspection Workflow', (SELECT id FROM portfolio_sectors WHERE sector_number = 7), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 65, 'BUS-065', 'Factory Inventory Intelligence', (SELECT id FROM portfolio_sectors WHERE sector_number = 7), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 66, 'BUS-066', 'Production Scheduling', (SELECT id FROM portfolio_sectors WHERE sector_number = 7), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 67, 'BUS-067', 'Industrial Energy Monitor', (SELECT id FROM portfolio_sectors WHERE sector_number = 7), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 68, 'BUS-068', 'Supplier Quality Portal', (SELECT id FROM portfolio_sectors WHERE sector_number = 7), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 69, 'BUS-069', 'Factory Performance Dashboard', (SELECT id FROM portfolio_sectors WHERE sector_number = 7), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 70, 'BUS-070', 'Industrial IoT Integration', (SELECT id FROM portfolio_sectors WHERE sector_number = 7), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 71, 'BUS-071', 'TradeGrid B2B Commerce', (SELECT id FROM portfolio_sectors WHERE sector_number = 8), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 72, 'BUS-072', 'Niche B2B Marketplace', (SELECT id FROM portfolio_sectors WHERE sector_number = 8), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 73, 'BUS-073', 'Supplier Discovery Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 8), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 74, 'BUS-074', 'AI Product Catalogue Generator', (SELECT id FROM portfolio_sectors WHERE sector_number = 8), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 75, 'BUS-075', 'RFQ and Quotation Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 8), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 76, 'BUS-076', 'Distributor Management System', (SELECT id FROM portfolio_sectors WHERE sector_number = 8), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 77, 'BUS-077', 'Inventory Synchronization', (SELECT id FROM portfolio_sectors WHERE sector_number = 8), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 78, 'BUS-078', 'Export Documentation Assistant', (SELECT id FROM portfolio_sectors WHERE sector_number = 8), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 79, 'BUS-079', 'Product Data Enrichment', (SELECT id FROM portfolio_sectors WHERE sector_number = 8), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 80, 'BUS-080', 'Wholesale Store Builder', (SELECT id FROM portfolio_sectors WHERE sector_number = 8), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 81, 'BUS-081', 'LogiGrid Supply Chain Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 9), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 82, 'BUS-082', 'Fleet Management Software', (SELECT id FROM portfolio_sectors WHERE sector_number = 9), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 83, 'BUS-083', 'Shipment Tracking Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 9), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 84, 'BUS-084', 'Route Planning Software', (SELECT id FROM portfolio_sectors WHERE sector_number = 9), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 85, 'BUS-085', 'Warehouse Management', (SELECT id FROM portfolio_sectors WHERE sector_number = 9), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 86, 'BUS-086', 'Freight Procurement Marketplace', (SELECT id FROM portfolio_sectors WHERE sector_number = 9), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 87, 'BUS-087', 'Digital Delivery Proof', (SELECT id FROM portfolio_sectors WHERE sector_number = 9), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 88, 'BUS-088', 'Transport Billing Automation', (SELECT id FROM portfolio_sectors WHERE sector_number = 9), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 89, 'BUS-089', 'Cold Chain Monitoring Software', (SELECT id FROM portfolio_sectors WHERE sector_number = 9), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 90, 'BUS-090', 'Logistics Analytics', (SELECT id FROM portfolio_sectors WHERE sector_number = 9), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 91, 'BUS-091', 'DevGrid AI Engineering Platform', (SELECT id FROM portfolio_sectors WHERE sector_number = 10), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 92, 'BUS-092', 'AI Website Builder', (SELECT id FROM portfolio_sectors WHERE sector_number = 10), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 93, 'BUS-093', 'Automated Testing Assistant', (SELECT id FROM portfolio_sectors WHERE sector_number = 10), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 94, 'BUS-094', 'AI Bug Triage', (SELECT id FROM portfolio_sectors WHERE sector_number = 10), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 95, 'BUS-095', 'API Documentation Generator', (SELECT id FROM portfolio_sectors WHERE sector_number = 10), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 96, 'BUS-096', 'AI Code Review', (SELECT id FROM portfolio_sectors WHERE sector_number = 10), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 97, 'BUS-097', 'Deployment Monitoring', (SELECT id FROM portfolio_sectors WHERE sector_number = 10), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 98, 'BUS-098', 'Software Maintenance Agent', (SELECT id FROM portfolio_sectors WHERE sector_number = 10), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 99, 'BUS-099', 'Developer Integration Marketplace', (SELECT id FROM portfolio_sectors WHERE sector_number = 10), @stage_idea, @status_proposed, 'undecided', 0, 0
UNION ALL SELECT @pc, 100, 'BUS-100', 'AI Developer Workflow Automation', (SELECT id FROM portfolio_sectors WHERE sector_number = 10), @stage_idea, @status_proposed, 'undecided', 0, 0;

COMMIT;

-- Expected after load: 10 sectors, 1 parent company, 100 businesses (1 internal, 20 regulated).
