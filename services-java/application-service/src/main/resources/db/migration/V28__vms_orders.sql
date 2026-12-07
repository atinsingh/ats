-- IATS-247: requisitions from the VMS programs a firm supplies (Beeline, SAP Fieldglass, VectorVMS),
-- one row per requisition, linked to the Insyght job the firm works it under. The program's rules
-- (rate cap, submittal limit, due date) are checked before a submittal goes out.
CREATE TABLE vms_orders (
    id               UUID PRIMARY KEY,
    tenant_id        UUID          NOT NULL,
    vms              VARCHAR(20)   NOT NULL,
    program          VARCHAR(120)  NOT NULL,
    external_id      VARCHAR(80)   NOT NULL,
    job_id           UUID,
    title            VARCHAR(200)  NOT NULL,
    bill_rate_max    NUMERIC(10,2),
    positions        INTEGER,
    submittal_limit  INTEGER,
    due_at           TIMESTAMPTZ,
    status           VARCHAR(10)   NOT NULL DEFAULT 'OPEN',
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT uq_vms_orders_req UNIQUE (tenant_id, vms, program, external_id),
    CONSTRAINT chk_vms_orders_vms CHECK (vms IN ('BEELINE','FIELDGLASS','VECTORVMS')),
    CONSTRAINT chk_vms_orders_status CHECK (status IN ('OPEN','CLOSED')),
    CONSTRAINT chk_vms_orders_numbers CHECK (
        (bill_rate_max IS NULL OR bill_rate_max >= 0)
        AND (positions IS NULL OR positions > 0)
        AND (submittal_limit IS NULL OR submittal_limit > 0))
);
CREATE INDEX idx_vms_orders_job ON vms_orders (tenant_id, job_id) WHERE status = 'OPEN';
