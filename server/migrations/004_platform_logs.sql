-- What each platform administrator did. Kept apart from subscription_events, which the business can read:
-- a business is told that the platform changed something, not which administrator's username did it.
CREATE TABLE platform_logs(id TEXT PRIMARY KEY, admin_id TEXT, by_name TEXT NOT NULL, business_id TEXT REFERENCES businesses(id), event_id TEXT REFERENCES subscription_events(id),
  detail TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX ix_platform_logs ON platform_logs(at);
CREATE INDEX ix_platform_logs_event ON platform_logs(event_id);
