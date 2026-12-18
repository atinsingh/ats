-- IATS-259: the people at a client, and which of them gave each requisition (the client's
-- person in charge, "PIC"). Contacts are business contact details a client shares with the firm.
CREATE TABLE client_contacts (
    id                 UUID         PRIMARY KEY,
    tenant_id          UUID         NOT NULL,
    client_id          UUID         NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
    full_name          VARCHAR(160) NOT NULL,
    title              VARCHAR(160),
    email              VARCHAR(254),
    phone              VARCHAR(40),
    contact_role       VARCHAR(24)  NOT NULL DEFAULT 'HIRING_MANAGER',
    is_primary         BOOLEAN      NOT NULL DEFAULT false,
    active             BOOLEAN      NOT NULL DEFAULT true,
    last_contact_at    TIMESTAMPTZ,
    notes              TEXT,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_by_user_id UUID,
    updated_by_user_id UUID,
    CONSTRAINT chk_client_contact_role
        CHECK (contact_role IN ('HIRING_MANAGER','PROCUREMENT','HR','EXECUTIVE','MSP','OTHER')),
    CONSTRAINT chk_client_contact_name CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 160),
    CONSTRAINT chk_client_contact_notes CHECK (notes IS NULL OR char_length(notes) <= 2000)
);
CREATE INDEX idx_client_contacts_client ON client_contacts (tenant_id, client_id, lower(full_name));

-- One PIC per job order: the client contact who gave the requisition.
CREATE TABLE job_order_contacts (
    job_id          UUID        PRIMARY KEY,
    tenant_id       UUID        NOT NULL,
    contact_id      UUID        NOT NULL REFERENCES client_contacts (id) ON DELETE CASCADE,
    received_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    set_by_user_id  UUID
);
CREATE INDEX idx_job_order_contacts_contact ON job_order_contacts (tenant_id, contact_id);
