-- Demo removal can also clear demo items that a real school started using (only when the publisher names that school),
-- and the error names the blocking school's id so the app can offer that.
CREATE OR REPLACE FUNCTION demo_purge(p_table regclass, p_ids uuid[], p_demo_schools uuid[], p_depth int DEFAULT 0) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; child_ids uuid[]; has_id boolean; has_school boolean; real_school text;
BEGIN
  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN RETURN; END IF;
  IF p_depth > 25 THEN RAISE EXCEPTION 'Demo removal went too deep at %', p_table; END IF;
  -- Orders are money records: a real school's order is never removed with the demo data, even when asked.
  IF p_table IN ('orders'::regclass, 'order_lines'::regclass) THEN
    EXECUTE format('SELECT s.name FROM %s t JOIN schools s ON s.id = t.school_id WHERE t.id = ANY($1) AND NOT EXISTS (SELECT 1 FROM demo_records d WHERE d.kind = ''school'' AND d.ref_id = t.school_id) LIMIT 1', p_table)
      INTO real_school USING p_ids;
    IF real_school IS NOT NULL THEN RAISE EXCEPTION 'Demo data is in use by the real school "%": it has an order for a demo product. Cancel or delete that order first.', real_school; END IF;
  END IF;
  SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = p_table AND attname = 'school_id' AND NOT attisdropped) INTO has_school;
  IF has_school AND p_table <> 'schools'::regclass THEN
    EXECUTE format('SELECT s.id || ''|'' || s.name FROM %s t JOIN schools s ON s.id = t.school_id WHERE t.id = ANY($1) AND NOT (t.school_id = ANY($2)) LIMIT 1', p_table)
      INTO real_school USING p_ids, coalesce(p_demo_schools, '{}'::uuid[]);
    IF real_school IS NOT NULL THEN RAISE EXCEPTION 'Demo data is in use by the real school "%". Remove it there first (%).', substr(real_school, position('|' in real_school) + 1), p_table USING DETAIL = 'school:' || split_part(real_school, '|', 1); END IF;
  END IF;
  FOR r IN SELECT c.conrelid::regclass AS child, a.attname AS col
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.confrelid = p_table AND cardinality(c.conkey) = 1 AND c.confdeltype IN ('a', 'r', 'c')
  LOOP
    SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = r.child AND attname = 'id' AND NOT attisdropped) INTO has_id;
    IF has_id THEN
      EXECUTE format('SELECT array_agg(id) FROM %s WHERE %I = ANY($1)', r.child, r.col) INTO child_ids USING p_ids;
      PERFORM demo_purge(r.child, child_ids, p_demo_schools, p_depth + 1);
    ELSE
      SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = r.child AND attname = 'school_id' AND NOT attisdropped) INTO has_school;
      IF has_school THEN
        EXECUTE format('SELECT s.id || ''|'' || s.name FROM %s t JOIN schools s ON s.id = t.school_id WHERE t.%I = ANY($1) AND NOT (t.school_id = ANY($2)) LIMIT 1', r.child, r.col)
          INTO real_school USING p_ids, coalesce(p_demo_schools, '{}'::uuid[]);
        IF real_school IS NOT NULL THEN RAISE EXCEPTION 'Demo data is in use by the real school "%". Remove it there first (%).', substr(real_school, position('|' in real_school) + 1), r.child USING DETAIL = 'school:' || split_part(real_school, '|', 1); END IF;
      END IF;
      EXECUTE format('DELETE FROM %s WHERE %I = ANY($1)', r.child, r.col) USING p_ids;
    END IF;
  END LOOP;
  EXECUTE format('DELETE FROM %s WHERE id = ANY($1)', p_table) USING p_ids;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION demo_purge(regclass, uuid[], uuid[], int) FROM PUBLIC;--> statement-breakpoint

CREATE OR REPLACE FUNCTION remove_demo_data(p_publisher uuid, p_actor uuid, p_also uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_schools uuid[]; v_ok uuid[]; v_also uuid[]; v_ids uuid[]; v_counts jsonb := '{}'; k text; a uuid; v_keys text[] := '{}'; v_key text; v_name text;
BEGIN
  IF p_publisher IS DISTINCT FROM app_publisher() OR NOT app_is_staff() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  PERFORM set_config('app.purging_demo', 'on', true);
  SELECT coalesce(array_agg(ref_id), '{}') INTO v_schools FROM demo_records WHERE publisher_id = p_publisher AND kind = 'school';
  -- Real schools the publisher chose to clear: only rows there that depend on demo items are removed.
  SELECT coalesce(array_agg(id), '{}') INTO v_also FROM schools
    WHERE publisher_id = p_publisher AND id = ANY(coalesce(p_also, '{}'::uuid[])) AND NOT (id = ANY(v_schools));
  v_ok := v_schools || v_also;
  v_counts := jsonb_build_object('schools', cardinality(v_schools));
  PERFORM demo_purge('schools', v_schools, v_schools);
  DELETE FROM audit_logs WHERE school_id = ANY(v_schools);
  FOREACH k IN ARRAY ARRAY['game_activities', 'training_courses', 'products', 'book_packages'] LOOP
    SELECT coalesce(array_agg(ref_id), '{}') INTO v_ids FROM demo_records WHERE publisher_id = p_publisher AND kind = k;
    v_counts := v_counts || jsonb_build_object(k, cardinality(v_ids));
    PERFORM demo_purge(k::regclass, v_ids, v_ok);
  END LOOP;
  -- Files: removed only when nothing else uses them; their storage keys are returned so the app can delete the files.
  FOR a IN SELECT ref_id FROM demo_records WHERE publisher_id = p_publisher AND kind = 'digital_assets' LOOP
    BEGIN
      DELETE FROM digital_assets WHERE id = a RETURNING storage_key INTO v_key;
      IF v_key IS NOT NULL THEN v_keys := v_keys || v_key; END IF;
    EXCEPTION WHEN foreign_key_violation THEN NULL; -- still used by real content: keep it
    END;
  END LOOP;
  DELETE FROM demo_records WHERE publisher_id = p_publisher;
  FOREACH a IN ARRAY v_also LOOP
    SELECT name INTO v_name FROM schools WHERE id = a;
    INSERT INTO audit_logs (publisher_id, school_id, actor_user_id, action, entity_type, entity_id, summary)
      VALUES (p_publisher, a, p_actor, 'system.demo.remove', 'school', a, 'Removed the demo items ' || v_name || ' was using (licences, books…)');
  END LOOP;
  INSERT INTO audit_logs (publisher_id, actor_user_id, action, entity_type, summary)
    VALUES (p_publisher, p_actor, 'system.demo.remove', 'publisher', 'Removed the demo data');
  RETURN v_counts || jsonb_build_object('files', v_keys, 'alsoSchools', cardinality(v_also));
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION remove_demo_data(uuid, uuid, uuid[]) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION remove_demo_data(uuid, uuid, uuid[]) TO edubooks_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION remove_demo_data(p_publisher uuid, p_actor uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT remove_demo_data(p_publisher, p_actor, '{}'::uuid[]) $$;
