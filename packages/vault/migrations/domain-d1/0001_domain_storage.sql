CREATE TABLE domain_action_audit (
  tenant TEXT NOT NULL,
  request_id TEXT NOT NULL,
  record TEXT NOT NULL,
  completion TEXT,
  PRIMARY KEY (tenant, request_id)
);

CREATE TABLE page_progress (
  tenant TEXT NOT NULL,
  user_id TEXT NOT NULL,
  publication_artifact TEXT NOT NULL,
  publication_revision TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  marked_at TEXT NOT NULL,
  PRIMARY KEY (tenant, user_id, publication_artifact, publication_revision, unit_id)
);
