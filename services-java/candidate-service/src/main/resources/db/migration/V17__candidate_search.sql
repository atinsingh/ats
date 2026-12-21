-- One search row per person, so a search reads an index and not every resume. The database keeps it
-- up to date in the same transaction: a person who is erased leaves search at that moment.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Words are runs of letters, digits, + and #, the same rule the Fit score uses, so "java" never
-- finds "javascript" and "c++" is not "c". CandidateSearchIndex.words() in Java must match this.
CREATE FUNCTION search_words(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT replace(replace(btrim(regexp_replace(lower(coalesce(t, '')), '[^a-z0-9+#]+', ' ', 'g')), '+', 'plus'), '#', 'sharp')
$$;

-- Names typed without accents still find "José" and "Hélène".
CREATE FUNCTION search_fold(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT translate(lower(coalesce(t, '')), 'áàâäãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy')
$$;

CREATE TABLE candidate_search (
    candidate_profile_id UUID        PRIMARY KEY REFERENCES candidate_profiles (id) ON DELETE CASCADE,
    tenant_id            UUID        NOT NULL,
    updated_at           TIMESTAMPTZ NOT NULL,
    -- Name, email, headline and city, for finding a person.
    who                  TEXT        NOT NULL,
    readable             BOOLEAN     NOT NULL,
    -- Every word, plus marked words for firm (xfirm), place (xplace), years (xyears) and role (xr).
    -- They sit in one index so that combining fields stays fast, and each is one word ("New York" is
    -- xplacenewyork) because a phrase would make the database read every match.
    doc                  TSVECTOR    NOT NULL
);

CREATE FUNCTION candidate_search_row(p UUID) RETURNS SETOF candidate_search LANGUAGE sql STABLE AS $$
  SELECT c.id, c.tenant_id, c.updated_at,
         search_fold(concat_ws(' ', c.full_name, c.email, c.headline, c.location_city)),
         coalesce(f.parsed_text, '') <> '',
         to_tsvector('simple', concat_ws(' ',
           'xfirm' || replace(c.tenant_id::text, '-', ''),
           'xplace' || nullif(replace(search_words(c.location_city), ' ', ''), ''),
           'xplace' || nullif(replace(search_words(c.location_region), ' ', ''), ''),
           'xplace' || nullif(replace(search_words(c.location_country), ' ', ''), ''),
           (SELECT string_agg('xyears' || n, ' ') FROM generate_series(1, least(60, floor(f.years)::int)) n),
           nullif(regexp_replace(search_words(concat_ws(' ', c.headline, c.desired_role)), '([^ ]+)', 'xr\1', 'g'), ''),
           search_words(concat_ws(' ', c.headline, c.desired_role, c.summary, w.words)),
           search_words(f.skills),
           -- A tsvector holds at most 1 MB; no real resume is near this.
           search_words(left(f.parsed_text, 200000))))
    FROM candidate_profiles c
    LEFT JOIN LATERAL (
      SELECT string_agg(concat_ws(' ', x.title, array_to_string(x.skills, ' ')), ' ') AS words
        FROM candidate_work_experiences x WHERE x.candidate_profile_id = c.id) w ON true
    LEFT JOIN LATERAL (
      SELECT array_to_string(p.skills, ' ') AS skills, p.parsed_text, p.total_experience_years AS years
        FROM resumes r JOIN resume_parsed_fields p ON p.resume_id = r.id
       WHERE r.candidate_profile_id = c.id AND r.tenant_id = c.tenant_id
       ORDER BY p.parsed_at DESC NULLS LAST, r.received_at DESC NULLS LAST LIMIT 1) f ON true
   WHERE c.id = p AND c.tenant_id IS NOT NULL AND c.deleted_at IS NULL
$$;

CREATE FUNCTION refresh_candidate_search(p UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  -- Two changes to one person at once wait for each other, so the later one sees both.
  PERFORM 1 FROM candidate_profiles WHERE id = p FOR NO KEY UPDATE;
  INSERT INTO candidate_search SELECT * FROM candidate_search_row(p)
  ON CONFLICT (candidate_profile_id) DO UPDATE
     SET tenant_id = EXCLUDED.tenant_id, updated_at = EXCLUDED.updated_at, who = EXCLUDED.who,
         readable = EXCLUDED.readable, doc = EXCLUDED.doc;
  IF NOT FOUND THEN
    DELETE FROM candidate_search WHERE candidate_profile_id = p;
  END IF;
END $$;

CREATE FUNCTION candidate_search_changed() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'candidate_profiles' THEN
    PERFORM refresh_candidate_search(NEW.id);
  ELSE
    IF TG_OP <> 'INSERT' THEN PERFORM refresh_candidate_search(OLD.candidate_profile_id); END IF;
    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.candidate_profile_id IS DISTINCT FROM OLD.candidate_profile_id) THEN
      PERFORM refresh_candidate_search(NEW.candidate_profile_id);
    END IF;
  END IF;
  RETURN NULL;
END $$;

INSERT INTO candidate_search
SELECT s.* FROM candidate_profiles c CROSS JOIN LATERAL candidate_search_row(c.id) s
 WHERE c.tenant_id IS NOT NULL AND c.deleted_at IS NULL;

CREATE TRIGGER candidate_search_profile AFTER INSERT OR UPDATE ON candidate_profiles
    FOR EACH ROW EXECUTE FUNCTION candidate_search_changed();
CREATE TRIGGER candidate_search_parsed AFTER INSERT OR UPDATE OR DELETE ON resume_parsed_fields
    FOR EACH ROW EXECUTE FUNCTION candidate_search_changed();
CREATE TRIGGER candidate_search_work AFTER INSERT OR UPDATE OR DELETE ON candidate_work_experiences
    FOR EACH ROW EXECUTE FUNCTION candidate_search_changed();
CREATE TRIGGER candidate_search_resume AFTER DELETE OR UPDATE OF candidate_profile_id, tenant_id ON resumes
    FOR EACH ROW EXECUTE FUNCTION candidate_search_changed();

CREATE INDEX idx_candidate_search_doc    ON candidate_search USING gin (doc);
CREATE INDEX idx_candidate_search_who    ON candidate_search USING gin (who gin_trgm_ops);
CREATE INDEX idx_candidate_search_recent ON candidate_search (tenant_id, updated_at DESC) INCLUDE (readable);
-- Better guesses about which words are common, so the right index is picked.
ALTER TABLE candidate_search ALTER COLUMN doc SET STATISTICS 1000;

-- The Trust check for a shared phone number compared against every person in the firm.
CREATE INDEX idx_candidate_profiles_tenant_phone
    ON candidate_profiles (tenant_id, (right(regexp_replace(phone, '\D', '', 'g'), 10))) WHERE deleted_at IS NULL;
CREATE INDEX idx_candidate_profiles_tenant_newest ON candidate_profiles (tenant_id, created_at DESC) WHERE deleted_at IS NULL;
