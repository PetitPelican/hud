-- Base écrite par HUD 0.4.34 (scripts/base-temoin.ts). Ne se modifie pas à la main.
CREATE TABLE events (
        session_id TEXT NOT NULL, seq INTEGER NOT NULL, ts INTEGER NOT NULL,
        type TEXT NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY (session_id, seq)
      );
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 1, 1798569056281, 'user_message', '{"text":"Demande 1 : relis la girafe","clientId":"c1"}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 2, 1798569056283, 'tool_use_start', '{"toolCallId":"t1","title":"Edit","kind":"edit","status":"pending","input":{"file_path":"/projets/temoin/f1.ts"},"paths":["/projets/temoin/f1.ts"]}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 3, 1798569056284, 'tool_use_update', '{"toolCallId":"t1","status":"completed","output":"ok"}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 4, 1798569056284, 'assistant_text_delta', '{"text":"Réponse 1, avec l''apostrophe"}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 5, 1798569056284, 'turn_complete', '{"stopReason":"end_turn","durationMs":1000}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 6, 1798569056284, 'user_message', '{"text":"Demande 2 : relis la girafe","clientId":"c2"}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 7, 1798569056285, 'tool_use_start', '{"toolCallId":"t2","title":"Edit","kind":"edit","status":"pending","input":{"file_path":"/projets/temoin/f2.ts"},"paths":["/projets/temoin/f2.ts"]}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 8, 1798569056285, 'tool_use_update', '{"toolCallId":"t2","status":"completed","output":"ok"}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 9, 1798569056285, 'assistant_text_delta', '{"text":"Réponse 2, avec l''apostrophe"}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 10, 1798569056285, 'turn_complete', '{"stopReason":"end_turn","durationMs":2000}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 11, 1798569056285, 'user_message', '{"text":"Demande 3 : relis la girafe","clientId":"c3"}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 12, 1798569056285, 'tool_use_start', '{"toolCallId":"t3","title":"Edit","kind":"edit","status":"pending","input":{"file_path":"/projets/temoin/f3.ts"},"paths":["/projets/temoin/f3.ts"]}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 13, 1798569056285, 'tool_use_update', '{"toolCallId":"t3","status":"completed","output":"ok"}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 14, 1798569056285, 'assistant_text_delta', '{"text":"Réponse 3, avec l''apostrophe"}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('mere', 15, 1798569056285, 'turn_complete', '{"stopReason":"end_turn","durationMs":3000}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('fille', 1, 1798569056285, 'user_message', '{"text":"Chez la fille"}');
INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('ancienne', 1, 1798569056286, 'user_message', '{"text":"Une archive"}');
CREATE TABLE push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL);
INSERT INTO push_subs (endpoint, p256dh, auth, created_at) VALUES ('https://exemple.invalid/1', 'cle-publique-temoin', 'auth-temoin', 1798569056277);
CREATE TABLE sections (id TEXT PRIMARY KEY, name TEXT NOT NULL, position REAL NOT NULL, collapsed INTEGER NOT NULL DEFAULT 0, origin TEXT);
INSERT INTO sections (id, name, position, collapsed, origin) VALUES ('sec-1', 'Atelier', 1, 1, NULL);
CREATE TABLE sessions (
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, title TEXT NOT NULL, cwd TEXT NOT NULL,
        model TEXT, mode TEXT, status TEXT NOT NULL, provider_session_id TEXT,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_seq INTEGER NOT NULL DEFAULT 0,
        models TEXT NOT NULL DEFAULT '[]', modes TEXT NOT NULL DEFAULT '[]', always TEXT NOT NULL DEFAULT '[]'
      , options TEXT NOT NULL DEFAULT '[]', commands TEXT NOT NULL DEFAULT '[]', worktree TEXT, archived INTEGER NOT NULL DEFAULT 0, title_fixed INTEGER NOT NULL DEFAULT 0, pinned INTEGER NOT NULL DEFAULT 0, preview TEXT, read_seq INTEGER, kind TEXT NOT NULL DEFAULT 'code', parent_id TEXT, section_id TEXT, origin TEXT, effort TEXT, effort_seen TEXT, provider_sessions TEXT NOT NULL DEFAULT '{}', handoff_pending INTEGER NOT NULL DEFAULT 0);
INSERT INTO sessions (id, provider, title, cwd, model, mode, status, provider_session_id, created_at, updated_at, last_seq, models, modes, always, options, commands, worktree, archived, title_fixed, pinned, preview, read_seq, kind, parent_id, section_id, origin, effort, effort_seen, provider_sessions, handoff_pending) VALUES ('mere', 'claude', 'Session mere', '/projets/temoin', 'claude-opus-5-5', 'default', 'running', 'chez-claude-1', 1798569056277, 1798569056285, 15, '[]', '[]', '["Bash"]', '[]', '[]', NULL, 0, 1, 1, NULL, NULL, 'code', NULL, 'sec-1', NULL, 'high', NULL, '{}', 0);
INSERT INTO sessions (id, provider, title, cwd, model, mode, status, provider_session_id, created_at, updated_at, last_seq, models, modes, always, options, commands, worktree, archived, title_fixed, pinned, preview, read_seq, kind, parent_id, section_id, origin, effort, effort_seen, provider_sessions, handoff_pending) VALUES ('fille', 'antigravity', 'Session fille', '/projets/temoin', NULL, 'default', 'idle', NULL, 1798569056278, 1798569056285, 1, '[]', '[]', '[]', '[]', '[]', NULL, 0, 0, 0, NULL, NULL, 'code', 'mere', NULL, NULL, NULL, NULL, '{}', 0);
INSERT INTO sessions (id, provider, title, cwd, model, mode, status, provider_session_id, created_at, updated_at, last_seq, models, modes, always, options, commands, worktree, archived, title_fixed, pinned, preview, read_seq, kind, parent_id, section_id, origin, effort, effort_seen, provider_sessions, handoff_pending) VALUES ('ancienne', 'claude', 'Session ancienne', '/projets/temoin', NULL, 'default', 'idle', NULL, 1798569056279, 1798569056286, 1, '[]', '[]', '[]', '[]', '[]', NULL, 1, 0, 0, NULL, NULL, 'code', NULL, NULL, NULL, NULL, NULL, '{}', 0);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO settings (key, value) VALUES ('reglage-temoin', '{"seuil":50,"texte":"été, « guillemets »"}');
