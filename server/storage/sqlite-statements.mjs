// Only this adapter owns SQL and schema installation. Values are always bound separately.
export const statements = {
  "requests.jointHead": ["one","SELECT a.id,a.state FROM bp_attempts a JOIN bp_session_turns t ON a.id=t.attempt JOIN bp_requests r ON t.request=r.id WHERE r.project=? AND r.thread=? AND (json_extract(r.body,'$.branch') IS NOT NULL OR json_extract(r.body,'$.sideKind') IN ('answer','forward')) ORDER BY r.rowid DESC LIMIT 1"],
  "requests.side": ["all","SELECT a.body FROM bp_requests r JOIN bp_session_turns t ON t.request=r.id JOIN bp_attempts a ON a.id=t.attempt WHERE r.project=? AND r.thread=? AND json_extract(r.body,'$.side')=? ORDER BY r.rowid"],
  "requests.shared": ["all","SELECT body FROM bp_requests WHERE project=? AND thread=? AND json_extract(body,'$.shared') IS NOT NULL ORDER BY rowid"],
  "requests.sideBusy": ["one","SELECT a.state FROM bp_attempts a JOIN bp_session_turns t ON a.id=t.attempt JOIN bp_requests r ON t.request=r.id WHERE r.project=? AND r.thread=? AND json_extract(r.body,'$.side') IS NOT NULL AND json_extract(r.body,'$.sideKind')<>'private' AND a.state IN ('queued','sending','running','stopping','paused','unknown') LIMIT 1"],
  "requests.branches": ["all","SELECT a.body FROM bp_requests r JOIN bp_session_turns t ON t.request=r.id JOIN bp_attempts a ON a.id=t.attempt WHERE r.project=? AND r.thread=? AND json_extract(r.body,'$.branch')=? ORDER BY r.rowid"],
  "requests.groupBusy": ["one","SELECT json_extract(r.body,'$.branch') AS parent,a.state FROM bp_attempts a JOIN bp_session_turns t ON t.attempt=a.id JOIN bp_requests r ON r.id=t.request WHERE r.project=? AND r.thread=? AND a.state IN ('queued','paused','sending','running','stopping','unknown') AND json_extract(r.body,'$.branch') IS NOT NULL ORDER BY r.rowid LIMIT 1"],
  "requests.checks": ["all","SELECT body FROM bp_requests WHERE project=? AND thread=? AND json_extract(body,'$.group.kind')='check' AND json_extract(body,'$.side') IS NULL AND json_extract(body,'$.branch') IS NULL ORDER BY rowid DESC"],
  "requests.firstGroup": ["one","SELECT body FROM bp_requests WHERE project=? AND thread=? AND json_extract(body,'$.group') IS NOT NULL ORDER BY rowid LIMIT 1"],
  "sessions.insert": ["sql","INSERT INTO bp_sessions(slot,project,thread,provider,participant,purpose,lane,identity_key,profile_digest,scope_digest,route,generation,native_hash,opened) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)"],
  "sessions.link": ["sql","INSERT INTO bp_session_turns(attempt,request,slot,position_no,prior,epoch,ownership) VALUES(?,?,?,?,?,?,?)"],
  "sessions.history": ["all","SELECT a.body,q.body AS task,r.body AS req FROM bp_attempts a JOIN bp_requirements q ON q.id=a.requirement JOIN bp_requests r ON r.id=q.request LEFT JOIN bp_session_turns t ON t.attempt=a.id WHERE t.attempt IS NULL AND q.role='dialog' ORDER BY a.rowid"],
  "sessions.generation": ["one","SELECT coalesce(max(generation),0) AS n FROM bp_sessions WHERE route=?"],
  "sessions.bound": ["one","SELECT t.*,s.*,a.state FROM bp_session_turns t LEFT JOIN bp_sessions s ON s.slot=t.slot JOIN bp_attempts a ON a.id=t.attempt WHERE t.attempt=?"],
  "sessions.newest": ["one","SELECT t.attempt FROM bp_session_turns t WHERE t.slot=? ORDER BY t.position_no DESC LIMIT 1"],
  "sessions.native": ["one","SELECT slot FROM bp_sessions WHERE native_hash=?"],
  "sessions.identify": ["sql","UPDATE bp_sessions SET native_hash=? WHERE slot=? AND (native_hash IS NULL OR native_hash=?)"],
  "sessions.latest": ["one","SELECT a.body,r.body AS req,t.slot,t.ownership,t.position_no,s.generation,s.purpose,s.scope_digest,s.profile_digest,s.native_hash FROM bp_session_turns t JOIN bp_sessions s ON s.slot=t.slot JOIN bp_attempts a ON a.id=t.attempt JOIN bp_requests r ON r.id=t.request WHERE s.project=? AND s.thread=? AND s.provider=? AND s.participant=? AND s.identity_key=? AND s.lane=? AND (s.purpose=? OR (s.purpose='tool' AND a.state IN ('queued','paused','sending','running','stopping','unknown'))) ORDER BY t.rowid DESC LIMIT 1"],
  "sessions.timeline": ["all","SELECT a.body,t.ownership,s.slot,s.generation,s.purpose,t.position_no FROM bp_session_turns t JOIN bp_sessions s ON s.slot=t.slot JOIN bp_attempts a ON a.id=t.attempt JOIN bp_requests r ON r.id=t.request WHERE r.project=? AND r.thread=? AND s.project=r.project AND s.thread=r.thread AND s.participant=s.provider AND s.lane='main' AND s.purpose IN ('main','tool') ORDER BY t.rowid"],
  "sessions.switching": ["one","SELECT a.id FROM bp_attempts a JOIN bp_session_turns t ON t.attempt=a.id JOIN bp_requests r ON t.request=r.id WHERE r.project=? AND a.state IN ('queued','paused','sending','running','stopping','unknown') AND json_extract(a.body,'$.handoff') IS NOT NULL LIMIT 1"],
  "sessions.outline": ["all","SELECT t.attempt,t.ownership,a.state,a.epoch FROM bp_session_turns t JOIN bp_attempts a ON a.id=t.attempt JOIN bp_requests r ON r.id=t.request WHERE r.project=? AND r.thread=? AND t.slot IS NULL ORDER BY t.rowid DESC"],
  'agenda.nativeDecisions': [
    'all',
    "SELECT a.project,a.id,a.state,a.updated,json_extract(a.body,'$.seq') AS seq,json_extract(a.body,'$.scope.order') AS request,json_extract(a.body,'$.digest') AS digest,json_extract(a.body,'$.grant.expires') AS expires FROM bp_native_plans a WHERE a.state IN ('uncertain','split','approved') OR (a.state='proposed' AND json_extract(a.body,'$.scope.order') IS NOT NULL)",
  ],
  'agenda.unknownAttempts': [
    'all',
    "SELECT a.id,a.provider,a.epoch,q.id AS item,q.role,json_extract(q.body,'$.title') AS title,r.project,r.thread,r.id AS request,b.archived FROM bp_attempts a JOIN bp_requirements q ON q.id=a.requirement JOIN bp_requests r ON r.id=q.request JOIN bp_threads b ON b.id=r.thread AND b.project=r.project WHERE a.provider IN ('codex','claude','workbuddy') AND a.state='unknown' AND a.epoch=q.epoch",
  ],
  'agenda.verifiedSignalProjects': [
    'all',
    "SELECT DISTINCT r.project FROM bp_requests r JOIN bp_requirements q ON q.request=r.id WHERE q.role='signal' AND q.provider='codex' AND q.state='verified'",
  ],
  'attempts.activeRemote': [
    'one',
    "SELECT id FROM bp_attempts WHERE remote=? AND provider='codex' AND state IN ('queued','paused','running','stopping','sending','unknown')",
  ],
  'attempts.byEpoch': ['one', 'SELECT body FROM bp_attempts WHERE requirement=? AND epoch=?'],
  'attempts.byId': ['one', 'SELECT body FROM bp_attempts WHERE id=?'],
  'attempts.forItem': ['all', 'SELECT body FROM bp_attempts WHERE requirement=? ORDER BY epoch DESC'],
  'attempts.inProject': [
    'one',
    'SELECT a.body FROM bp_attempts a JOIN bp_requirements q ON a.requirement=q.id JOIN bp_requests r ON q.request=r.id WHERE r.project=? AND a.id=?',
  ],
  'attempts.interrupted': [
    'all',
    "SELECT body FROM bp_attempts WHERE state IN ('running','sending','stopping','queued') OR (state='paused' AND json_extract(body,'$.branch') IS NOT NULL) ORDER BY rowid",
  ],
  'attempts.latestForItem': ['one', 'SELECT body FROM bp_attempts WHERE requirement=? ORDER BY epoch DESC LIMIT 1'],
  'attempts.returnedEvidence': [
    'all',
    "SELECT q.body AS item,a.body AS attempt,r.body AS req FROM bp_requests r JOIN bp_requirements q ON q.request=r.id JOIN bp_attempts a ON ((a.requirement=q.id AND a.epoch=q.epoch) OR (q.epoch=0 AND a.id=json_extract(q.body,'$.inherited.attempt'))) WHERE r.project=? AND q.role IN ('datasheet','signal') AND a.state='returned' AND NOT EXISTS (SELECT 1 FROM bp_requests newer WHERE newer.project=r.project AND json_extract(newer.body,'$.revision.parent')=r.id) ORDER BY r.rowid DESC",
  ],
  'attempts.save': [
    'sql',
    'INSERT INTO bp_attempts VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,remote=excluded.remote,turn=excluded.turn,account=excluded.account,body=excluded.body',
  ],
  'attempts.unboundRemote': [
    'one',
    "SELECT body FROM bp_attempts WHERE remote=? AND account=? AND provider='codex' AND json_extract(body,'$.binding') IS NULL ORDER BY rowid DESC LIMIT 1",
  ],
  'checks.interrupted': ['all', "SELECT body FROM bp_tool_checks WHERE state='running' ORDER BY rowid"],
  'checks.latest': ['one', 'SELECT body FROM bp_tool_checks WHERE project=? ORDER BY rowid DESC LIMIT 1'],
  'checks.save': ['sql', 'INSERT OR REPLACE INTO bp_tool_checks VALUES(?,?,?,?)'],
  'commands.complete': ['sql', 'INSERT INTO bp_commands VALUES(?,?,?,?,?,?)'],
  'commands.hashOf': ['one', 'SELECT hash FROM bp_commands WHERE id=?'],
  'commands.record': ['one', 'SELECT * FROM bp_commands WHERE id=?'],
  'copies.check': ['sql', "UPDATE jobs SET state='checked' WHERE ticket=? AND state='staged'"],
  'copies.forApproval': ['one', 'SELECT * FROM jobs WHERE approval=? AND project=? ORDER BY rowid LIMIT 1'],
  'copies.inProgress': [
    'one',
    "SELECT ticket FROM jobs WHERE project=? AND state IN ('staged','checked') ORDER BY rowid LIMIT 1",
  ],
  'copies.interrupted': ['all', "SELECT * FROM jobs WHERE state IN ('staged','checked') ORDER BY rowid"],
  'copies.publish': ['sql', "UPDATE jobs SET state='published' WHERE ticket=? AND state='checked'"],
  'copies.quarantine': ['sql', 'UPDATE jobs SET state=? WHERE ticket=?'],
  'copies.stage': ['sql', "INSERT INTO jobs VALUES(?,?,?,?,?,'staged')"],
  'events.attemptHistory': [
    'all',
    "SELECT * FROM bp_events WHERE project=? AND attempt=? AND kind!='delta' ORDER BY seq",
  ],
  'events.recordOnce': [
    'sql',
    'INSERT OR IGNORE INTO bp_events(project,request,attempt,at,kind,eventKey,body) VALUES(?,?,?,?,?,?,?)',
  ],
  'events.since': [
    'all',
    "SELECT e.* FROM bp_events e JOIN bp_requests r ON r.id=e.request WHERE e.project=? AND r.thread=? AND e.seq>? AND json_extract(r.body,'$.side') IS NULL ORDER BY seq LIMIT 400",
  ],
  'firmware.buildInProgress': ['one', "SELECT id FROM bp_fw_runs WHERE state='building'"],
  'firmware.failed': [
    'all',
    "SELECT body FROM bp_fw_runs WHERE project=? AND state='failed' ORDER BY rowid DESC LIMIT 150",
  ],
  'firmware.find': ['one', 'SELECT body FROM bp_fw_runs WHERE project=? AND id=?'],
  'firmware.inReview': [
    'all',
    "SELECT body FROM bp_fw_runs WHERE project=? AND state='review' ORDER BY rowid DESC LIMIT 80",
  ],
  'firmware.interrupted': [
    'all',
    "SELECT body FROM bp_fw_runs WHERE state IN ('approved','building') ORDER BY rowid",
  ],
  'firmware.recent': ['all', 'SELECT body FROM bp_fw_runs WHERE project=? ORDER BY rowid DESC LIMIT 60'],
  'firmware.save': [
    'sql',
    'INSERT INTO bp_fw_runs VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,body=excluded.body',
  ],
  'grants.issue': ['sql', 'INSERT INTO bp_grants VALUES(?,?,?,?,?,NULL)'],
  'grants.valid': [
    'one',
    'SELECT id FROM bp_grants WHERE attempt=? AND project=? AND withdrawn IS NULL AND until>? AND hash=?',
  ],
  'grants.withdraw': ['sql', 'UPDATE bp_grants SET withdrawn=coalesce(withdrawn,?) WHERE attempt=?'],
  'native.claimTarget': ['sql','INSERT INTO options(key,json) VALUES(?,?) ON CONFLICT(key) DO NOTHING'],
  'native.exchangeTarget': ['sql','UPDATE options SET json=? WHERE key=? AND json=?'],
  'native.acquire': ['sql', 'INSERT OR REPLACE INTO bp_native_leases VALUES(?,?,?,?,?)'],
  'native.activeJob': [
    'one',
    'SELECT j.id FROM bp_native_leases l JOIN bp_native_plans j ON j.id=l.job WHERE j.project=?',
  ],
  'native.currentRevision': ['one', 'SELECT job,hash FROM bp_native_heads WHERE project=?'],
  'native.hasLinkedOrder': [
    'one',
    "SELECT 1 FROM bp_native_plans WHERE project=? AND json_extract(body,'$.scope.linked')=? AND json_extract(body,'$.scope.order') IS NOT NULL AND state NOT IN ('revoked','blocked','quarantine','stale')",
  ],
  'native.hasSplitReview': [
    'one',
    "SELECT 1 FROM bp_native_plans WHERE project=? AND json_extract(body,'$.sourceJob')=? AND state IN ('review','split')",
  ],
  'native.head': ['one', 'SELECT * FROM bp_native_heads WHERE project=?'],
  'native.headJob': ['one', 'SELECT job FROM bp_native_heads WHERE project=?'],
  'native.history': ['all', 'SELECT * FROM bp_native_log WHERE job=? ORDER BY seq'],
  'native.interrupted': [
    'all',
    "SELECT body FROM bp_native_plans WHERE state IN ('approved','staging','applying','saving','reopening','verifying') ORDER BY rowid",
  ],
  'native.lease': ['one', 'SELECT * FROM bp_native_leases WHERE resource=?'],
  'native.leaseForJob': ['one', 'SELECT job FROM bp_native_leases WHERE job=?'],
  'native.plan': ['one', 'SELECT body FROM bp_native_plans WHERE project=? AND id=?'],
  'native.recent': ['all', 'SELECT body FROM bp_native_plans WHERE project=? ORDER BY rowid DESC LIMIT 60'],
  'native.record': ['sql', 'INSERT INTO bp_native_log(job,at,kind,body) VALUES(?,?,?,?)'],
  'native.release': [
    'sql',
    'UPDATE bp_native_leases SET job=NULL,secret=NULL WHERE resource=? AND job=? AND generation=?',
  ],
  'native.removeHead': ['sql', 'DELETE FROM bp_native_heads WHERE project=?'],
  'native.save': [
    'sql',
    'INSERT INTO bp_native_plans VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,updated=excluded.updated,body=excluded.body',
  ],
  'native.saveHead': ['sql', 'INSERT OR REPLACE INTO bp_native_heads VALUES(?,?,?)'],
  'native.unsettled': [
    'one',
    "SELECT id FROM bp_native_plans WHERE project=? AND state IN ('staging','applying','saving','reopening','verifying','uncertain')",
  ],
  'projects.create': ['sql', 'INSERT INTO projects VALUES(?,?,?)'],
  'projects.events': ['all', 'SELECT * FROM events WHERE project=? ORDER BY seq DESC LIMIT 200'],
  'projects.lastEvent': ['one', 'SELECT seq,time,kind,note FROM events WHERE project=? ORDER BY seq DESC LIMIT 1'],
  'projects.list': [
    'all',
    "SELECT id,seq,json_extract(json,'$.name') AS name,json_extract(json,'$.rev') AS rev,json_extract(json,'$.board') AS board,json_extract(json,'$.slot') AS slot,coalesce(json_extract(json,'$.family'),id) AS family,json_extract(json,'$.variant') AS variant,json_extract(json,'$.parent') AS parent,CASE WHEN json_extract(json,'$.rebind.ref') IS NOT NULL THEN 'binding' WHEN json_extract(json,'$.g.readOnly') IS NULL AND json_extract(json,'$.g.ref') IS NOT NULL AND json_extract(json,'$.g.frame') IS NULL THEN 'basis' ELSE json_extract(json,'$.pending.state') END AS state,CASE WHEN json_extract(json,'$.pending.action.kind')='silk' THEN json_extract(json,'$.g.ref') ELSE json_extract(json,'$.pending.action.ref') END AS focus,json_extract(json,'$.pending.action.ref') AS target,json_extract(json,'$.pending.action.to') AS x,json_extract(json,'$.pending.source') AS reason,coalesce(json_array_length(json,'$.parked'),0) AS parked FROM projects ORDER BY rowid",
  ],
  'projects.read': ['one', 'SELECT json FROM projects WHERE id=?'],
  'projects.record': ['sql', 'INSERT INTO events(project,time,kind,note,hash) VALUES(?,?,?,?,?)'],
  'projects.revision': ['one', 'SELECT seq FROM projects WHERE id=?'],
  'projects.update': ['sql', 'UPDATE projects SET json=?,seq=? WHERE id=? AND seq=?'],
  'providers.clearCodex': ['sql', "DELETE FROM bp_provider WHERE provider='codex'"],
  'providers.clearRemote': [
    'sql',
    "DELETE FROM bp_provider WHERE provider IN ('codex','claude','workbuddy-cloud','workbuddy-local')",
  ],
  'providers.codexProfile': ['one', "SELECT body FROM bp_provider WHERE provider='codex'"],
  'providers.codexStatus': ['one', "SELECT * FROM bp_provider WHERE provider='codex'"],
  'providers.list': ['all', 'SELECT * FROM bp_provider ORDER BY rowid'],
  'providers.profile': ['one', 'SELECT * FROM bp_provider WHERE provider=?'],
  'providers.save': ['sql', 'INSERT OR REPLACE INTO bp_provider VALUES(?,?,?)'],
  'queue.changeStatus': ['sql', 'UPDATE bp_outbox SET status=? WHERE attempt=?'],
  'queue.close': ['sql', "UPDATE bp_outbox SET status='closed' WHERE attempt=?"],
  'queue.enqueue': ['sql', 'INSERT INTO bp_outbox VALUES(?,?,?)'],
  'queue.markClaimed': ['sql', "UPDATE bp_outbox SET status='sent' WHERE attempt=? AND status='queued'"],
  'queue.nextQueued': [
    'one',
    "SELECT a.id,a.body FROM bp_outbox o JOIN bp_attempts a ON a.id=o.attempt WHERE o.status='queued' AND a.state='queued' AND (SELECT count(*) FROM bp_attempts WHERE state IN ('sending','running','stopping'))<2 ORDER BY o.rowid LIMIT 1",
  ],
  'requests.afterOrder': [
    'one',
    "SELECT body FROM bp_requests WHERE project=? AND thread=? AND json_extract(body,'$.nativeOrder.previous')=? ORDER BY rowid DESC LIMIT 1",
  ],
  'requests.byProject': ['one', 'SELECT body FROM bp_requests WHERE id=? AND project=?'],
  'requests.countInThread': ['one', "SELECT count(*) n FROM bp_requests WHERE project=? AND thread=? AND json_extract(body,'$.branch') IS NULL AND json_extract(body,'$.side') IS NULL"],
  'requests.create': ['sql', 'INSERT INTO bp_requests VALUES(?,?,?,?,?,?)'],
  'requests.forItem': [
    'one',
    'SELECT r.id AS id FROM bp_requests r JOIN bp_requirements q ON q.request=r.id WHERE q.id=? AND r.project=? AND r.thread=?',
  ],
  'requests.fromPreview': [
    'one',
    "SELECT 1 FROM bp_requests WHERE project=? AND json_extract(body,'$.nativeOrder.preview')=?",
  ],
  'requests.inConversation': ['one', 'SELECT body FROM bp_requests WHERE project=? AND thread=? AND id=?'],
  'requests.inbox': ['all', "SELECT body FROM bp_requests WHERE project=? AND thread=? AND json_extract(body,'$.branch') IS NULL AND json_extract(body,'$.side') IS NULL ORDER BY rowid DESC LIMIT ?"],
  'requests.linked': ['one', 'SELECT body FROM bp_requests WHERE project=? AND id=?'],
  'requests.lastCalculation': [
    'one',
    "SELECT r.body AS request,q.body AS task,a.body AS attempt FROM bp_requests r JOIN bp_requirements q ON q.request=r.id JOIN bp_attempts a ON a.requirement=q.id AND a.epoch=q.epoch WHERE r.project=? AND r.thread=? AND q.role='procurement' AND a.state='returned' ORDER BY coalesce(json_extract(a.body,'$.ended'),r.at) DESC,a.rowid DESC LIMIT 1",
  ],
  'requests.byEstimate': [
    'one',
    "SELECT id FROM bp_requests WHERE project=? AND thread=? AND json_extract(body,'$.estimate.turn')=?",
  ],
  'requests.recent': [
    'all',
    "SELECT body FROM bp_requests WHERE project=? AND thread=? AND json_extract(body,'$.branch') IS NULL AND json_extract(body,'$.side') IS NULL ORDER BY rowid DESC LIMIT 15",
  ],
  'requests.searchIndex': [
    'all',
    "SELECT r.id,r.thread,r.at,json_extract(r.body,'$.plan.source') AS original,b.title,b.archived FROM bp_requests r JOIN bp_threads b ON b.id=r.thread WHERE r.project=? AND json_extract(r.body,'$.branch') IS NULL AND json_extract(r.body,'$.side') IS NULL ORDER BY r.rowid DESC",
  ],
  'requests.successor': [
    'one',
    "SELECT id FROM bp_requests WHERE project=? AND json_extract(body,'$.revision.parent')=?",
  ],
  'requests.threadOf': ['one', 'SELECT thread FROM bp_requests WHERE project=? AND id=?'],
  'requirements.byRole': ['one', 'SELECT id FROM bp_requirements WHERE request=? AND role=? AND provider=?'],
  'requirements.forRequest': ['all', 'SELECT body FROM bp_requirements WHERE request=? ORDER BY rowid'],
  'requirements.inProject': [
    'one',
    'SELECT q.body FROM bp_requirements q JOIN bp_requests r ON q.request=r.id WHERE q.id=? AND r.project=?',
  ],
  'requirements.save': [
    'sql',
    'INSERT INTO bp_requirements VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET epoch=excluded.epoch,state=excluded.state,provider=excluded.provider,input=excluded.input,body=excluded.body',
  ],
  'schema.availableForAgenda': [
    'all',
    "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('bp_requests','bp_attempts','bp_native_plans','bp_threads','bp_requirements')",
  ],
  'schema.currentLedger': ['one', 'SELECT * FROM bp_versions WHERE version=6'],
  'schema.hasFirmware': ['one', "SELECT name FROM sqlite_master WHERE type='table' AND name='bp_fw_runs'"],
  'schema.installChecks': [
    'exec',
    `CREATE TABLE IF NOT EXISTS bp_tool_checks(id TEXT PRIMARY KEY,project TEXT,state TEXT,body TEXT)`,
  ],
  'schema.installCore': [
    'exec',
    `PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA synchronous=FULL;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,seq INTEGER,json TEXT);
    CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,project TEXT,time TEXT,kind TEXT,note TEXT,hash TEXT);
    CREATE TABLE IF NOT EXISTS jobs(ticket TEXT PRIMARY KEY,project TEXT,seq INTEGER,approval TEXT,hash TEXT,state TEXT);
    CREATE TABLE IF NOT EXISTS options(key TEXT PRIMARY KEY,json TEXT);`,
  ],
  'schema.installFirmware': [
    'exec',
    `CREATE TABLE IF NOT EXISTS bp_fw_runs(id TEXT PRIMARY KEY,project TEXT,created TEXT,state TEXT,body TEXT);`,
  ],
  'schema.installLedger': [
    'exec',
    `CREATE TABLE IF NOT EXISTS bp_versions(version INTEGER PRIMARY KEY,at TEXT,snapshot TEXT);
    CREATE TABLE IF NOT EXISTS bp_requests(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id),thread TEXT REFERENCES bp_threads(id),baseline TEXT,at TEXT,body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS bp_request_inbox ON bp_requests(project,thread);
    CREATE INDEX IF NOT EXISTS bp_request_successor ON bp_requests(project,json_extract(body,'$.revision.parent'));
    CREATE INDEX IF NOT EXISTS bp_request_child ON bp_requests(project,json_extract(body,'$.nativeOrder.previous'));
    CREATE TABLE IF NOT EXISTS bp_requirements(id TEXT PRIMARY KEY,request TEXT NOT NULL REFERENCES bp_requests(id),role TEXT,provider TEXT,epoch INTEGER,state TEXT,input TEXT,body TEXT,UNIQUE(request,role,provider));
    CREATE TABLE IF NOT EXISTS bp_attempts(id TEXT PRIMARY KEY,requirement TEXT REFERENCES bp_requirements(id),epoch INTEGER,provider TEXT,state TEXT,remote TEXT,turn TEXT,account TEXT,input TEXT,body TEXT,UNIQUE(requirement,epoch));
    CREATE TABLE IF NOT EXISTS bp_sessions(
      slot TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), thread TEXT NOT NULL REFERENCES bp_threads(id),
      provider TEXT NOT NULL, participant TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN ('main','private','joint','tool')),
      lane TEXT NOT NULL, identity_key TEXT NOT NULL, profile_digest TEXT NOT NULL, scope_digest TEXT NOT NULL,
      route TEXT NOT NULL, generation INTEGER NOT NULL CHECK(generation>0), native_hash TEXT UNIQUE, opened TEXT NOT NULL,
      UNIQUE(route,generation));
    CREATE INDEX IF NOT EXISTS bp_sessions_lookup ON bp_sessions(project,thread,provider,participant,identity_key,lane,purpose);
    CREATE TABLE IF NOT EXISTS bp_session_turns(
      attempt TEXT PRIMARY KEY REFERENCES bp_attempts(id), request TEXT NOT NULL REFERENCES bp_requests(id),
      slot TEXT REFERENCES bp_sessions(slot), position_no INTEGER NOT NULL CHECK(position_no>0),
      prior TEXT UNIQUE REFERENCES bp_attempts(id), epoch INTEGER NOT NULL, ownership TEXT NOT NULL CHECK(ownership IN ('bound','legacy','ambiguous','restored')),
      UNIQUE(slot,position_no),CHECK((slot IS NULL AND ownership='ambiguous') OR (slot IS NOT NULL AND ownership<>'ambiguous')));
    CREATE UNIQUE INDEX IF NOT EXISTS bp_running_remote ON bp_attempts(provider,remote) WHERE remote IS NOT NULL AND state IN ('running','sending','stopping','unknown');
    CREATE TABLE IF NOT EXISTS bp_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,project TEXT,request TEXT,attempt TEXT,at TEXT,kind TEXT,eventKey TEXT,body TEXT,UNIQUE(attempt,eventKey));
    CREATE TABLE IF NOT EXISTS bp_commands(id TEXT PRIMARY KEY,project TEXT,op TEXT,hash TEXT,created TEXT,body TEXT);
    CREATE TABLE IF NOT EXISTS bp_outbox(attempt TEXT PRIMARY KEY REFERENCES bp_attempts(id),status TEXT NOT NULL,at TEXT);
    CREATE TABLE IF NOT EXISTS bp_grants(id TEXT PRIMARY KEY,project TEXT,attempt TEXT,hash TEXT,until TEXT,withdrawn TEXT);
    CREATE TABLE IF NOT EXISTS bp_provider(provider TEXT PRIMARY KEY,at TEXT,body TEXT);`,
  ],
  'schema.installNative': [
    'exec',
    `CREATE TABLE IF NOT EXISTS bp_native_plans(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id),state TEXT,resource TEXT,created TEXT,updated TEXT,body TEXT);
    CREATE TABLE IF NOT EXISTS bp_native_log(seq INTEGER PRIMARY KEY AUTOINCREMENT,job TEXT,at TEXT,kind TEXT,body TEXT);
    CREATE TABLE IF NOT EXISTS bp_native_leases(resource TEXT PRIMARY KEY,job TEXT,generation INTEGER,secret TEXT,expires TEXT);
    CREATE TABLE IF NOT EXISTS bp_native_heads(project TEXT PRIMARY KEY,job TEXT,hash TEXT);`,
  ],
  'schema.installThreads': [
    'exec',
    `CREATE TABLE IF NOT EXISTS bp_threads( id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), kind TEXT NOT NULL, title TEXT NOT NULL, created TEXT, updated TEXT, ui TEXT NOT NULL, version INTEGER DEFAULT 0, pinned INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, unread INTEGER DEFAULT 0 );
    CREATE INDEX IF NOT EXISTS bp_threads_by_project ON bp_threads(project);
    CREATE TABLE IF NOT EXISTS bp_turns( id TEXT PRIMARY KEY, thread TEXT NOT NULL REFERENCES bp_threads(id), at TEXT NOT NULL, body TEXT NOT NULL );
    CREATE INDEX IF NOT EXISTS bp_turns_by_thread ON bp_turns(thread);
    CREATE TABLE IF NOT EXISTS bp_run_links( project TEXT NOT NULL, thread TEXT NOT NULL REFERENCES bp_threads(id), turn TEXT NOT NULL REFERENCES bp_turns(id), run TEXT NOT NULL, round INTEGER NOT NULL, input TEXT, state TEXT NOT NULL, resultHash TEXT, PRIMARY KEY(turn,run,round) );
    CREATE INDEX IF NOT EXISTS bp_watching ON bp_run_links(project,state);`,
  ],
  'schema.markCurrent': ['exec', `PRAGMA user_version=6`],
  'schema.recordVersion': ['sql', 'INSERT INTO bp_versions VALUES(?,?,?)'],
  'settings.read': ['one', 'SELECT json FROM options WHERE key=?'],
  'settings.write': ['sql', 'INSERT OR REPLACE INTO options VALUES(?,?)'],
  'threads.activity': ['sql', 'UPDATE bp_threads SET updated=?, unread=? WHERE id=?'],
  'threads.append': ['sql', 'INSERT INTO bp_turns(id,thread,at,body) VALUES (?,?,?,?)'],
  'threads.archiveStatus': ['one', 'SELECT archived FROM bp_threads WHERE project=? AND id=?'],
  'threads.checkpoint': ['one', 'SELECT * FROM bp_threads WHERE id=? AND project=?'],
  'threads.create': ['sql', 'INSERT INTO bp_threads(id,project,kind,title,created,updated,ui) VALUES(?,?,?,?,?,?,?)'],
  'threads.editable': ['one', 'SELECT id,version FROM bp_threads WHERE id=? AND project=? AND archived=0'],
  'threads.find': ['one', 'SELECT id FROM bp_threads WHERE id=? AND project=?'],
  'threads.finishPlan': [
    'sql',
    "UPDATE bp_threads SET ui=json_set(ui,'$.draft','','$.refs',json('[]')),version=version+1,updated=?,title=CASE WHEN title='新对话' THEN ? ELSE title END WHERE id=? AND version=?",
  ],
  'threads.first': ['one', 'SELECT id FROM bp_threads WHERE project=? ORDER BY rowid LIMIT 1'],
  'threads.history': ['all', 'SELECT body FROM bp_turns WHERE thread=? ORDER BY rowid'],
  'threads.inProject': ['one', 'SELECT id FROM bp_threads WHERE project=? AND id=?'],
  'threads.latest': [
    'one',
    'SELECT id FROM bp_threads WHERE project=? AND archived=0 ORDER BY updated DESC,rowid DESC LIMIT 1',
  ],
  'threads.latestByKind': [
    'one',
    'SELECT id FROM bp_threads WHERE project=? AND kind=? AND archived=0 ORDER BY updated DESC,rowid DESC LIMIT 1',
  ],
  'threads.linkRun': [
    'sql',
    'INSERT INTO bp_run_links(project,thread,turn,run,round,input,state,resultHash) VALUES (?,?,?,?,?,?,?,?)',
  ],
  'threads.list': [
    'all',
    'SELECT id,project,kind,title,created,updated,pinned,archived,unread FROM bp_threads ORDER BY pinned DESC,rowid',
  ],
  'threads.live': ['one', 'SELECT id FROM bp_threads WHERE project=? AND id=? AND archived=0'],
  'threads.markRead': ['sql', 'UPDATE bp_threads SET unread=0 WHERE id=?'],
  'threads.markUnread': ['sql', 'UPDATE bp_threads SET updated=?,unread=1 WHERE id=?'],
  'threads.notify': [
    'sql',
    'UPDATE bp_threads SET updated=?,unread=CASE WHEN ?=id THEN unread ELSE 1 END WHERE id=?',
  ],
  'threads.openKind': ['one', 'SELECT id,kind FROM bp_threads WHERE project=? AND id=? AND archived=0'],
  'threads.pendingRuns': [
    'all',
    "SELECT * FROM bp_run_links WHERE project=? AND state IN ('running','ready','missing') ORDER BY rowid",
  ],
  'threads.read': ['one', 'SELECT * FROM bp_threads WHERE project=? AND id=?'],
  'threads.recordRun': ['sql', 'UPDATE bp_run_links SET state=?, resultHash=? WHERE turn=? AND run=? AND round=?'],
  'threads.rename': ['sql', 'UPDATE bp_threads SET title=? WHERE id=?'],
  'threads.reopen': ['sql', 'UPDATE bp_threads SET archived=0 WHERE id=? AND project=?'],
  'threads.runStates': ['all', 'SELECT thread,state FROM bp_run_links WHERE project=? ORDER BY rowid DESC'],
  'threads.saveDraft': ['sql', 'UPDATE bp_threads SET ui=?, version=version+1 WHERE id=? AND version=?'],
  'threads.toggleArchive': ['sql', 'UPDATE bp_threads SET archived=1-archived WHERE id=?'],
  'threads.togglePin': ['sql', 'UPDATE bp_threads SET pinned=1-pinned WHERE id=?'],
  'threads.touch': ['sql', 'UPDATE bp_threads SET updated=? WHERE id=?'],
  'threads.turn': ['one', 'SELECT body FROM bp_turns WHERE id=? AND thread=?'],
}
