ALTER TABLE rooms ADD COLUMN IF NOT EXISTS max_members SMALLINT NOT NULL DEFAULT 2 CHECK (max_members BETWEEN 2 AND 6);
ALTER TABLE pair_spaces ALTER COLUMN display_label TYPE TEXT;

CREATE OR REPLACE FUNCTION room_command(p_guest uuid,p_action text,p_code text,p_body jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE r rooms; members uuid[]; label text; space uuid; role_name text;
  providers text[]; result uuid; v_max smallint; space_size smallint;
BEGIN
  INSERT INTO guest_profiles(guest_id) VALUES(p_guest) ON CONFLICT DO NOTHING;
  IF p_body ? 'selectedProviders' THEN
    providers := ARRAY(SELECT jsonb_array_elements_text(p_body->'selectedProviders'));
  END IF;
  IF p_action NOT IN ('profile','patch','create') THEN
    SELECT * INTO r FROM rooms WHERE code=p_code FOR UPDATE;
    IF NOT FOUND OR r.expires_at<=now() THEN RAISE EXCEPTION 'room_missing'; END IF;
  END IF;
  IF p_action IN ('patch','create','join') THEN
    UPDATE guest_profiles SET nickname=coalesce(p_body->>'nickname',nickname),
      selected_providers=coalesce(providers,selected_providers),
      preferred_format=coalesce(p_body->>'preferredFormat',p_body->>'mediaFormat',preferred_format),
      prefer_short_runtime=coalesce((p_body->>'preferShortRuntime')::boolean,prefer_short_runtime),
      updated_at=now() WHERE guest_id=p_guest;
  END IF;
  IF p_action IN ('profile','patch') THEN RETURN NULL; END IF;
  IF p_action='create' THEN
    DELETE FROM rooms WHERE id IN (SELECT id FROM rooms WHERE expires_at<=now()
      ORDER BY expires_at LIMIT 32 FOR UPDATE SKIP LOCKED);
    space := (p_body->>'pairSpaceId')::uuid;
    v_max := LEAST(6, GREATEST(2, COALESCE((p_body->>'maxMembers')::smallint, 2)));
    IF space IS NOT NULL THEN
      SELECT LEAST(6, GREATEST(2, array_length(member_guest_ids, 1))) INTO space_size
        FROM pair_spaces WHERE id=space AND member_guest_ids @> ARRAY[p_guest];
      IF NOT FOUND THEN RAISE EXCEPTION 'members_only'; END IF;
      IF (p_body ? 'maxMembers') AND (p_body->>'maxMembers')::smallint > space_size THEN
        RAISE EXCEPTION 'invalid_group_size';
      END IF;
      v_max := space_size;
    END IF;
    INSERT INTO rooms(max_members,match_threshold,code,host_guest_id,invited_space_id,media_format,selected_providers,selected_mood,prefer_short_runtime)
      VALUES(v_max,v_max,p_code,p_guest,space,p_body->>'mediaFormat',providers,p_body->>'selectedMood',(p_body->>'preferShortRuntime')::boolean)
      RETURNING * INTO r;
    INSERT INTO room_members(room_id,guest_id,display_name,role)
      SELECT r.id,p_guest,coalesce(nullif(nickname,''),'Kurucu'),'host' FROM guest_profiles WHERE guest_id=p_guest;
  ELSE
    SELECT role INTO role_name FROM room_members WHERE room_id=r.id AND guest_id=p_guest;
    IF p_action='read' THEN
      IF role_name IS NOT NULL THEN UPDATE rooms SET expires_at=now()+interval '90 days' WHERE id=r.id; END IF;
      RETURN NULL;
    ELSIF p_action='join' THEN
      IF role_name IS NOT NULL THEN RETURN NULL; END IF;
      IF (SELECT count(*) FROM room_members WHERE room_id=r.id) >= r.max_members THEN RAISE EXCEPTION 'room_full'; END IF;
      IF r.invited_space_id IS NOT NULL AND NOT EXISTS (SELECT FROM pair_spaces WHERE id=r.invited_space_id AND member_guest_ids @> ARRAY[p_guest])
        THEN RAISE EXCEPTION 'members_only'; END IF;
      INSERT INTO room_members(room_id,guest_id,display_name)
        SELECT r.id,p_guest,coalesce(nullif(nickname,''),'Konuk') FROM guest_profiles WHERE guest_id=p_guest;
      SELECT array_agg(guest_id ORDER BY guest_id),string_agg(display_name,chr(31) ORDER BY role DESC, joined_at ASC)
        INTO members,label FROM room_members WHERE room_id=r.id;
      IF array_length(members, 1) = r.max_members THEN
        INSERT INTO pair_spaces(cohort_key,member_guest_ids,display_label,last_room_code)
          VALUES(CASE WHEN array_length(members, 1) > 2 THEN 'g:' || md5(array_to_string(members, ':'))
                      ELSE array_to_string(members, ':') END,members,label,p_code)
          ON CONFLICT(cohort_key) DO UPDATE SET last_room_code=p_code,total_sessions=pair_spaces.total_sessions+1,
            last_active_at=now(),display_label=excluded.display_label RETURNING id INTO space;
        UPDATE rooms SET pair_space_id=space WHERE id=r.id RETURNING * INTO r;
      END IF;
    ELSIF role_name IS NULL THEN RAISE EXCEPTION 'members_only';
    ELSIF p_action='swipe' THEN
      result := submit_swipe_rpc(r.id,p_guest,(p_body->>'roundNumber')::integer,
        (p_body->>'mediaId')::bigint,p_body->>'decision',(p_body->>'undo')::boolean);
    ELSIF p_action='round' THEN
      IF p_body ? 'expectedRound' THEN
        IF (p_body->>'expectedRound')::integer > r.current_round THEN RAISE EXCEPTION 'old_round'; END IF;
        IF (p_body->>'expectedRound')::integer < r.current_round THEN RETURN NULL; END IF;
      ELSIF r.current_round > 1
        AND now() - r.last_activity_at < interval '3 seconds'
        AND NOT EXISTS (SELECT 1 FROM swipes WHERE room_id=r.id AND round_number=r.current_round)
        AND (providers IS NULL OR providers = r.selected_providers)
        AND (NOT (p_body ? 'mediaFormat') OR p_body->>'mediaFormat' = r.media_format)
        AND (NOT (p_body ? 'selectedMood') OR (p_body->>'selectedMood') IS NOT DISTINCT FROM r.selected_mood)
        AND (NOT (p_body ? 'preferShortRuntime') OR (p_body->>'preferShortRuntime')::boolean = r.prefer_short_runtime)
      THEN
        RETURN NULL;
      END IF;
      IF r.current_round >= 32767 THEN RAISE EXCEPTION 'old_round'; END IF;
      UPDATE rooms SET current_round=current_round+1, selected_providers=coalesce(providers,selected_providers),
        media_format=coalesce(p_body->>'mediaFormat',media_format),
        selected_mood=CASE WHEN p_body ? 'selectedMood' THEN p_body->>'selectedMood' ELSE selected_mood END,
        prefer_short_runtime=coalesce((p_body->>'preferShortRuntime')::boolean,prefer_short_runtime)
        WHERE id=r.id RETURNING * INTO r;
    ELSIF p_action='shortlist' THEN
      UPDATE matches SET is_shortlisted=coalesce((p_body->>'shortlisted')::boolean,NOT (p_body ? 'watchedTogether') OR is_shortlisted),
        is_watched_together=coalesce((p_body->>'watchedTogether')::boolean,is_watched_together)
        WHERE id=(p_body->>'matchId')::uuid AND (room_id=r.id OR pair_space_id=r.pair_space_id);
      IF NOT FOUND THEN RAISE EXCEPTION 'match_missing'; END IF;
    ELSE RAISE EXCEPTION 'unknown_action';
    END IF;
  END IF;
  IF p_action IN ('create','round') THEN
    UPDATE rooms SET ordered_deck_ids=ARRAY(SELECT c.id FROM tr_media_catalog c
      WHERE (r.media_format='both' OR r.media_format=c.media_type) AND c.tr_flatrate_providers && r.selected_providers
        AND (r.selected_mood IS NULL OR r.selected_mood=ANY(c.mood_tags))
        AND (NOT r.prefer_short_runtime OR c.runtime_minutes<100)
      ORDER BY c.id) WHERE id=r.id;
  END IF;
  UPDATE rooms SET last_activity_at=now(),expires_at=now()+interval '90 days' WHERE id=r.id;
  UPDATE pair_spaces SET last_active_at=now(),last_room_code=p_code WHERE id=r.pair_space_id;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION bizcebu_request(p_guest uuid,p_action text,p_code text,p_body jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE r rooms; space pair_spaces; match_id uuid; audience uuid[];
BEGIN
  match_id := room_command(p_guest,p_action,p_code,p_body);
  SELECT * INTO r FROM rooms WHERE code=p_code;
  IF r.id IS NULL THEN
    SELECT * INTO space FROM pair_spaces WHERE member_guest_ids @> ARRAY[p_guest] ORDER BY last_active_at DESC LIMIT 1;
    IF NOT EXISTS (SELECT FROM rooms WHERE code=space.last_room_code AND expires_at>now()) THEN
      space.last_room_code := NULL;
    END IF;
  ELSE
    SELECT * INTO space FROM pair_spaces WHERE id=r.pair_space_id;
  END IF;
  audience := ARRAY(SELECT guest_id FROM room_members WHERE room_id=r.id) || ARRAY[p_guest];
  RETURN jsonb_build_object(
    'matchId',match_id,'profiles',jsonb_build_array((SELECT to_jsonb(g) - 'passkey_public_key' - 'passkey_cred_id' FROM guest_profiles g WHERE guest_id=p_guest)),
    'rooms',CASE WHEN r.id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(r) END,
    'spaces',CASE WHEN space.id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(space) END,
    'members',ARRAY(SELECT to_jsonb(m) FROM room_members m WHERE room_id=r.id ORDER BY role DESC, joined_at ASC),
    'history',ARRAY(SELECT to_jsonb(h) FROM guest_media_history h WHERE h.guest_id=ANY(audience)),
    'swipes',ARRAY(SELECT to_jsonb(s) FROM swipes s WHERE room_id=r.id AND round_number=r.current_round ORDER BY swiped_at),
    'matches',ARRAY(SELECT to_jsonb(m) FROM matches m WHERE room_id=r.id OR pair_space_id=space.id ORDER BY matched_at DESC),
    'catalogRows',CASE WHEN r.id IS NULL THEN '[]'::jsonb ELSE to_jsonb(ARRAY(SELECT to_jsonb(c) FROM tr_media_catalog c WHERE id=ANY(r.ordered_deck_ids) OR id IN
       (SELECT media_id FROM matches WHERE room_id=r.id OR pair_space_id=space.id))) END
  );
END $$;

REVOKE ALL ON FUNCTION submit_swipe_rpc(uuid,uuid,integer,bigint,text,boolean),
  room_command(uuid,text,text,jsonb),bizcebu_request(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION submit_swipe_rpc(uuid,uuid,integer,bigint,text,boolean),
  room_command(uuid,text,text,jsonb),bizcebu_request(uuid,text,text,jsonb) TO service_role;
