BEGIN;

CREATE OR REPLACE FUNCTION bizcebu_deck_size(p_providers text[])
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce((
    SELECT substring(provider FROM 8)::integer FROM unnest(p_providers) WITH ORDINALITY AS p(provider, position)
    WHERE provider ~ '^__deck:(32|64|128|256)$' ORDER BY position LIMIT 1
  ), 64);
$$;

CREATE OR REPLACE FUNCTION bizcebu_round_deck(p_room rooms)
RETURNS bigint[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN cardinality(p_room.ordered_deck_ids) <= bizcebu_deck_size(p_room.selected_providers)
    THEN p_room.ordered_deck_ids
    ELSE ARRAY(
      SELECT id FROM unnest(p_room.ordered_deck_ids) AS d(id)
      ORDER BY sha256(convert_to(p_room.id::text || ':' || p_room.current_round || ':' || id, 'UTF8')), id
      LIMIT bizcebu_deck_size(p_room.selected_providers)
    )
  END;
$$;

CREATE OR REPLACE FUNCTION bizcebu_build_deck(p_room rooms, p_previous_first bigint)
RETURNS bigint[] LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH candidates AS (
    SELECT c.id,
      EXISTS (
        SELECT FROM matches m WHERE m.media_id = c.id AND (
          (m.room_id = p_room.id AND m.round_number < p_room.current_round)
          OR m.pair_space_id = coalesce(p_room.invited_space_id, p_room.pair_space_id)
        )
      ) AS matched,
      encode(sha256(convert_to(p_room.id::text || ':' || p_room.current_round || ':' || c.id, 'UTF8')), 'hex') AS hash,
      CASE WHEN c.vote_average >= 7.4 THEN 55 WHEN c.vote_average >= 6.6 THEN 80 ELSE 115 END AS weight
    FROM tr_media_catalog c
    WHERE (p_room.media_format = 'both' OR p_room.media_format = c.media_type)
      AND c.tr_flatrate_providers && p_room.selected_providers
      AND (p_room.selected_mood IS NULL OR p_room.selected_mood = ANY(c.mood_tags))
      AND (NOT p_room.prefer_short_runtime OR c.runtime_minutes < 100)
      AND NOT EXISTS (
        SELECT FROM guest_media_history h JOIN room_members rm USING (guest_id)
        WHERE rm.room_id = p_room.id AND h.media_id = c.id
      )
      AND NOT EXISTS (
        SELECT FROM matches m WHERE m.pair_space_id = coalesce(p_room.invited_space_id, p_room.pair_space_id)
          AND m.media_id = c.id AND m.is_watched_together
      )
  ), ranked AS (
    SELECT id, matched, row_number() OVER (
      ORDER BY matched, (('x' || left(hash, 8))::bit(32)::bigint + 1) * weight, hash COLLATE "C", id
    ) AS position
    FROM candidates
  ), opener AS (
    SELECT EXISTS (SELECT FROM ranked WHERE position = 1 AND id = p_previous_first)
      AND EXISTS (SELECT FROM ranked WHERE position = 2 AND NOT matched) AS rotate
  )
  SELECT ARRAY(
    SELECT id FROM ranked CROSS JOIN opener
    WHERE position <= bizcebu_deck_size(p_room.selected_providers)
    ORDER BY CASE WHEN rotate AND position <= 2 THEN 3 - position ELSE position END
  );
$$;

-- The caller holds the room row lock throughout this operation.
CREATE OR REPLACE FUNCTION bizcebu_apply_swipe(p_room rooms, p_guest_id uuid, p_round_number integer,
  p_media_id bigint, p_decision text, p_undo boolean)
RETURNS uuid LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE prior text; match_id uuid; votes integer;
BEGIN
  IF p_round_number IS DISTINCT FROM p_room.current_round THEN RAISE EXCEPTION 'old_round'; END IF;
  IF p_decision = 'watched' THEN
    PERFORM 1 FROM guest_profiles WHERE guest_id = p_guest_id FOR NO KEY UPDATE;
  END IF;
  SELECT decision INTO prior FROM swipes WHERE room_id = p_room.id AND round_number = p_room.current_round
    AND guest_id = p_guest_id AND media_id = p_media_id;
  IF prior IS NOT NULL AND prior <> p_decision THEN RAISE EXCEPTION 'vote_conflict'; END IF;
  IF p_undo THEN
    IF prior IS NULL THEN RETURN NULL; END IF;
    DELETE FROM swipes WHERE room_id = p_room.id AND round_number = p_room.current_round
      AND guest_id = p_guest_id AND media_id = p_media_id;
    DELETE FROM guest_media_history WHERE guest_id = p_guest_id AND media_id = p_media_id
      AND source_room_id = p_room.id AND source_round = p_room.current_round;
    DELETE FROM matches WHERE room_id = p_room.id AND round_number = p_room.current_round AND media_id = p_media_id;
    RETURN NULL;
  END IF;

  IF prior IS NULL THEN
    IF NOT coalesce(p_media_id = ANY(bizcebu_round_deck(p_room)), false)
      OR NOT EXISTS (SELECT FROM tr_media_catalog WHERE id = p_media_id)
      THEN RAISE EXCEPTION 'unavailable_card'; END IF;
    INSERT INTO swipes(room_id, round_number, guest_id, media_id, decision, swiped_at)
      VALUES(p_room.id, p_room.current_round, p_guest_id, p_media_id, p_decision, clock_timestamp());
    IF p_decision = 'watched' THEN
      INSERT INTO guest_media_history(guest_id, media_id, status, source_room_id, source_round)
        VALUES(p_guest_id, p_media_id, 'watched', p_room.id, p_room.current_round) ON CONFLICT DO NOTHING;
    ELSIF p_decision = 'like' AND NOT EXISTS (
      SELECT FROM matches WHERE room_id = p_room.id AND round_number = p_room.current_round
    ) THEN
      SELECT count(*) INTO votes FROM swipes WHERE room_id = p_room.id AND round_number = p_room.current_round
        AND media_id = p_media_id AND decision = 'like';
      IF votes >= p_room.match_threshold THEN
        INSERT INTO matches(room_id, pair_space_id, round_number, media_id, voter_count, total_members, matched_at)
          VALUES(p_room.id, p_room.pair_space_id, p_room.current_round, p_media_id, votes,
            (SELECT count(*) FROM room_members WHERE room_id = p_room.id), clock_timestamp());
      END IF;
    END IF;
  END IF;
  SELECT id INTO match_id FROM matches WHERE room_id = p_room.id AND round_number = p_room.current_round
    ORDER BY matched_at, id LIMIT 1;
  IF EXISTS (SELECT FROM matches WHERE id = match_id AND media_id = p_media_id) THEN RETURN match_id; END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION submit_swipe_rpc(p_room_id uuid, p_guest_id uuid, p_round_number integer,
  p_media_id bigint, p_decision text, p_undo boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE r rooms; result uuid;
BEGIN
  SELECT * INTO r FROM rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND OR r.expires_at <= now() THEN RAISE EXCEPTION 'room_missing'; END IF;
  IF NOT EXISTS (SELECT FROM room_members WHERE room_id = r.id AND guest_id = p_guest_id)
    THEN RAISE EXCEPTION 'members_only'; END IF;
  result := bizcebu_apply_swipe(r, p_guest_id, p_round_number, p_media_id, p_decision, p_undo);
  UPDATE rooms SET last_activity_at = clock_timestamp(), expires_at = clock_timestamp() + interval '90 days' WHERE id = r.id;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION room_command(p_guest uuid, p_action text, p_code text, p_body jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE r rooms; members uuid[]; label text; space uuid; role_name text;
  providers text[]; result uuid; v_max smallint; space_size smallint; member_count integer;
  deck bigint[]; deck_count integer; expected_round integer; winner bigint; op jsonb; hit uuid;
  hits uuid[] := '{}'; previous_first bigint;
BEGIN
  INSERT INTO guest_profiles(guest_id) VALUES(p_guest) ON CONFLICT DO NOTHING;
  IF p_action <> 'join' AND p_body ? 'selectedProviders' THEN
    providers := ARRAY(SELECT jsonb_array_elements_text(p_body->'selectedProviders'));
  END IF;
  IF p_action = 'read' THEN
    SELECT * INTO r FROM rooms WHERE code = p_code;
    IF NOT FOUND OR r.expires_at <= now() THEN RAISE EXCEPTION 'room_missing'; END IF;
    IF r.expires_at < now() + interval '89 days'
      AND EXISTS (SELECT FROM room_members WHERE room_id = r.id AND guest_id = p_guest) THEN
      UPDATE rooms SET expires_at = now() + interval '90 days'
        WHERE id = r.id AND expires_at < now() + interval '89 days';
    END IF;
    RETURN NULL;
  END IF;
  IF p_action NOT IN ('profile', 'patch', 'create') THEN
    SELECT * INTO r FROM rooms WHERE code = p_code FOR UPDATE;
    IF NOT FOUND OR r.expires_at <= now() THEN RAISE EXCEPTION 'room_missing'; END IF;
  END IF;
  IF p_action IN ('patch', 'create', 'join') THEN
    UPDATE guest_profiles SET nickname = coalesce(p_body->>'nickname', nickname),
      selected_providers = coalesce(providers, selected_providers),
      preferred_format = coalesce(p_body->>'preferredFormat', p_body->>'mediaFormat', preferred_format),
      prefer_short_runtime = coalesce((p_body->>'preferShortRuntime')::boolean, prefer_short_runtime),
      updated_at = now() WHERE guest_id = p_guest;
  END IF;
  IF p_action IN ('profile', 'patch') THEN RETURN NULL; END IF;

  IF p_action = 'create' THEN
    DELETE FROM rooms WHERE id IN (SELECT id FROM rooms WHERE expires_at <= now()
      ORDER BY expires_at LIMIT 32 FOR UPDATE SKIP LOCKED);
    space := (p_body->>'pairSpaceId')::uuid;
    v_max := least(6, greatest(2, coalesce((p_body->>'maxMembers')::smallint, 2)));
    IF space IS NOT NULL THEN
      SELECT least(6, greatest(2, cardinality(member_guest_ids))) INTO space_size
        FROM pair_spaces WHERE id = space AND member_guest_ids @> ARRAY[p_guest];
      IF NOT FOUND THEN RAISE EXCEPTION 'members_only'; END IF;
      IF (p_body->>'maxMembers')::smallint > space_size THEN RAISE EXCEPTION 'invalid_group_size'; END IF;
      v_max := space_size;
    END IF;
    INSERT INTO rooms(max_members, match_threshold, code, host_guest_id, invited_space_id, media_format,
      selected_providers, selected_mood, prefer_short_runtime)
      VALUES(v_max, v_max, p_code, p_guest, space, p_body->>'mediaFormat', providers,
        p_body->>'selectedMood', (p_body->>'preferShortRuntime')::boolean)
      RETURNING * INTO r;
    INSERT INTO room_members(room_id, guest_id, display_name, role)
      SELECT r.id, p_guest, coalesce(nullif(nickname, ''), 'Kurucu'), 'host' FROM guest_profiles WHERE guest_id = p_guest;
  ELSE
    SELECT role INTO role_name FROM room_members WHERE room_id = r.id AND guest_id = p_guest;
    IF p_action = 'join' THEN
      IF role_name IS NOT NULL THEN RETURN NULL; END IF;
      IF (SELECT count(*) FROM room_members WHERE room_id = r.id) >= r.max_members THEN RAISE EXCEPTION 'room_full'; END IF;
      IF r.invited_space_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM pair_spaces WHERE id = r.invited_space_id AND member_guest_ids @> ARRAY[p_guest]
      ) THEN RAISE EXCEPTION 'members_only'; END IF;
      INSERT INTO room_members(room_id, guest_id, display_name)
        SELECT r.id, p_guest, coalesce(nullif(nickname, ''), 'Konuk') FROM guest_profiles WHERE guest_id = p_guest;
    ELSIF role_name IS NULL THEN RAISE EXCEPTION 'members_only';
    ELSIF p_action = 'finalize' THEN
      IF role_name <> 'host' THEN RAISE EXCEPTION 'members_only'; END IF;
    ELSIF p_action = 'swipe' THEN
      IF p_body ? 'ops' THEN
        FOR op IN SELECT value FROM jsonb_array_elements(p_body->'ops') WITH ORDINALITY AS batch(value, position) ORDER BY position LOOP
          IF (op->>'roundNumber')::integer IS DISTINCT FROM r.current_round THEN
            RAISE EXCEPTION 'old_round' USING DETAIL = 'bizcebu_batch';
          END IF;
          hit := bizcebu_apply_swipe(r, p_guest, (op->>'roundNumber')::integer,
            (op->>'mediaId')::bigint, op->>'decision', (op->>'undo')::boolean);
          IF hit IS NOT NULL THEN hits := array_append(hits, hit); END IF;
        END LOOP;
        SELECT id INTO result FROM matches WHERE id = ANY(hits) ORDER BY matched_at, id LIMIT 1;
      ELSE
        result := bizcebu_apply_swipe(r, p_guest, (p_body->>'roundNumber')::integer,
          (p_body->>'mediaId')::bigint, p_body->>'decision', (p_body->>'undo')::boolean);
      END IF;
    ELSIF p_action = 'round' THEN
      expected_round := (p_body->>'expectedRound')::integer;
      IF expected_round > r.current_round THEN RAISE EXCEPTION 'old_round'; END IF;
      IF expected_round < r.current_round THEN RETURN NULL; END IF;

      deck := bizcebu_round_deck(r);
      previous_first := deck[1];
      SELECT count(*) INTO deck_count FROM tr_media_catalog WHERE id = ANY(deck);
      IF NOT (role_name = 'host' AND coalesce((p_body->>'force')::boolean, false))
        AND clock_timestamp() - r.last_activity_at <= interval '6 hours'
        AND NOT EXISTS (SELECT FROM matches WHERE room_id = r.id AND round_number = r.current_round)
        AND ((SELECT count(*) FROM room_members WHERE room_id = r.id) < r.max_members OR EXISTS (
          SELECT FROM room_members rm WHERE rm.room_id = r.id AND (
            SELECT count(DISTINCT card_id) FROM (
              SELECT s.media_id AS card_id FROM swipes s
                WHERE s.room_id = r.id AND s.round_number = r.current_round AND s.guest_id = rm.guest_id AND s.media_id = ANY(deck)
              UNION
              SELECT h.media_id AS card_id FROM guest_media_history h
                WHERE h.guest_id = rm.guest_id AND h.status = 'watched' AND h.media_id = ANY(deck)
            ) handled
          ) < deck_count
        )) THEN RAISE EXCEPTION 'round_in_progress'; END IF;
      IF r.current_round >= 32767 THEN RAISE EXCEPTION 'old_round'; END IF;
      UPDATE rooms SET current_round = current_round + 1, selected_providers = coalesce(providers, selected_providers),
        media_format = coalesce(p_body->>'mediaFormat', media_format),
        selected_mood = CASE WHEN p_body ? 'selectedMood' THEN p_body->>'selectedMood' ELSE selected_mood END,
        prefer_short_runtime = coalesce((p_body->>'preferShortRuntime')::boolean, prefer_short_runtime)
        WHERE id = r.id RETURNING * INTO r;
    ELSIF p_action = 'shortlist' THEN
      UPDATE matches SET is_shortlisted = coalesce((p_body->>'shortlisted')::boolean, NOT (p_body ? 'watchedTogether') OR is_shortlisted),
        is_watched_together = coalesce((p_body->>'watchedTogether')::boolean, is_watched_together)
        WHERE id = (p_body->>'matchId')::uuid AND (room_id = r.id OR pair_space_id = r.pair_space_id);
      IF NOT FOUND THEN RAISE EXCEPTION 'match_missing'; END IF;
    ELSE RAISE EXCEPTION 'unknown_action';
    END IF;
  END IF;

  IF p_action IN ('join', 'finalize') THEN
    SELECT array_agg(guest_id ORDER BY guest_id),
      string_agg(coalesce(display_name, CASE WHEN role = 'host' THEN 'Kurucu' ELSE 'Konuk' END),
        chr(31) ORDER BY role DESC, joined_at, guest_id)
      INTO members, label FROM room_members WHERE room_id = r.id;
    member_count := cardinality(members);
    IF p_action = 'finalize' THEN
      IF member_count < 2 THEN RAISE EXCEPTION 'need_two_members'; END IF;
      IF member_count >= r.max_members THEN RETURN NULL; END IF;
      UPDATE rooms SET max_members = member_count, match_threshold = member_count WHERE id = r.id RETURNING * INTO r;
    END IF;
    IF member_count = r.max_members THEN
      INSERT INTO pair_spaces(cohort_key, member_guest_ids, display_label, last_room_code)
        VALUES(CASE WHEN member_count > 2 THEN 'g:' || md5(array_to_string(members, ':'))
                    ELSE array_to_string(members, ':') END, members, label, p_code)
        ON CONFLICT (cohort_key) DO UPDATE SET last_room_code = p_code, total_sessions = pair_spaces.total_sessions + 1,
          last_active_at = clock_timestamp(), display_label = excluded.display_label RETURNING id INTO space;
      UPDATE rooms SET pair_space_id = space,
        invited_space_id = CASE WHEN p_action = 'finalize' THEN space ELSE invited_space_id END
        WHERE id = r.id RETURNING * INTO r;
    END IF;
    IF p_action = 'finalize' AND NOT EXISTS (
      SELECT FROM matches WHERE room_id = r.id AND round_number = r.current_round
    ) THEN
      SELECT s.media_id INTO winner FROM swipes s
        JOIN unnest(bizcebu_round_deck(r)) WITH ORDINALITY AS d(id, position) ON d.id = s.media_id
        WHERE s.room_id = r.id AND s.round_number = r.current_round AND s.decision = 'like' AND s.guest_id = ANY(members)
        GROUP BY s.media_id, d.position HAVING count(*) >= member_count
        ORDER BY max(s.swiped_at), d.position LIMIT 1;
      IF winner IS NOT NULL THEN
        INSERT INTO matches(room_id, pair_space_id, round_number, media_id, voter_count, total_members, matched_at)
          VALUES(r.id, r.pair_space_id, r.current_round, winner, member_count, member_count, clock_timestamp())
          RETURNING id INTO result;
      END IF;
    END IF;
  END IF;

  IF p_action IN ('create', 'round') THEN
    deck := bizcebu_build_deck(r, previous_first);
    IF cardinality(deck) = 0 THEN RAISE EXCEPTION 'empty_deck'; END IF;
    UPDATE rooms SET ordered_deck_ids = deck WHERE id = r.id;
  END IF;
  UPDATE rooms SET last_activity_at = clock_timestamp(), expires_at = clock_timestamp() + interval '90 days' WHERE id = r.id;
  UPDATE pair_spaces SET last_active_at = clock_timestamp(), last_room_code = p_code WHERE id = r.pair_space_id;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION bizcebu_request(p_guest uuid, p_action text, p_code text, p_body jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE r rooms; space pair_spaces; match_id uuid; deck bigint[];
BEGIN
  match_id := room_command(p_guest, p_action, p_code, p_body);
  SELECT * INTO r FROM rooms WHERE code = p_code;
  IF r.id IS NULL THEN
    SELECT * INTO space FROM pair_spaces WHERE member_guest_ids @> ARRAY[p_guest] ORDER BY last_active_at DESC LIMIT 1;
    IF NOT EXISTS (SELECT FROM rooms WHERE code = space.last_room_code AND expires_at > now()) THEN
      space.last_room_code := NULL;
    END IF;
  ELSE
    SELECT * INTO space FROM pair_spaces WHERE id = r.pair_space_id;
    deck := bizcebu_round_deck(r);
  END IF;
  RETURN jsonb_build_object(
    'matchId', match_id,
    'profiles', jsonb_build_array((SELECT to_jsonb(g) - 'passkey_public_key' - 'passkey_cred_id' FROM guest_profiles g WHERE guest_id = p_guest)),
    'rooms', CASE WHEN r.id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(r) END,
    'spaces', CASE WHEN space.id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(space) END,
    'members', ARRAY(
      SELECT to_jsonb(m) || CASE WHEN r.id IS NOT NULL THEN jsonb_build_object('handled_count', (
        SELECT count(DISTINCT card_id) FROM (
          SELECT s.media_id AS card_id FROM swipes s
            WHERE s.room_id = r.id AND s.round_number = r.current_round AND s.guest_id = m.guest_id AND s.media_id = ANY(deck)
          UNION
          SELECT h.media_id AS card_id FROM guest_media_history h
            WHERE h.guest_id = m.guest_id AND h.status = 'watched' AND h.media_id = ANY(deck)
        ) handled
      )) ELSE '{}'::jsonb END
      FROM room_members m WHERE room_id = r.id ORDER BY role DESC, joined_at, guest_id
    ),
    'history', ARRAY(SELECT to_jsonb(h) FROM guest_media_history h WHERE h.guest_id = p_guest AND h.status = 'watched' ORDER BY h.media_id),
    'swipes', ARRAY(SELECT to_jsonb(s) FROM swipes s WHERE room_id = r.id AND round_number = r.current_round ORDER BY swiped_at, guest_id, media_id),
    'matches', ARRAY(SELECT to_jsonb(m) FROM matches m WHERE room_id = r.id OR pair_space_id = space.id ORDER BY matched_at DESC, id),
    'catalogRows', ARRAY(SELECT to_jsonb(c) FROM tr_media_catalog c WHERE r.id IS NOT NULL AND
      (id = ANY(deck) OR id IN (SELECT media_id FROM matches WHERE room_id = r.id OR pair_space_id = space.id)))
  );
END $$;

REVOKE ALL ON FUNCTION bizcebu_deck_size(text[]), bizcebu_round_deck(rooms), bizcebu_build_deck(rooms, bigint),
  bizcebu_apply_swipe(rooms, uuid, integer, bigint, text, boolean), submit_swipe_rpc(uuid, uuid, integer, bigint, text, boolean),
  room_command(uuid, text, text, jsonb), bizcebu_request(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION bizcebu_deck_size(text[]), bizcebu_round_deck(rooms), bizcebu_build_deck(rooms, bigint),
  bizcebu_apply_swipe(rooms, uuid, integer, bigint, text, boolean), submit_swipe_rpc(uuid, uuid, integer, bigint, text, boolean),
  room_command(uuid, text, text, jsonb), bizcebu_request(uuid, text, text, jsonb) TO service_role;

COMMIT;
