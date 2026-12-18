// Ordered columns are also the portable archive contract. Original JSON stays in TEXT.
export const columns={
  projects: ["id","seq","json"],
  events: ["seq","project","time","kind","note","hash"],
  jobs: ["ticket","project","seq","approval","hash","state"],
  options: ["key","json"],
  bp_threads: ["id","project","kind","title","created","updated","ui","version","pinned","archived","unread"],
  bp_turns: ["id","thread","at","body"],
  bp_run_links: ["project","thread","turn","run","round","input","state","resultHash"],
  bp_versions: ["version","at","snapshot"],
  bp_requests: ["id","project","thread","baseline","at","body"],
  bp_requirements: ["id","request","role","provider","epoch","state","input","body"],
  bp_attempts: ["id","requirement","epoch","provider","state","remote","turn","account","input","body"],
  bp_sessions: ["slot","project","thread","provider","participant","purpose","lane","identity_key","profile_digest","scope_digest","route","generation","native_hash","opened"],
  bp_session_turns: ["attempt","request","slot","position_no","prior","epoch","ownership"],
  bp_events: ["seq","project","request","attempt","at","kind","eventKey","body"],
  bp_commands: ["id","project","op","hash","created","body"],
  bp_outbox: ["attempt","status","at"],
  bp_grants: ["id","project","attempt","hash","until","withdrawn"],
  bp_provider: ["provider","at","body"],
  bp_tool_checks: ["id","project","state","body"],
  bp_native_plans: ["id","project","state","resource","created","updated","body"],
  bp_native_log: ["seq","job","at","kind","body"],
  bp_native_leases: ["resource","job","generation","secret","expires"],
  bp_native_heads: ["project","job","hash"],
  bp_fw_runs: ["id","project","created","state","body"],
  bp_upgrade_log: ["source","at","oldVersion","newVersion","coverage"],
  bp_legacy: ["kind","id","digest"],
}
export const sessionSchema=`
CREATE TABLE IF NOT EXISTS bp_sessions(
  slot TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), thread TEXT NOT NULL REFERENCES bp_threads(id),
  provider TEXT NOT NULL, participant TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN ('main','private','joint','tool')),
  lane TEXT NOT NULL, identity_key TEXT NOT NULL, profile_digest TEXT NOT NULL, scope_digest TEXT NOT NULL,
  route TEXT NOT NULL, generation INTEGER NOT NULL CHECK(generation>0), native_hash TEXT UNIQUE, opened TEXT NOT NULL, _bp_order BIGSERIAL UNIQUE,
  UNIQUE(route,generation));
CREATE INDEX IF NOT EXISTS bp_sessions_lookup ON bp_sessions(project,thread,provider,participant,identity_key,lane,purpose);
CREATE TABLE IF NOT EXISTS bp_session_turns(
  attempt TEXT PRIMARY KEY REFERENCES bp_attempts(id), request TEXT NOT NULL REFERENCES bp_requests(id),
  slot TEXT REFERENCES bp_sessions(slot), position_no INTEGER NOT NULL CHECK(position_no>0),
  prior TEXT UNIQUE REFERENCES bp_attempts(id), epoch INTEGER NOT NULL, ownership TEXT NOT NULL CHECK(ownership IN ('bound','legacy','ambiguous','restored')), _bp_order BIGSERIAL UNIQUE,
  UNIQUE(slot,position_no),CHECK((slot IS NULL AND ownership='ambiguous') OR (slot IS NOT NULL AND ownership<>'ambiguous')));
`
export const schema=`
CREATE TABLE projects(id TEXT PRIMARY KEY,seq INTEGER,json TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE events(seq BIGSERIAL PRIMARY KEY,project TEXT,time TEXT,kind TEXT,note TEXT,hash TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE jobs(ticket TEXT PRIMARY KEY,project TEXT,seq INTEGER,approval TEXT,hash TEXT,state TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE options(key TEXT PRIMARY KEY,json TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_threads( id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), kind TEXT NOT NULL, title TEXT NOT NULL, created TEXT, updated TEXT, ui TEXT NOT NULL, version INTEGER DEFAULT 0, pinned INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, unread INTEGER DEFAULT 0 , _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_turns( id TEXT PRIMARY KEY, thread TEXT NOT NULL REFERENCES bp_threads(id), at TEXT NOT NULL, body TEXT NOT NULL , _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_run_links( project TEXT NOT NULL, thread TEXT NOT NULL REFERENCES bp_threads(id), turn TEXT NOT NULL REFERENCES bp_turns(id), run TEXT NOT NULL, round INTEGER NOT NULL, input TEXT, state TEXT NOT NULL, "resultHash" TEXT, PRIMARY KEY(turn,run,round) , _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_versions(version INTEGER PRIMARY KEY,at TEXT,snapshot TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_requests(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id),thread TEXT REFERENCES bp_threads(id),baseline TEXT,at TEXT,body TEXT NOT NULL, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_requirements(id TEXT PRIMARY KEY,request TEXT NOT NULL REFERENCES bp_requests(id),role TEXT,provider TEXT,epoch INTEGER,state TEXT,input TEXT,body TEXT,UNIQUE(request,role,provider), _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_attempts(id TEXT PRIMARY KEY,requirement TEXT REFERENCES bp_requirements(id),epoch INTEGER,provider TEXT,state TEXT,remote TEXT,turn TEXT,account TEXT,input TEXT,body TEXT,UNIQUE(requirement,epoch), _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_events(seq BIGSERIAL PRIMARY KEY,project TEXT,request TEXT,attempt TEXT,at TEXT,kind TEXT,"eventKey" TEXT,body TEXT,UNIQUE(attempt,"eventKey"), _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_commands(id TEXT PRIMARY KEY,project TEXT,op TEXT,hash TEXT,created TEXT,body TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_outbox(attempt TEXT PRIMARY KEY REFERENCES bp_attempts(id),status TEXT NOT NULL,at TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_grants(id TEXT PRIMARY KEY,project TEXT,attempt TEXT,hash TEXT,until TEXT,withdrawn TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_provider(provider TEXT PRIMARY KEY,at TEXT,body TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_tool_checks(id TEXT PRIMARY KEY,project TEXT,state TEXT,body TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_native_plans(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id),state TEXT,resource TEXT,created TEXT,updated TEXT,body TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_native_log(seq BIGSERIAL PRIMARY KEY,job TEXT,at TEXT,kind TEXT,body TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_native_leases(resource TEXT PRIMARY KEY,job TEXT,generation INTEGER,secret TEXT,expires TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_native_heads(project TEXT PRIMARY KEY,job TEXT,hash TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_fw_runs(id TEXT PRIMARY KEY,project TEXT,created TEXT,state TEXT,body TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_upgrade_log(source TEXT PRIMARY KEY, at TEXT, "oldVersion" INTEGER, "newVersion" INTEGER, coverage TEXT, _bp_order BIGSERIAL UNIQUE);
CREATE TABLE bp_legacy(kind TEXT, id TEXT, digest TEXT, PRIMARY KEY(kind,id), _bp_order BIGSERIAL UNIQUE);
${sessionSchema}
CREATE UNIQUE INDEX bp_running_remote ON bp_attempts(provider,remote) WHERE remote IS NOT NULL AND state IN ('running','sending','stopping','unknown');
CREATE INDEX bp_request_inbox ON bp_requests(project,thread);
CREATE INDEX bp_threads_by_project ON bp_threads(project);
CREATE INDEX bp_turns_by_thread ON bp_turns(thread);
CREATE INDEX bp_watching ON bp_run_links(project,state);
`
