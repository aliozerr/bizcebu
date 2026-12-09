-- 1. TÜRKİYE 8'Lİ OTT KATALOĞU (Gece 03:30 Cron ETL ile TMDB'den beslenir)
CREATE TABLE tr_media_catalog (
  id                    BIGSERIAL PRIMARY KEY,
  tmdb_id               INTEGER NOT NULL,
  media_type            TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
  title_tr              TEXT NOT NULL,
  original_title        TEXT,
  overview_tr           TEXT NOT NULL,
  poster_path           TEXT,
  backdrop_path         TEXT,
  release_year          SMALLINT,
  runtime_minutes       SMALLINT,                  -- Film süresi veya dizide ortalama bölüm süresi
  vote_average          NUMERIC(3,1) NOT NULL DEFAULT 0,
  vote_count            INTEGER NOT NULL DEFAULT 0,
  original_language     VARCHAR(8),
  normalized_genres     TEXT[] NOT NULL DEFAULT '{}', -- Film & Dizi ortak tür isimleri
  mood_tags             TEXT[] NOT NULL DEFAULT '{}', -- {'hizli','beyin','rahat','gerilim','yerli'}
  tr_flatrate_providers TEXT[] NOT NULL DEFAULT '{}', -- {'netflix','prime','disney','max','mubi','gain','tod','tabii'}
  provider_meta         JSONB NOT NULL DEFAULT '{}'::jsonb, -- Platform bazlı: {source, access_type, verified_at, title_url}
  trailer_yt_key        VARCHAR(24),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tmdb_id, media_type)
);

CREATE INDEX idx_catalog_providers_gin ON tr_media_catalog USING GIN (tr_flatrate_providers);
CREATE INDEX idx_catalog_moods_gin     ON tr_media_catalog USING GIN (mood_tags);

-- 2. BİREYSEL CİHAZ PROFİLİ (400 günlük HttpOnly çerezle eşleşir)
CREATE TABLE guest_profiles (
  guest_id             UUID PRIMARY KEY,
  nickname             VARCHAR(32),
  selected_providers   TEXT[] NOT NULL DEFAULT '{netflix,prime}',
  preferred_format     TEXT NOT NULL DEFAULT 'both' CHECK (preferred_format IN ('movie', 'tv', 'both')),
  prefer_short_runtime BOOLEAN NOT NULL DEFAULT false,
  passkey_cred_id      TEXT UNIQUE,                -- v1.1 Usernameless WebAuthn Passkey
  passkey_public_key   BYTEA,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. BİREYSEL İZLENENLER GEÇMİŞİ (Yeni destelerden otomatik elenir, algoritmaya negatif ceza vermez)
CREATE TABLE guest_media_history (
  guest_id             UUID NOT NULL REFERENCES guest_profiles(guest_id) ON DELETE CASCADE,
  media_id             BIGINT NOT NULL REFERENCES tr_media_catalog(id) ON DELETE CASCADE,
  status               TEXT NOT NULL CHECK (status IN ('watched', 'dismissed_forever')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guest_id, media_id)
);

-- 4. OTOMATİK ÇİFT / GRUP HAFIZA UZAYI (Pair Graph Sync)
CREATE TABLE pair_spaces (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_key           TEXT UNIQUE NOT NULL,       -- İkili: LEAST(u1,u2) || ':' || GREATEST(u1,u2); 3+: SHA-256
  member_guest_ids     UUID[] NOT NULL,
  display_label        VARCHAR(80) NOT NULL,       -- Örn: 'Kaan & Ece'
  vanity_slug          VARCHAR(40) UNIQUE,         -- v1.1: neizlesek.app/s/kaan-ece
  pin_hash             TEXT,                       -- v1.1: opsiyonel 4 haneli PIN
  last_room_code       VARCHAR(8),
  total_sessions       INTEGER NOT NULL DEFAULT 1,
  last_active_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_pair_spaces_members_gin ON pair_spaces USING GIN (member_guest_ids);

-- 5. CANLI ODALAR (90 Gün Kayan Ömür + Tur Mantığı)
CREATE TABLE rooms (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code                 VARCHAR(8) UNIQUE NOT NULL, -- 6 haneli karışmaz kod (0,O,1,I,l yok)
  pair_space_id        UUID REFERENCES pair_spaces(id) ON DELETE SET NULL,
  host_guest_id        UUID NOT NULL REFERENCES guest_profiles(guest_id),
  media_format         TEXT NOT NULL DEFAULT 'both' CHECK (media_format IN ('movie', 'tv', 'both')),
  selected_providers   TEXT[] NOT NULL,
  selected_mood        TEXT,                       -- NULL olabilir (isteğe bağlı mod)
  prefer_short_runtime BOOLEAN NOT NULL DEFAULT false,
  match_threshold      SMALLINT NOT NULL DEFAULT 2,-- Çift: 2, 3+ grup için v1.1'de dinamik
  current_round        SMALLINT NOT NULL DEFAULT 1,
  ordered_deck_ids     BIGINT[] NOT NULL DEFAULT '{}',
  watched_media_ids    BIGINT[] NOT NULL DEFAULT '{}',
  expires_at           TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '90 days'),
  last_activity_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. ODA KATILIMCILARI
CREATE TABLE room_members (
  room_id              UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  guest_id             UUID NOT NULL REFERENCES guest_profiles(guest_id) ON DELETE CASCADE,
  display_name         VARCHAR(32),
  role                 TEXT NOT NULL DEFAULT 'guest' CHECK (role IN ('host', 'guest')),
  joined_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, guest_id)
);

-- 7. KAYDIRMALAR (Eski turların geçici swipe satırları 24 saat sonra temizlenebilir)
CREATE TABLE swipes (
  room_id              UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  round_number         SMALLINT NOT NULL,
  guest_id             UUID NOT NULL REFERENCES guest_profiles(guest_id) ON DELETE CASCADE,
  media_id             BIGINT NOT NULL REFERENCES tr_media_catalog(id) ON DELETE CASCADE,
  decision             TEXT NOT NULL CHECK (decision IN ('like', 'pass', 'watched')),
  swiped_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, round_number, guest_id, media_id)
);

-- 8. KALICI ORTAK EŞLEŞMELER & KISA LİSTE
-- KRİTİK DÜZELTME: room_id ON DELETE SET NULL olmalı (ON DELETE CASCADE olursa süresi dolan oda silinince kalıcı ortak geçmiş de silinir!)
CREATE TABLE matches (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id              UUID REFERENCES rooms(id) ON DELETE SET NULL,
  pair_space_id        UUID REFERENCES pair_spaces(id) ON DELETE SET NULL,
  round_number         SMALLINT NOT NULL,
  media_id             BIGINT NOT NULL REFERENCES tr_media_catalog(id) ON DELETE CASCADE,
  voter_count          SMALLINT NOT NULL DEFAULT 2,
  total_members        SMALLINT NOT NULL DEFAULT 2,
  is_shortlisted       BOOLEAN NOT NULL DEFAULT false,
  is_watched_together  BOOLEAN NOT NULL DEFAULT false,
  matched_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (room_id, round_number, media_id)
);

CREATE INDEX idx_matches_pair_space ON matches (pair_space_id, matched_at DESC)
  WHERE pair_space_id IS NOT NULL;

ALTER TABLE rooms ADD COLUMN invited_space_id uuid REFERENCES pair_spaces(id) ON DELETE SET NULL;
ALTER TABLE guest_media_history ADD COLUMN source_room_id uuid, ADD COLUMN source_round integer;
ALTER TABLE rooms ADD CHECK (code ~ '^[A-HJ-NP-Z2-9]{6}$');
CREATE INDEX swipes_progress ON swipes(room_id, round_number, media_id, decision);
CREATE INDEX rooms_expiry ON rooms(expires_at);

-- Only the trusted API can assert a cookie-authenticated guest UUID.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tr_media_catalog','guest_profiles','guest_media_history',
    'pair_spaces','rooms','room_members','swipes','matches'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO service_role', t);
  END LOOP;
END $$;

CREATE FUNCTION submit_swipe_rpc(p_room_id uuid, p_guest_id uuid, p_round_number integer,
  p_media_id bigint, p_decision text, p_undo boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE r rooms; prior text; match_id uuid; votes integer;
BEGIN
  SELECT * INTO r FROM rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND OR r.expires_at <= now() THEN RAISE EXCEPTION 'room_missing'; END IF;
  IF NOT EXISTS (SELECT FROM room_members WHERE room_id=r.id AND guest_id=p_guest_id)
    THEN RAISE EXCEPTION 'members_only'; END IF;
  IF p_decision='watched' THEN
    PERFORM 1 FROM guest_profiles WHERE guest_id=p_guest_id FOR UPDATE;
  END IF;
  IF p_round_number IS DISTINCT FROM r.current_round THEN RAISE EXCEPTION 'old_round'; END IF;
  SELECT decision INTO prior FROM swipes WHERE room_id=r.id AND round_number=r.current_round
    AND guest_id=p_guest_id AND media_id=p_media_id;
  IF p_undo THEN
    IF prior IS NULL THEN RETURN NULL; END IF;
    IF prior <> p_decision THEN RAISE EXCEPTION 'vote_conflict'; END IF;
    DELETE FROM swipes WHERE room_id=r.id AND round_number=r.current_round AND guest_id=p_guest_id AND media_id=p_media_id;
    DELETE FROM guest_media_history WHERE guest_id=p_guest_id AND media_id=p_media_id
      AND source_room_id=r.id AND source_round=r.current_round;
    DELETE FROM matches WHERE room_id=r.id AND round_number=r.current_round AND media_id=p_media_id;
  ELSIF prior IS NULL THEN
    IF NOT (p_media_id=ANY(r.ordered_deck_ids)) OR EXISTS (
      SELECT FROM guest_media_history h JOIN room_members m USING(guest_id)
      WHERE m.room_id=r.id AND h.media_id=p_media_id
    ) OR EXISTS (SELECT FROM matches WHERE pair_space_id=r.pair_space_id AND media_id=p_media_id AND is_watched_together)
      THEN RAISE EXCEPTION 'unavailable_card'; END IF;
    INSERT INTO swipes(room_id,round_number,guest_id,media_id,decision)
      VALUES(r.id,r.current_round,p_guest_id,p_media_id,p_decision);
    IF p_decision='watched' THEN
      INSERT INTO guest_media_history(guest_id,media_id,status,source_room_id,source_round)
        VALUES(p_guest_id,p_media_id,'watched',r.id,r.current_round) ON CONFLICT DO NOTHING;
    ELSIF p_decision='like' THEN
      SELECT count(*) INTO votes FROM swipes WHERE room_id=r.id AND round_number=r.current_round
        AND media_id=p_media_id AND decision='like';
      IF votes>=r.match_threshold THEN
        INSERT INTO matches(room_id,pair_space_id,round_number,media_id,voter_count,total_members)
          VALUES(r.id,r.pair_space_id,r.current_round,p_media_id,votes,
            (SELECT count(*) FROM room_members WHERE room_id=r.id))
          ON CONFLICT (room_id,round_number,media_id) DO NOTHING;
      END IF;
    END IF;
  ELSIF prior<>p_decision THEN RAISE EXCEPTION 'vote_conflict';
  END IF;
  UPDATE rooms SET last_activity_at=now(), expires_at=now()+interval '90 days' WHERE id=r.id;
  SELECT id INTO match_id FROM matches WHERE room_id=r.id AND round_number=r.current_round AND media_id=p_media_id;
  RETURN match_id;
END $$;

-- Membership, round transitions and swipe submissions serialize on the same room.
CREATE FUNCTION room_command(p_guest uuid,p_action text,p_code text,p_body jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE r rooms; members uuid[]; label text; space uuid; role_name text;
  providers text[]; result uuid;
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
    IF space IS NOT NULL AND NOT EXISTS (SELECT FROM pair_spaces WHERE id=space AND member_guest_ids @> ARRAY[p_guest])
      THEN RAISE EXCEPTION 'members_only'; END IF;
    INSERT INTO rooms(code,host_guest_id,invited_space_id,media_format,selected_providers,selected_mood,prefer_short_runtime)
      VALUES(p_code,p_guest,space,p_body->>'mediaFormat',providers,p_body->>'selectedMood',(p_body->>'preferShortRuntime')::boolean)
      RETURNING * INTO r;
    INSERT INTO room_members(room_id,guest_id,display_name,role)
      SELECT r.id,p_guest,coalesce(nickname,'Kurucu'),'host' FROM guest_profiles WHERE guest_id=p_guest;
  ELSE
    SELECT role INTO role_name FROM room_members WHERE room_id=r.id AND guest_id=p_guest;
    IF p_action='read' THEN
      IF role_name IS NOT NULL THEN UPDATE rooms SET expires_at=now()+interval '90 days' WHERE id=r.id; END IF;
      RETURN NULL;
    ELSIF p_action='join' THEN
      IF role_name IS NOT NULL THEN RETURN NULL; END IF;
      IF (SELECT count(*) FROM room_members WHERE room_id=r.id)>=2 THEN RAISE EXCEPTION 'room_full'; END IF;
      IF r.invited_space_id IS NOT NULL AND NOT EXISTS (SELECT FROM pair_spaces WHERE id=r.invited_space_id AND member_guest_ids @> ARRAY[p_guest])
        THEN RAISE EXCEPTION 'members_only'; END IF;
      INSERT INTO room_members(room_id,guest_id,display_name)
        SELECT r.id,p_guest,coalesce(nickname,'Konuk') FROM guest_profiles WHERE guest_id=p_guest;
      SELECT array_agg(guest_id ORDER BY guest_id),string_agg(display_name,' & ' ORDER BY role DESC)
        INTO members,label FROM room_members WHERE room_id=r.id;
      INSERT INTO pair_spaces(cohort_key,member_guest_ids,display_label,last_room_code)
        VALUES(array_to_string(members,':'),members,label,p_code)
        ON CONFLICT(cohort_key) DO UPDATE SET last_room_code=p_code,total_sessions=pair_spaces.total_sessions+1,
          last_active_at=now(),display_label=excluded.display_label RETURNING id INTO space;
      UPDATE rooms SET pair_space_id=space WHERE id=r.id RETURNING * INTO r;
    ELSIF role_name IS NULL THEN RAISE EXCEPTION 'members_only';
    ELSIF p_action='swipe' THEN
      result := submit_swipe_rpc(r.id,p_guest,(p_body->>'roundNumber')::integer,
        (p_body->>'mediaId')::bigint,p_body->>'decision',(p_body->>'undo')::boolean);
    ELSIF p_action='round' THEN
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
  IF p_action IN ('create','join','round') THEN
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

ALTER TABLE tr_media_catalog ADD COLUMN poster_theme jsonb NOT NULL DEFAULT
  '{"bg":"#43222f","accent":"#e2bfc4","ink":"#faeee9","motif":"window"}';

CREATE FUNCTION bizcebu_request(p_guest uuid,p_action text,p_code text,p_body jsonb)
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
    'members',ARRAY(SELECT to_jsonb(m) FROM room_members m WHERE room_id=r.id ORDER BY role DESC),
    'history',ARRAY(SELECT to_jsonb(h) FROM guest_media_history h WHERE h.guest_id=ANY(audience)),
    'swipes',ARRAY(SELECT to_jsonb(s) FROM swipes s WHERE room_id=r.id AND round_number=r.current_round ORDER BY swiped_at),
    'matches',ARRAY(SELECT to_jsonb(m) FROM matches m WHERE room_id=r.id OR pair_space_id=space.id ORDER BY matched_at DESC),
    'catalogRows',ARRAY(SELECT to_jsonb(c) FROM tr_media_catalog c WHERE id=ANY(r.ordered_deck_ids) OR id IN
       (SELECT media_id FROM matches WHERE room_id=r.id OR pair_space_id=space.id))
  );
END $$;

REVOKE ALL ON FUNCTION submit_swipe_rpc(uuid,uuid,integer,bigint,text,boolean),
  room_command(uuid,text,text,jsonb),bizcebu_request(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION submit_swipe_rpc(uuid,uuid,integer,bigint,text,boolean),
  room_command(uuid,text,text,jsonb),bizcebu_request(uuid,text,text,jsonb) TO service_role;

-- Private broadcast topics use the unguessable room UUID, exposed only to joined members.
-- Clients can receive invalidation notices but cannot publish via this policy.
CREATE POLICY bizcebu_receive ON realtime.messages FOR SELECT TO anon, authenticated
  USING (extension='broadcast' AND realtime.topic() ~ '^bizcebu:[0-9a-f-]{36}$');

-- Offline bootstrap selection. Candidate affiliations carry an empty verification date.
INSERT INTO tr_media_catalog(id,tmdb_id,media_type,title_tr,overview_tr,release_year,runtime_minutes,normalized_genres,mood_tags,tr_flatrate_providers,provider_meta,poster_theme) VALUES
  (1017930,508965,'movie','Klaus: Sihirli Plan','Kuzeyde birbirine küsmüş iki ailenin çocukları, bir postacıyla oyuncak ustasının mektupla başlattığı oyuna katılır.',2019,96,ARRAY['Animasyon'],ARRAY['ailece'],ARRAY['netflix'],'{"netflix":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.netflix.com/tr/title/80183187"}}','{"bg":"#43222f","accent":"#e2bfc4","ink":"#faeee9","motif":"window"}'),
  (134141,67070,'tv','Fleabag','Londra’da bir kafe işleten genç kadın, en yakın arkadaşının yokluğunda ailesiyle aynı sofraya oturmaya çalışır.',2016,25,ARRAY['Komedi'],ARRAY['dram'],ARRAY['prime'],'{"prime":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.primevideo.com/-/tr/detail/0KLDQ95VOTVJK5RDLY84KX3SI0"}}','{"bg":"#283538","accent":"#b4d2ca","ink":"#fbefdf","motif":"coast"}'),
  (4124,2062,'movie','Ratatuy','Paris’te aşçı olmak isteyen fare Remy, yemek yapmayı bilmeyen bir mutfak çalışanını şapkasının altından yönetir.',2007,111,ARRAY['Animasyon'],ARRAY['ailece'],ARRAY['disney'],'{"disney":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.disneyplus.com/tr-tr/browse/entity-ab7c4e29-04f1-46dd-931a-d43be1ce0f8c"}}','{"bg":"#3b3026","accent":"#e2b681","ink":"#fcf3db","motif":"city"}'),
  (174217,87108,'tv','Çernobil','Bir nükleer fizikçi ve bir hükümet görevlisi, reaktör patlamasının ardından yayılan radyasyonu durdurmaya çalışır.',2019,65,ARRAY['Tarih'],ARRAY['dram'],ARRAY['max'],'{"max":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.hbomax.com/tr/tr/show/396999a6-3fff-4af3-802b-10c46d10deff"}}','{"bg":"#242740","accent":"#abafd4","ink":"#efeefa","motif":"observatory"}'),
  (1930300,965150,'movie','Güneş Sonrası','Sophie, çocukken babasıyla Türkiye’de geçirdiği yaz tatilinin kamera kayıtlarına yıllar sonra yeniden bakar.',2022,102,ARRAY['Dram'],ARRAY['dram'],ARRAY['mubi'],'{"mubi":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://mubi.com/tr/tr/films/aftersun"}}','{"bg":"#3d3b2b","accent":"#d8ce95","ink":"#faf2d5","motif":"horizon"}'),
  (250825,125412,'tv','Ayak İşleri','Patronlarının ufak işlerini üstlenen Vedat ile Evren, her görevde mesleki tecrübe ile kitap bilgisini karşı karşıya getirir.',2021,30,ARRAY['Komedi'],ARRAY['hafif'],ARRAY['gain'],'{"gain":{"source":"candidate_network","accessType":"limited_curated","verifiedAt":""}}','{"bg":"#543134","accent":"#e5a39c","ink":"#fff4e8","motif":"staircase"}'),
  (411187,205593,'tv','Var Bunlar','Her bölümde başka karakterler, evlilikten arkadaşlığa gündelik ilişkilerdeki küçük anlaşmazlıkları içinden çıkılmaz hâle getirir.',2022,21,ARRAY['Komedi'],ARRAY['hafif'],ARRAY['tod'],'{"tod":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#273949","accent":"#9dc8de","ink":"#eef5fa","motif":"manor"}'),
  (560061,280030,'tv','Gassal','Ölüleri yıkayan Baki, kendi cenazesini kimin yıkayacağını düşününce hayatına birini almak için harekete geçer.',2024,36,ARRAY['Kara komedi'],ARRAY['dram'],ARRAY['tabii'],'{"tabii":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.tabii.com/tr/detail/438813/gassal"}}','{"bg":"#4e3528","accent":"#e4b38b","ink":"#fff2dd","motif":"desert"}'),
  (852852,426426,'movie','Roma','1970’lerin Meksiko’sunda ev işçisi Cleo, çalıştığı ailenin dağılmaya başladığı günlerde hamile olduğunu öğrenir.',2018,135,ARRAY['Dram'],ARRAY['dram'],ARRAY['netflix'],'{"netflix":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#283538","accent":"#b4d2ca","ink":"#fbefdf","motif":"coast"}'),
  (832954,416477,'movie','Aşk Denen Hastalık','Emily komaya girince komedyen Kumail hastanede onun anne babasıyla tanışır ve ilişkilerini ailesinden niçin sakladığını sorgular.',2017,120,ARRAY['Romantik komedi'],ARRAY['romantik'],ARRAY['prime'],'{"prime":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#3b3026","accent":"#e2b681","ink":"#fcf3db","motif":"city"}'),
  (709824,354912,'movie','Coco','Ailesindeki müzik yasağını kırmak isteyen Miguel, Ölüler Diyarı’nda hayranı olduğu şarkıcının izini sürer.',2017,105,ARRAY['Animasyon'],ARRAY['ailece'],ARRAY['disney'],'{"disney":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.disneyplus.com/tr-tr/browse/entity-ce1ccdca-f468-4960-b67c-026b01ba42ab"}}','{"bg":"#242740","accent":"#abafd4","ink":"#efeefa","motif":"observatory"}'),
  (152663,76331,'tv','Succession','Medya patronu Logan Roy’un sağlığı bozulunca dört çocuğu şirketin yönetimini ele geçirmek için ittifak kurar.',2018,64,ARRAY['Dram'],ARRAY['dram'],ARRAY['max'],'{"max":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.hbomax.com/tr/tr/show/a8484031-f244-4661-9fb7-0932bd1ba872"}}','{"bg":"#3d3b2b","accent":"#d8ce95","ink":"#faf2d5","motif":"horizon"}'),
  (1866520,933260,'movie','Cevher','Televizyon programından kovulan Elisabeth, kendisinin genç bir bedenini üreten deneysel bir maddeyi kullanır.',2024,141,ARRAY['Korku'],ARRAY['gerilim'],ARRAY['mubi'],'{"mubi":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://mubi.com/tr/tr/films/the-substance"}}','{"bg":"#543134","accent":"#e5a39c","ink":"#fff4e8","motif":"staircase"}'),
  (245265,122632,'tv','Metot','Aynı işe başvuran dört aday, kapalı bir odada birbirlerini elemelerini isteyen bir mülakatla karşılaşır.',2021,30,ARRAY['Gerilim'],ARRAY['gerilim'],ARRAY['gain'],'{"gain":{"source":"candidate_network","accessType":"limited_curated","verifiedAt":""}}','{"bg":"#273949","accent":"#9dc8de","ink":"#eef5fa","motif":"manor"}'),
  (315717,157858,'tv','Hayaller ve Hayatlar','İstanbul’un aynı mahallesinde büyüyen dört kadın, arkadaşlarının şüpheli ölümünün ardından sakladıkları sırlarla yüzleşir.',2022,45,ARRAY['Dram'],ARRAY['dram'],ARRAY['tod'],'{"tod":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#4e3528","accent":"#e4b38b","ink":"#fff2dd","motif":"desert"}'),
  (452181,226090,'tv','Hür','Türk Hava Kuvvetlerinin özel filosuna seçilen pilotlar, Ege üzerinde zorlu bir göreve birlikte hazırlanır.',2023,48,ARRAY['Aksiyon'],ARRAY['gerilim'],ARRAY['tabii'],'{"tabii":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.tabii.com/tr/detail/154520/hur"}}','{"bg":"#43222f","accent":"#e2bfc4","ink":"#faeee9","motif":"window"}'),
  (984376,492188,'movie','Evlilik Hikâyesi','Bir tiyatro yönetmeniyle oyuncu eşi, boşanırken oğullarının New York’ta mı Los Angeles’ta mı yaşayacağına karar vermeye çalışır.',2019,137,ARRAY['Dram'],ARRAY['dram'],ARRAY['netflix'],'{"netflix":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#3b3026","accent":"#e2b681","ink":"#fcf3db","motif":"city"}'),
  (217957,108978,'tv','Reacher','Georgia’da bir kasabadan geçerken cinayetle suçlanan eski asker Jack Reacher, kurbanın kimliğini öğrenince soruşturmaya katılır.',2022,48,ARRAY['Polisiye'],ARRAY['gerilim'],ARRAY['prime'],'{"prime":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#242740","accent":"#abafd4","ink":"#efeefa","motif":"observatory"}'),
  (21362,10681,'movie','VOL·İ','Çöplerle kaplı Dünya’da tek başına çalışan bir robot, bulduğu son bitkiyi inceleyen EVE’in peşinden uzaya çıkar.',2008,98,ARRAY['Animasyon'],ARRAY['ailece'],ARRAY['disney'],'{"disney":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#3d3b2b","accent":"#d8ce95","ink":"#faf2d5","motif":"horizon"}'),
  (200177,100088,'tv','The Last of Us','Joel, salgının ardından karantinaya alınan Boston’dan Ellie’yi çıkarıp ülkenin öbür ucuna götürmeyi kabul eder.',2023,57,ARRAY['Macera'],ARRAY['gerilim'],ARRAY['max'],'{"max":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.hbomax.com/tr/tr/show/93ba22b1-833e-47ba-ae94-8ee7b9eefa9a"}}','{"bg":"#543134","accent":"#e5a39c","ink":"#fff4e8","motif":"staircase"}'),
  (1612256,806128,'movie','Ayrılma Kararı','Bir dağcının ölümünü araştıran dedektif, baş şüpheli olan dul eşini izlerken ona yakınlaşır.',2022,138,ARRAY['Polisiye'],ARRAY['romantik'],ARRAY['mubi'],'{"mubi":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://mubi.com/tr/tr/films/decision-to-leave"}}','{"bg":"#273949","accent":"#9dc8de","ink":"#eef5fa","motif":"manor"}'),
  (231195,115597,'tv','10 Bin Adım','Eski sevgililer Ezgi ile Memet, günde on bin adım atmak için buluşup yürürken geçmişlerinin hesabını tutar.',2020,11,ARRAY['Komedi'],ARRAY['hafif'],ARRAY['gain'],'{"gain":{"source":"candidate_network","accessType":"limited_curated","verifiedAt":""}}','{"bg":"#4e3528","accent":"#e4b38b","ink":"#fff2dd","motif":"desert"}'),
  (312001,156000,'tv','Erkek Severse','İki çocuğunu büyüten Zeynep’in iş arayışı, onu girişimci Kenan’la aynı şirkette buluşturur.',2022,45,ARRAY['Romantik komedi'],ARRAY['romantik'],ARRAY['tod'],'{"tod":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#43222f","accent":"#e2bfc4","ink":"#faeee9","motif":"window"}'),
  (451941,225970,'tv','Mevlânâ Celâleddîn-i Rûmî','Moğol tehdidi altındaki Konya’da ders veren Mevlânâ’nın hayatı, Şems’le karşılaşmasıyla değişir.',2023,65,ARRAY['Tarih'],ARRAY['dram'],ARRAY['tabii'],'{"tabii":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.tabii.com/tr/detail/154554/mevlana-celaleddin-i-rumi"}}','{"bg":"#283538","accent":"#b4d2ca","ink":"#fbefdf","motif":"coast"}'),
  (774852,387426,'movie','Okja','Dağ köyünde büyüttüğü dev hayvanı bir şirket tarafından götürülen Mija, onu kurtarmak için Seul’e gider.',2017,122,ARRAY['Macera'],ARRAY['dram'],ARRAY['netflix'],'{"netflix":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.netflix.com/tr/title/80091936"}}','{"bg":"#242740","accent":"#abafd4","ink":"#efeefa","motif":"observatory"}'),
  (212759,106379,'tv','Fallout','Yeraltı sığınağından ilk kez dışarı çıkan Lucy, kaçırılan babasını nükleer savaşın harabeye çevirdiği Kaliforniya’da arar.',2024,57,ARRAY['Bilimkurgu'],ARRAY['gerilim'],ARRAY['prime'],'{"prime":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#3d3b2b","accent":"#d8ce95","ink":"#faf2d5","motif":"horizon"}'),
  (301080,150540,'movie','Ters Yüz','Riley yeni bir şehre taşındığında zihnindeki Neşe ile Üzüntü, kaybolan çekirdek anıları kumanda merkezine taşımaya çalışır.',2015,95,ARRAY['Animasyon'],ARRAY['ailece'],ARRAY['disney'],'{"disney":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#543134","accent":"#e5a39c","ink":"#fff4e8","motif":"staircase"}'),
  (169917,84958,'tv','Mare of Easttown','Pensilvanya’da bir dedektif, oğlunun yasını tutarken küçük kasabasında genç bir annenin öldürülmesini araştırır.',2021,60,ARRAY['Polisiye'],ARRAY['gerilim'],ARRAY['max'],'{"max":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.hbomax.com/tr/tr/show/c1517b80-50ab-4733-8208-ae2c2765c0e7"}}','{"bg":"#273949","accent":"#9dc8de","ink":"#eef5fa","motif":"manor"}'),
  (1953786,976893,'movie','Mükemmel Günler','Tokyo’da umumi tuvaletleri temizleyen Hirayama’nın kasetler ve fotoğraflarla örülü düzeni, yeğeninin gelişiyle değişir.',2023,124,ARRAY['Dram'],ARRAY['dram'],ARRAY['mubi'],'{"mubi":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#4e3528","accent":"#e4b38b","ink":"#fff2dd","motif":"desert"}'),
  (273437,136718,'tv','Hamlet','Büyükada’da faytoncuların başı öldürülünce kızı Hazar, amcasının babasının ölümündeki payını araştırır.',2021,41,ARRAY['Dram'],ARRAY['dram'],ARRAY['gain'],'{"gain":{"source":"candidate_network","accessType":"limited_curated","verifiedAt":""}}','{"bg":"#43222f","accent":"#e2bfc4","ink":"#faeee9","motif":"window"}'),
  (390737,195368,'tv','Nasıl Fenomen Oldum','Babasının işleri bozulunca lüks yaşamını kaybeden Ala, sosyal medya üzerinden yeniden para kazanmak için takipçi toplamaya başlar.',2022,25,ARRAY['Komedi'],ARRAY['hafif'],ARRAY['tod'],'{"tod":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09"}}','{"bg":"#283538","accent":"#b4d2ca","ink":"#fbefdf","motif":"coast"}'),
  (472159,236079,'tv','Kuzgun: Dipsiz Karanlık','İnzivaya çekilen eski cinayet amiri Mehmet, birbirine aynı sembolle bağlanan cinayetleri çözmek üzere göreve çağrılır.',2023,55,ARRAY['Polisiye'],ARRAY['gerilim'],ARRAY['tabii'],'{"tabii":{"source":"manual_verified","accessType":"limited_curated","verifiedAt":"2026-12-09","titleUrl":"https://www.tabii.com/tr/detail/191180/kuzgun-dipsiz-karanlik"}}','{"bg":"#3b3026","accent":"#e2b681","ink":"#fcf3db","motif":"city"}');
SELECT setval(pg_get_serial_sequence('tr_media_catalog','id'),max(id)) FROM tr_media_catalog;
