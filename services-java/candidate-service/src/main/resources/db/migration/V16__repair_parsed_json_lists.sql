-- IATS-246: the resume.parsed listener stored nested values (trust_signals, work_history) as JSON
-- text instead of JSON, so the Trust checks never saw them. Turn those strings back into JSON.
UPDATE resume_parsed_fields
   SET structured = jsonb_set(structured, '{trust_signals}', (structured->>'trust_signals')::jsonb)
 WHERE jsonb_typeof(structured->'trust_signals') = 'string'
   AND left(btrim(structured->>'trust_signals'), 1) = '[';

UPDATE resume_parsed_fields
   SET structured = jsonb_set(structured, '{work_history}', (structured->>'work_history')::jsonb)
 WHERE jsonb_typeof(structured->'work_history') = 'string'
   AND left(btrim(structured->>'work_history'), 1) = '[';
