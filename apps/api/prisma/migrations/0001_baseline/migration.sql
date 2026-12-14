-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "handle" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "city" TEXT,
    "country" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "email" TEXT,
    "password_hash" TEXT,
    "last_login_at" DATETIME,
    "terms_accepted_at" DATETIME,
    "terms_version" TEXT,
    "avatar_key" TEXT,
    "interests" TEXT NOT NULL DEFAULT '[]',
    "writing_style" TEXT
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "revoked_at" DATETIME,
    "replaced_by_token_id" TEXT,
    "user_agent" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "idempotency_records" (
    "request_key" TEXT NOT NULL PRIMARY KEY,
    "payload_hash" TEXT NOT NULL,
    "result_ref" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'auth.register',
    "expires_at" DATETIME NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "relationships" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_a_id" TEXT NOT NULL,
    "user_b_id" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'ACQUAINTED',
    "letter_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "letters" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sender_id" TEXT,
    "recipient_id" TEXT,
    "letter_no" TEXT,
    "from_email" TEXT,
    "to_email" TEXT,
    "contact_email" TEXT,
    "from_account_email" TEXT,
    "signature" TEXT,
    "show_email" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT NOT NULL DEFAULT 'ACCOUNT',
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "content_html" TEXT,
    "content_text" TEXT,
    "content_chunk_count" INTEGER NOT NULL DEFAULT 0,
    "reply_to_id" TEXT,
    "root_letter_id" TEXT,
    "subject" TEXT,
    "content_md" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "envelope_type" TEXT,
    "eta_at" DATETIME,
    "eta_snapshot" TEXT,
    "delivery_rule_snapshot" TEXT,
    "recall_deadline_at" DATETIME,
    "sealed_at" DATETIME,
    "sent_at" DATETIME,
    "in_transit_at" DATETIME,
    "delivered_at" DATETIME,
    "opened_at" DATETIME,
    "replied_at" DATETIME,
    "recalled_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "deleted_at" DATETIME,
    CONSTRAINT "letters_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "letters_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "letter_versions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "letter_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "subject" TEXT,
    "content_md" TEXT NOT NULL,
    "envelope_type" TEXT,
    "reason" TEXT NOT NULL DEFAULT 'SEAL',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "letter_versions_letter_id_fkey" FOREIGN KEY ("letter_id") REFERENCES "letters" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "letter_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "letter_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actor_id" TEXT,
    "event_key" TEXT NOT NULL,
    "payload" TEXT,
    "occurred_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "letter_events_letter_id_fkey" FOREIGN KEY ("letter_id") REFERENCES "letters" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "letter_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "delivery_jobs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "letter_id" TEXT NOT NULL,
    "job_type" TEXT NOT NULL DEFAULT 'DELIVERY',
    "run_at" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "locked_at" DATETIME,
    "finished_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "delivery_jobs_letter_id_fkey" FOREIGN KEY ("letter_id") REFERENCES "letters" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "letter_content_chunks" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "letter_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "char_count" INTEGER NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "letter_content_chunks_letter_id_fkey" FOREIGN KEY ("letter_id") REFERENCES "letters" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "letter_attachments" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "letter_id" TEXT,
    "stored_name" TEXT NOT NULL,
    "original_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "letter_attachments_letter_id_fkey" FOREIGN KEY ("letter_id") REFERENCES "letters" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "read_receipts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "letter_id" TEXT NOT NULL,
    "reader_id" TEXT NOT NULL,
    "opened_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "read_receipts_letter_id_fkey" FOREIGN KEY ("letter_id") REFERENCES "letters" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "read_receipts_reader_id_fkey" FOREIGN KEY ("reader_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "users_handle_key" ON "users"("handle");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_expires_at_idx" ON "refresh_tokens"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "idempotency_records_expires_at_idx" ON "idempotency_records"("expires_at");

-- CreateIndex
CREATE INDEX "relationships_user_b_id_idx" ON "relationships"("user_b_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_relationship_pair" ON "relationships"("user_a_id", "user_b_id");

-- CreateIndex
CREATE UNIQUE INDEX "letters_letter_no_key" ON "letters"("letter_no");

-- CreateIndex
CREATE INDEX "letters_sender_id_status_updated_at_idx" ON "letters"("sender_id", "status", "updated_at");

-- CreateIndex
CREATE INDEX "letters_recipient_id_status_delivered_at_idx" ON "letters"("recipient_id", "status", "delivered_at");

-- CreateIndex
CREATE INDEX "letters_root_letter_id_idx" ON "letters"("root_letter_id");

-- CreateIndex
CREATE INDEX "letters_status_eta_at_idx" ON "letters"("status", "eta_at");

-- CreateIndex
CREATE INDEX "letters_from_email_created_at_idx" ON "letters"("from_email", "created_at");

-- CreateIndex
CREATE INDEX "letters_to_email_created_at_idx" ON "letters"("to_email", "created_at");

-- CreateIndex
CREATE INDEX "letter_versions_letter_id_created_at_idx" ON "letter_versions"("letter_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "uq_letter_version" ON "letter_versions"("letter_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "letter_events_event_key_key" ON "letter_events"("event_key");

-- CreateIndex
CREATE INDEX "letter_events_letter_id_occurred_at_idx" ON "letter_events"("letter_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_jobs_letter_id_key" ON "delivery_jobs"("letter_id");

-- CreateIndex
CREATE INDEX "delivery_jobs_status_run_at_idx" ON "delivery_jobs"("status", "run_at");

-- CreateIndex
CREATE INDEX "letter_content_chunks_letter_id_idx" ON "letter_content_chunks"("letter_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_letter_chunk" ON "letter_content_chunks"("letter_id", "seq", "kind");

-- CreateIndex
CREATE INDEX "letter_attachments_letter_id_idx" ON "letter_attachments"("letter_id");

-- CreateIndex
CREATE INDEX "read_receipts_reader_id_idx" ON "read_receipts"("reader_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_read_receipt" ON "read_receipts"("letter_id", "reader_id");

