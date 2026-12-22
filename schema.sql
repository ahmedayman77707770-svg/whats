-- مخطط قاعدة بيانات نظام ماستر واتساب (MySQL 8+)
-- يُنفَّذ مرة واحدة على قاعدة بياناتك. الجداول: users, contacts, conversations,
-- messages, media_files, templates, campaigns, campaign_recipients,
-- quick_replies, automation_rules, settings, webhook_logs, audit_logs

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  role ENUM('admin','supervisor','agent') NOT NULL DEFAULT 'agent',
  role_name VARCHAR(60) DEFAULT NULL,
  status ENUM('online','busy','offline') DEFAULT 'offline',
  color VARCHAR(9) DEFAULT '#00a884',
  round_robin TINYINT(1) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_users_role (role),
  KEY idx_users_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS contacts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  phone VARCHAR(20) NOT NULL,               -- E.164: +2010...
  name VARCHAR(160) DEFAULT NULL,
  tags JSON DEFAULT NULL,
  opt_in_status ENUM('opted_in','opted_out','unknown') DEFAULT 'unknown',
  last_interaction_at DATETIME DEFAULT NULL,
  notes TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_contacts_phone (phone),
  KEY idx_contacts_optin (opt_in_status),
  KEY idx_contacts_last (last_interaction_at),
  KEY idx_contacts_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS conversations (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  contact_id BIGINT NOT NULL,
  agent_id BIGINT DEFAULT NULL,
  status ENUM('open','unassigned','closed') DEFAULT 'unassigned',
  sla_status ENUM('ok','overdue','pending') DEFAULT 'pending',
  window_expires_at DATETIME DEFAULT NULL,  -- نهاية نافذة الـ 24 ساعة
  first_response_at DATETIME DEFAULT NULL,  -- وقت أول رد للموظف
  last_message_at DATETIME DEFAULT NULL,
  unread INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (contact_id) REFERENCES contacts(id),
  KEY idx_conv_status (status),
  KEY idx_conv_agent (agent_id),
  KEY idx_conv_window (window_expires_at),
  KEY idx_conv_sla (sla_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS messages (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  conversation_id BIGINT NOT NULL,
  direction ENUM('in','out') NOT NULL,
  type ENUM('text','image','video','document','audio','location','template') DEFAULT 'text',
  content TEXT NULL,
  media_url VARCHAR(600) DEFAULT NULL,
  status ENUM('pending','sent','delivered','read','failed') DEFAULT 'pending',
  fail_reason VARCHAR(300) DEFAULT NULL,
  meta_message_id VARCHAR(120) DEFAULT NULL,
  is_internal_note TINYINT(1) DEFAULT 0,    -- ملاحظة داخلية لا يراها العميل
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id),
  UNIQUE KEY uq_messages_meta (meta_message_id),
  KEY idx_msg_conv (conversation_id),
  KEY idx_msg_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS media_files (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(200) DEFAULT NULL,
  type VARCHAR(40) DEFAULT NULL,
  url VARCHAR(600) DEFAULT NULL,
  size_bytes BIGINT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS templates (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  wa_template_id VARCHAR(120) DEFAULT NULL,
  name VARCHAR(160) NOT NULL,
  category ENUM('MARKETING','UTILITY','AUTHENTICATION') DEFAULT 'UTILITY',
  language VARCHAR(20) DEFAULT 'ar',
  header_type ENUM('text','image','video','document') DEFAULT 'text',
  body TEXT NULL,
  footer VARCHAR(200) DEFAULT NULL,
  buttons JSON DEFAULT NULL,
  status ENUM('APPROVED','PENDING','REJECTED','Paused','Disabled') DEFAULT 'PENDING',
  reject_reason VARCHAR(300) DEFAULT NULL,
  variables INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_tpl_status (status),
  KEY idx_tpl_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS campaigns (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  template_id BIGINT DEFAULT NULL,
  segment_filter JSON DEFAULT NULL,
  status ENUM('draft','scheduled','running','paused','completed','cancelled','failed') DEFAULT 'draft',
  scheduled_at DATETIME DEFAULT NULL,
  msg_per_minute INT DEFAULT 60,
  auto_stop_fail_rate DECIMAL(5,4) DEFAULT 0.1500,
  created_by BIGINT DEFAULT NULL,
  recipients_count INT DEFAULT 0,
  sent_count INT DEFAULT 0,
  delivered_count INT DEFAULT 0,
  read_count INT DEFAULT 0,
  failed_count INT DEFAULT 0,
  replied_count INT DEFAULT 0,
  optout_count INT DEFAULT 0,
  clicks_count INT DEFAULT 0,
  estimated_cost DECIMAL(12,2) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_camp_status (status),
  KEY idx_camp_sched (scheduled_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS campaign_recipients (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  campaign_id BIGINT NOT NULL,
  contact_id BIGINT NOT NULL,
  status ENUM('pending','queued','sent','delivered','read','failed','replied','opted_out','skipped') DEFAULT 'pending',
  fail_reason VARCHAR(300) DEFAULT NULL,
  attempt_count INT DEFAULT 0,
  idempotency_key VARCHAR(64) DEFAULT NULL,
  sent_at DATETIME DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id),
  UNIQUE KEY uq_camp_recipient (campaign_id, contact_id),       -- منع تكرار الإرسال
  UNIQUE KEY uq_recip_idem (idempotency_key),                   -- منع التكرار عند إعادة التشغيل
  KEY idx_recip_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS quick_replies (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  shortcut VARCHAR(80) DEFAULT NULL,      -- تبدأ بـ "/"
  title VARCHAR(200) DEFAULT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS automation_rules (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('welcome','off_hours','keyword','optout') DEFAULT 'keyword',
  keyword VARCHAR(120) DEFAULT NULL,
  match_type ENUM('exact','partial') DEFAULT 'partial',
  reply TEXT NULL,
  buttons JSON DEFAULT NULL,
  forward_to BIGINT DEFAULT NULL,         -- تحويل لقسم/موظف
  active TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS settings (
  skey VARCHAR(80) NOT NULL PRIMARY KEY,
  svalue JSON NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS webhook_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  event VARCHAR(60) DEFAULT NULL,
  status ENUM('ok','error') DEFAULT 'ok',
  error_code VARCHAR(60) DEFAULT NULL,
  payload JSON DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_wh_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  actor_id BIGINT DEFAULT NULL,
  action VARCHAR(200) NOT NULL,
  detail JSON DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_time (created_at),
  KEY idx_audit_actor (actor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
