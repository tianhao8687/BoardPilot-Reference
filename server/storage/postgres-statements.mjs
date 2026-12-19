// PostgreSQL operations use native parameters. No run-time SQL rewriting.
export const statements={
  "requests.jointHead": ["one","SELECT a.id,a.state FROM bp_attempts a JOIN bp_session_turns t ON a.id=t.attempt JOIN bp_requests r ON t.request=r.id WHERE r.project=$1 AND r.thread=$2 AND ((r.body::json #>> '{branch}') IS NOT NULL OR (r.body::json #>> '{sideKind}') IN ('answer','forward')) ORDER BY r._bp_order DESC LIMIT 1"],
  "requests.side": ["all","SELECT a.body FROM bp_requests r JOIN bp_session_turns t ON t.request=r.id JOIN bp_attempts a ON a.id=t.attempt WHERE r.project=$1 AND r.thread=$2 AND (r.body::json #>> '{side}')=$3 ORDER BY r._bp_order"],
  "requests.shared": ["all","SELECT body FROM bp_requests WHERE project=$1 AND thread=$2 AND (body::json #>> '{shared}') IS NOT NULL ORDER BY _bp_order"],
  "requests.sideBusy": ["one","SELECT a.state FROM bp_attempts a JOIN bp_session_turns t ON a.id=t.attempt JOIN bp_requests r ON t.request=r.id WHERE r.project=$1 AND r.thread=$2 AND (r.body::json #>> '{side}') IS NOT NULL AND (r.body::json #>> '{sideKind}')<>'private' AND a.state IN ('queued','sending','running','stopping','paused','unknown') LIMIT 1"],
  "requests.branches": ["all","SELECT a.body FROM bp_requests r JOIN bp_session_turns t ON t.request=r.id JOIN bp_attempts a ON a.id=t.attempt WHERE r.project=$1 AND r.thread=$2 AND (r.body::json #>> '{branch}')=$3 ORDER BY r._bp_order"],
  "requests.groupBusy": ["one","SELECT (r.body::json #>> '{branch}') AS parent,a.state FROM bp_attempts a JOIN bp_session_turns t ON t.attempt=a.id JOIN bp_requests r ON r.id=t.request WHERE r.project=$1 AND r.thread=$2 AND a.state IN ('queued','paused','sending','running','stopping','unknown') AND (r.body::json #>> '{branch}') IS NOT NULL ORDER BY r._bp_order LIMIT 1"],
  "requests.checks": ["all","SELECT body FROM bp_requests WHERE project=$1 AND thread=$2 AND (body::json #>> '{group,kind}')='check' AND (body::json #>> '{side}') IS NULL AND (body::json #>> '{branch}') IS NULL ORDER BY _bp_order DESC"],
  "requests.firstGroup": ["one","SELECT body FROM bp_requests WHERE project=$1 AND thread=$2 AND (body::json #>> '{group}') IS NOT NULL ORDER BY _bp_order LIMIT 1"],
  "sessions.insert": ["sql","INSERT INTO bp_sessions(slot,project,thread,provider,participant,purpose,lane,identity_key,profile_digest,scope_digest,route,generation,native_hash,opened) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)"],
  "sessions.link": ["sql","INSERT INTO bp_session_turns(attempt,request,slot,position_no,prior,epoch,ownership) VALUES($1,$2,$3,$4,$5,$6,$7)"],
  "sessions.history": ["all","SELECT a.body,q.body AS task,r.body AS req FROM bp_attempts a JOIN bp_requirements q ON q.id=a.requirement JOIN bp_requests r ON r.id=q.request LEFT JOIN bp_session_turns t ON t.attempt=a.id WHERE t.attempt IS NULL AND q.role='dialog' ORDER BY a._bp_order"],
  "sessions.generation": ["one","SELECT coalesce(max(generation),0) AS n FROM bp_sessions WHERE route=$1"],
  "sessions.bound": ["one","SELECT t.*,s.*,a.state FROM bp_session_turns t LEFT JOIN bp_sessions s ON s.slot=t.slot JOIN bp_attempts a ON a.id=t.attempt WHERE t.attempt=$1"],
  "sessions.newest": ["one","SELECT t.attempt FROM bp_session_turns t WHERE t.slot=$1 ORDER BY t.position_no DESC LIMIT 1"],
  "sessions.native": ["one","SELECT slot FROM bp_sessions WHERE native_hash=$1"],
  "sessions.identify": ["sql","UPDATE bp_sessions SET native_hash=$1 WHERE slot=$2 AND (native_hash IS NULL OR native_hash=$3)"],
  "sessions.latest": ["one","SELECT a.body,r.body AS req,t.slot,t.ownership,t.position_no,s.generation,s.purpose,s.scope_digest,s.profile_digest,s.native_hash FROM bp_session_turns t JOIN bp_sessions s ON s.slot=t.slot JOIN bp_attempts a ON a.id=t.attempt JOIN bp_requests r ON r.id=t.request WHERE s.project=$1 AND s.thread=$2 AND s.provider=$3 AND s.participant=$4 AND s.identity_key=$5 AND s.lane=$6 AND (s.purpose=$7 OR (s.purpose='tool' AND a.state IN ('queued','paused','sending','running','stopping','unknown'))) ORDER BY t._bp_order DESC LIMIT 1"],
  "sessions.timeline": ["all","SELECT a.body,t.ownership,s.slot,s.generation,s.purpose,t.position_no FROM bp_session_turns t JOIN bp_sessions s ON s.slot=t.slot JOIN bp_attempts a ON a.id=t.attempt JOIN bp_requests r ON r.id=t.request WHERE r.project=$1 AND r.thread=$2 AND s.project=r.project AND s.thread=r.thread AND s.participant=s.provider AND s.lane='main' AND s.purpose IN ('main','tool') ORDER BY t._bp_order"],
  "sessions.switching": ["one","SELECT a.id FROM bp_attempts a JOIN bp_session_turns t ON t.attempt=a.id JOIN bp_requests r ON t.request=r.id WHERE r.project=$1 AND a.state IN ('queued','paused','sending','running','stopping','unknown') AND a.body::json->>'handoff' IS NOT NULL LIMIT 1"],
  "sessions.outline": ["all","SELECT t.attempt,t.ownership,a.state,a.epoch FROM bp_session_turns t JOIN bp_attempts a ON a.id=t.attempt JOIN bp_requests r ON r.id=t.request WHERE r.project=$1 AND r.thread=$2 AND t.slot IS NULL ORDER BY t._bp_order DESC"],
  "agenda.nativeDecisions": [
    "all",
    "SELECT a.project,a.id,a.state,a.updated,(a.body::json #>> '{seq}')::integer AS seq,(a.body::json #>> '{scope,order}') AS request,(a.body::json #>> '{digest}') AS digest,(a.body::json #>> '{grant,expires}') AS expires FROM bp_native_plans a WHERE a.state IN ('uncertain','split','approved') OR (a.state='proposed' AND (a.body::json #>> '{scope,order}') IS NOT NULL) ORDER BY a._bp_order"
  ],
  "agenda.unknownAttempts": [
    "all",
    "SELECT a.id,a.provider,a.epoch,q.id AS item,q.role,(q.body::json #>> '{title}') AS title,r.project,r.thread,r.id AS request,b.archived FROM bp_attempts a JOIN bp_requirements q ON q.id=a.requirement JOIN bp_requests r ON r.id=q.request JOIN bp_threads b ON b.id=r.thread AND b.project=r.project WHERE a.provider IN ('codex','claude','workbuddy') AND a.state='unknown' AND a.epoch=q.epoch ORDER BY a._bp_order"
  ],
  "agenda.verifiedSignalProjects": [
    "all",
    "SELECT DISTINCT r.project FROM bp_requests r JOIN bp_requirements q ON q.request=r.id WHERE q.role='signal' AND q.provider='codex' AND q.state='verified' ORDER BY r.project"
  ],
  "attempts.activeRemote": [
    "one",
    "SELECT id FROM bp_attempts WHERE remote=$1 AND provider='codex' AND state IN ('queued','paused','running','stopping','sending','unknown')"
  ],
  "attempts.byEpoch": [
    "one",
    "SELECT body FROM bp_attempts WHERE requirement=$1 AND epoch=$2"
  ],
  "attempts.byId": [
    "one",
    "SELECT body FROM bp_attempts WHERE id=$1"
  ],
  "attempts.forItem": [
    "all",
    "SELECT body FROM bp_attempts WHERE requirement=$1 ORDER BY epoch DESC"
  ],
  "attempts.inProject": [
    "one",
    "SELECT a.body FROM bp_attempts a JOIN bp_requirements q ON a.requirement=q.id JOIN bp_requests r ON q.request=r.id WHERE r.project=$1 AND a.id=$2"
  ],
  "attempts.interrupted": [
    "all",
    "SELECT body FROM bp_attempts WHERE state IN ('running','sending','stopping','queued') OR (state='paused' AND body::json #>> '{branch}' IS NOT NULL) ORDER BY _bp_order"
  ],
  "attempts.latestForItem": [
    "one",
    "SELECT body FROM bp_attempts WHERE requirement=$1 ORDER BY epoch DESC LIMIT 1"
  ],
  "attempts.returnedEvidence": [
    "all",
    "SELECT q.body AS item,a.body AS attempt,r.body AS req FROM bp_requests r JOIN bp_requirements q ON q.request=r.id JOIN bp_attempts a ON ((a.requirement=q.id AND a.epoch=q.epoch) OR (q.epoch=0 AND a.id=(q.body::json #>> '{inherited,attempt}'))) WHERE r.project=$1 AND q.role IN ('datasheet','signal') AND a.state='returned' AND NOT EXISTS (SELECT 1 FROM bp_requests newer WHERE newer.project=r.project AND (newer.body::json #>> '{revision,parent}')=r.id) ORDER BY r._bp_order DESC"
  ],
  "attempts.save": [
    "sql",
    "INSERT INTO bp_attempts(id,requirement,epoch,provider,state,remote,turn,account,input,body) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(id) DO UPDATE SET state=excluded.state,remote=excluded.remote,turn=excluded.turn,account=excluded.account,body=excluded.body"
  ],
  "attempts.unboundRemote": [
    "one",
    "SELECT body FROM bp_attempts WHERE remote=$1 AND account=$2 AND provider='codex' AND (body::json #>> '{binding}') IS NULL ORDER BY _bp_order DESC LIMIT 1"
  ],
  "checks.interrupted": [
    "all",
    "SELECT body FROM bp_tool_checks WHERE state='running' ORDER BY _bp_order"
  ],
  "checks.latest": [
    "one",
    "SELECT body FROM bp_tool_checks WHERE project=$1 ORDER BY _bp_order DESC LIMIT 1"
  ],
  "checks.save": [
    "sql",
    "INSERT INTO bp_tool_checks(id,project,state,body) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET project=excluded.project,state=excluded.state,body=excluded.body,_bp_order=DEFAULT"
  ],
  "commands.complete": [
    "sql",
    "INSERT INTO bp_commands(id,project,op,hash,created,body) VALUES($1,$2,$3,$4,$5,$6)"
  ],
  "commands.hashOf": [
    "one",
    "SELECT hash FROM bp_commands WHERE id=$1"
  ],
  "commands.record": [
    "one",
    "SELECT * FROM bp_commands WHERE id=$1"
  ],
  "copies.check": [
    "sql",
    "UPDATE jobs SET state='checked' WHERE ticket=$1 AND state='staged'"
  ],
  "copies.forApproval": [
    "one",
    "SELECT * FROM jobs WHERE approval=$1 AND project=$2 ORDER BY _bp_order LIMIT 1"
  ],
  "copies.inProgress": [
    "one",
    "SELECT ticket FROM jobs WHERE project=$1 AND state IN ('staged','checked') ORDER BY _bp_order LIMIT 1"
  ],
  "copies.interrupted": [
    "all",
    "SELECT * FROM jobs WHERE state IN ('staged','checked') ORDER BY _bp_order"
  ],
  "copies.publish": [
    "sql",
    "UPDATE jobs SET state='published' WHERE ticket=$1 AND state='checked'"
  ],
  "copies.quarantine": [
    "sql",
    "UPDATE jobs SET state=$1 WHERE ticket=$2"
  ],
  "copies.stage": [
    "sql",
    "INSERT INTO jobs(ticket,project,seq,approval,hash,state) VALUES($1,$2,$3,$4,$5,'staged')"
  ],
  "events.attemptHistory": [
    "all",
    "SELECT * FROM bp_events WHERE project=$1 AND attempt=$2 AND kind!='delta' ORDER BY seq"
  ],
  "events.recordOnce": [
    "sql",
    "INSERT INTO bp_events(project,request,attempt,at,kind,\"eventKey\",body) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(attempt,\"eventKey\") DO NOTHING"
  ],
  "events.since": [
    "all",
    "SELECT e.* FROM bp_events e JOIN bp_requests r ON r.id=e.request WHERE e.project=$1 AND r.thread=$2 AND e.seq>$3 AND (r.body::json #>> '{side}') IS NULL ORDER BY seq LIMIT 400"
  ],
  "firmware.buildInProgress": [
    "one",
    "SELECT id FROM bp_fw_runs WHERE state='building'"
  ],
  "firmware.failed": [
    "all",
    "SELECT body FROM bp_fw_runs WHERE project=$1 AND state='failed' ORDER BY _bp_order DESC LIMIT 150"
  ],
  "firmware.find": [
    "one",
    "SELECT body FROM bp_fw_runs WHERE project=$1 AND id=$2"
  ],
  "firmware.inReview": [
    "all",
    "SELECT body FROM bp_fw_runs WHERE project=$1 AND state='review' ORDER BY _bp_order DESC LIMIT 80"
  ],
  "firmware.interrupted": [
    "all",
    "SELECT body FROM bp_fw_runs WHERE state IN ('approved','building') ORDER BY _bp_order"
  ],
  "firmware.recent": [
    "all",
    "SELECT body FROM bp_fw_runs WHERE project=$1 ORDER BY _bp_order DESC LIMIT 60"
  ],
  "firmware.save": [
    "sql",
    "INSERT INTO bp_fw_runs(id,project,created,state,body) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET state=excluded.state,body=excluded.body"
  ],
  "grants.issue": [
    "sql",
    "INSERT INTO bp_grants(id,project,attempt,hash,until,withdrawn) VALUES($1,$2,$3,$4,$5,NULL)"
  ],
  "grants.valid": [
    "one",
    "SELECT id FROM bp_grants WHERE attempt=$1 AND project=$2 AND withdrawn IS NULL AND until>$3 AND hash=$4"
  ],
  "grants.withdraw": [
    "sql",
    "UPDATE bp_grants SET withdrawn=coalesce(withdrawn,$1) WHERE attempt=$2"
  ],
  "native.claimTarget": ["sql","INSERT INTO options(key,json) VALUES($1,$2) ON CONFLICT(key) DO NOTHING"],
  "native.exchangeTarget": ["sql","UPDATE options SET json=$1 WHERE key=$2 AND json=$3"],
  "native.acquire": [
    "sql",
    "INSERT INTO bp_native_leases(resource,job,generation,secret,expires) VALUES($1,$2,$3,$4,$5) ON CONFLICT(resource) DO UPDATE SET job=excluded.job,generation=excluded.generation,secret=excluded.secret,expires=excluded.expires,_bp_order=DEFAULT"
  ],
  "native.activeJob": [
    "one",
    "SELECT j.id FROM bp_native_leases l JOIN bp_native_plans j ON j.id=l.job WHERE j.project=$1"
  ],
  "native.currentRevision": [
    "one",
    "SELECT job,hash FROM bp_native_heads WHERE project=$1"
  ],
  "native.hasLinkedOrder": [
    "one",
    "SELECT 1 FROM bp_native_plans WHERE project=$1 AND (body::json #>> '{scope,linked}')=$2 AND (body::json #>> '{scope,order}') IS NOT NULL AND state NOT IN ('revoked','blocked','quarantine','stale')"
  ],
  "native.hasSplitReview": [
    "one",
    "SELECT 1 FROM bp_native_plans WHERE project=$1 AND (body::json #>> '{sourceJob}')=$2 AND state IN ('review','split')"
  ],
  "native.head": [
    "one",
    "SELECT * FROM bp_native_heads WHERE project=$1"
  ],
  "native.headJob": [
    "one",
    "SELECT job FROM bp_native_heads WHERE project=$1"
  ],
  "native.history": [
    "all",
    "SELECT * FROM bp_native_log WHERE job=$1 ORDER BY seq"
  ],
  "native.interrupted": [
    "all",
    "SELECT body FROM bp_native_plans WHERE state IN ('approved','staging','applying','saving','reopening','verifying') ORDER BY _bp_order"
  ],
  "native.lease": [
    "one",
    "SELECT * FROM bp_native_leases WHERE resource=$1"
  ],
  "native.leaseForJob": [
    "one",
    "SELECT job FROM bp_native_leases WHERE job=$1"
  ],
  "native.plan": [
    "one",
    "SELECT body FROM bp_native_plans WHERE project=$1 AND id=$2"
  ],
  "native.recent": [
    "all",
    "SELECT body FROM bp_native_plans WHERE project=$1 ORDER BY _bp_order DESC LIMIT 60"
  ],
  "native.record": [
    "sql",
    "INSERT INTO bp_native_log(job,at,kind,body) VALUES($1,$2,$3,$4)"
  ],
  "native.release": [
    "sql",
    "UPDATE bp_native_leases SET job=NULL,secret=NULL WHERE resource=$1 AND job=$2 AND generation=$3"
  ],
  "native.removeHead": [
    "sql",
    "DELETE FROM bp_native_heads WHERE project=$1"
  ],
  "native.save": [
    "sql",
    "INSERT INTO bp_native_plans(id,project,state,resource,created,updated,body) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET state=excluded.state,updated=excluded.updated,body=excluded.body"
  ],
  "native.saveHead": [
    "sql",
    "INSERT INTO bp_native_heads(project,job,hash) VALUES($1,$2,$3) ON CONFLICT(project) DO UPDATE SET job=excluded.job,hash=excluded.hash,_bp_order=DEFAULT"
  ],
  "native.unsettled": [
    "one",
    "SELECT id FROM bp_native_plans WHERE project=$1 AND state IN ('staging','applying','saving','reopening','verifying','uncertain')"
  ],
  "projects.create": [
    "sql",
    "INSERT INTO projects(id,seq,json) VALUES($1,$2,$3)"
  ],
  "projects.events": [
    "all",
    "SELECT * FROM events WHERE project=$1 ORDER BY seq DESC LIMIT 200"
  ],
  "projects.lastEvent": [
    "one",
    "SELECT seq,time,kind,note FROM events WHERE project=$1 ORDER BY seq DESC LIMIT 1"
  ],
  "projects.list": [
    "all",
    "SELECT id,seq,(json::json #>> '{name}') AS name,(json::json #>> '{rev}') AS rev,(json::json #>> '{board}') AS board,(json::json #>> '{slot}') AS slot,coalesce((json::json #>> '{family}'),id) AS family,(json::json #>> '{variant}') AS variant,(json::json #>> '{parent}') AS parent,CASE WHEN (json::json #>> '{rebind,ref}') IS NOT NULL THEN 'binding' WHEN (json::json #>> '{g,readOnly}') IS NULL AND (json::json #>> '{g,ref}') IS NOT NULL AND (json::json #>> '{g,frame}') IS NULL THEN 'basis' ELSE (json::json #>> '{pending,state}') END AS state,CASE WHEN (json::json #>> '{pending,action,kind}')='silk' THEN (json::json #>> '{g,ref}') ELSE (json::json #>> '{pending,action,ref}') END AS focus,(json::json #>> '{pending,action,ref}') AS target,(json::json #> '{pending,action,to}') AS x,(json::json #>> '{pending,source}') AS reason,coalesce(json_array_length(nullif((json::json->'parked')::text,'null')::json),0) AS parked FROM projects ORDER BY _bp_order"
  ],
  "projects.read": [
    "one",
    "SELECT json FROM projects WHERE id=$1"
  ],
  "projects.record": [
    "sql",
    "INSERT INTO events(project,time,kind,note,hash) VALUES($1,$2,$3,$4,$5)"
  ],
  "projects.revision": [
    "one",
    "SELECT seq FROM projects WHERE id=$1"
  ],
  "projects.update": [
    "sql",
    "UPDATE projects SET json=$1,seq=$2 WHERE id=$3 AND seq=$4"
  ],
  "providers.clearCodex": [
    "sql",
    "DELETE FROM bp_provider WHERE provider='codex'"
  ],
  "providers.clearRemote": [
    "sql",
    "DELETE FROM bp_provider WHERE provider IN ('codex','claude','workbuddy-cloud','workbuddy-local')"
  ],
  "providers.codexProfile": [
    "one",
    "SELECT body FROM bp_provider WHERE provider='codex'"
  ],
  "providers.codexStatus": [
    "one",
    "SELECT * FROM bp_provider WHERE provider='codex'"
  ],
  "providers.list": [
    "all",
    "SELECT * FROM bp_provider ORDER BY _bp_order"
  ],
  "providers.profile": [
    "one",
    "SELECT * FROM bp_provider WHERE provider=$1"
  ],
  "providers.save": [
    "sql",
    "INSERT INTO bp_provider(provider,at,body) VALUES($1,$2,$3) ON CONFLICT(provider) DO UPDATE SET at=excluded.at,body=excluded.body,_bp_order=DEFAULT"
  ],
  "queue.changeStatus": [
    "sql",
    "UPDATE bp_outbox SET status=$1 WHERE attempt=$2"
  ],
  "queue.close": [
    "sql",
    "UPDATE bp_outbox SET status='closed' WHERE attempt=$1"
  ],
  "queue.enqueue": [
    "sql",
    "INSERT INTO bp_outbox(attempt,status,at) VALUES($1,$2,$3)"
  ],
  "queue.markClaimed": [
    "sql",
    "UPDATE bp_outbox SET status='sent' WHERE attempt=$1 AND status='queued'"
  ],
  "queue.nextQueued": [
    "one",
    "SELECT a.id,a.body FROM bp_outbox o JOIN bp_attempts a ON a.id=o.attempt WHERE o.status='queued' AND a.state='queued' AND (SELECT count(*) FROM bp_attempts WHERE state IN ('sending','running','stopping'))<2 ORDER BY o._bp_order LIMIT 1 FOR UPDATE OF o SKIP LOCKED"
  ],
  "requests.afterOrder": [
    "one",
    "SELECT body FROM bp_requests WHERE project=$1 AND thread=$2 AND (body::json #>> '{nativeOrder,previous}')=$3 ORDER BY _bp_order DESC LIMIT 1"
  ],
  "requests.byProject": [
    "one",
    "SELECT body FROM bp_requests WHERE id=$1 AND project=$2"
  ],
  "requests.countInThread": [
    "one",
    "SELECT count(*) n FROM bp_requests WHERE project=$1 AND thread=$2 AND (body::json #>> '{branch}') IS NULL AND (body::json #>> '{side}') IS NULL"
  ],
  "requests.create": [
    "sql",
    "INSERT INTO bp_requests(id,project,thread,baseline,at,body) VALUES($1,$2,$3,$4,$5,$6)"
  ],
  "requests.forItem": [
    "one",
    "SELECT r.id AS id FROM bp_requests r JOIN bp_requirements q ON q.request=r.id WHERE q.id=$1 AND r.project=$2 AND r.thread=$3"
  ],
  "requests.fromPreview": [
    "one",
    "SELECT 1 FROM bp_requests WHERE project=$1 AND (body::json #>> '{nativeOrder,preview}')=$2"
  ],
  "requests.inConversation": [
    "one",
    "SELECT body FROM bp_requests WHERE project=$1 AND thread=$2 AND id=$3"
  ],
  "requests.inbox": [
    "all",
    "SELECT body FROM bp_requests WHERE project=$1 AND thread=$2 AND (body::json #>> '{branch}') IS NULL AND (body::json #>> '{side}') IS NULL ORDER BY _bp_order DESC LIMIT $3"
  ],
  "requests.linked": [
    "one",
    "SELECT body FROM bp_requests WHERE project=$1 AND id=$2"
  ],
  'requests.lastCalculation': [
    'one',
    "SELECT r.body AS request,q.body AS task,a.body AS attempt FROM bp_requests r JOIN bp_requirements q ON q.request=r.id JOIN bp_attempts a ON a.requirement=q.id AND a.epoch=q.epoch WHERE r.project=$1 AND r.thread=$2 AND q.role='procurement' AND a.state='returned' ORDER BY coalesce(a.body::json->>'ended',r.at) DESC,a._bp_order DESC LIMIT 1",
  ],
  'requests.byEstimate': [
    'one',
    "SELECT id FROM bp_requests WHERE project=$1 AND thread=$2 AND body::json #>> '{estimate,turn}'=$3",
  ],
  "requests.recent": [
    "all",
    "SELECT body FROM bp_requests WHERE project=$1 AND thread=$2 AND (body::json #>> '{branch}') IS NULL AND (body::json #>> '{side}') IS NULL ORDER BY _bp_order DESC LIMIT 15"
  ],
  "requests.searchIndex": [
    "all",
    "SELECT r.id,r.thread,r.at,(r.body::json #>> '{plan,source}') AS original,b.title,b.archived FROM bp_requests r JOIN bp_threads b ON b.id=r.thread WHERE r.project=$1 AND (r.body::json #>> '{branch}') IS NULL AND (r.body::json #>> '{side}') IS NULL ORDER BY r._bp_order DESC"
  ],
  "requests.successor": [
    "one",
    "SELECT id FROM bp_requests WHERE project=$1 AND (body::json #>> '{revision,parent}')=$2"
  ],
  "requests.threadOf": [
    "one",
    "SELECT thread FROM bp_requests WHERE project=$1 AND id=$2"
  ],
  "requirements.byRole": [
    "one",
    "SELECT id FROM bp_requirements WHERE request=$1 AND role=$2 AND provider=$3"
  ],
  "requirements.forRequest": [
    "all",
    "SELECT body FROM bp_requirements WHERE request=$1 ORDER BY _bp_order"
  ],
  "requirements.inProject": [
    "one",
    "SELECT q.body FROM bp_requirements q JOIN bp_requests r ON q.request=r.id WHERE q.id=$1 AND r.project=$2"
  ],
  "requirements.save": [
    "sql",
    "INSERT INTO bp_requirements(id,request,role,provider,epoch,state,input,body) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET epoch=excluded.epoch,state=excluded.state,provider=excluded.provider,input=excluded.input,body=excluded.body"
  ],
  "schema.availableForAgenda": [
    "all",
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema='boardpilot' AND table_name IN ('bp_requests','bp_attempts','bp_native_plans','bp_threads','bp_requirements') ORDER BY table_name"
  ],
  "schema.currentLedger": [
    "one",
    "SELECT * FROM bp_versions WHERE version=6"
  ],
  "schema.hasFirmware": [
    "one",
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema='boardpilot' AND table_name='bp_fw_runs'"
  ],
  "schema.recordVersion": [
    "sql",
    "INSERT INTO bp_versions(version,at,snapshot) VALUES($1,$2,$3)"
  ],
  "settings.read": [
    "one",
    "SELECT json FROM options WHERE key=$1"
  ],
  "settings.write": [
    "sql",
    "INSERT INTO options(key,json) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET json=excluded.json,_bp_order=DEFAULT"
  ],
  "threads.activity": [
    "sql",
    "UPDATE bp_threads SET updated=$1, unread=$2 WHERE id=$3"
  ],
  "threads.append": [
    "sql",
    "INSERT INTO bp_turns(id,thread,at,body) VALUES ($1,$2,$3,$4)"
  ],
  "threads.archiveStatus": [
    "one",
    "SELECT archived FROM bp_threads WHERE project=$1 AND id=$2"
  ],
  "threads.checkpoint": [
    "one",
    "SELECT * FROM bp_threads WHERE id=$1 AND project=$2"
  ],
  "threads.create": [
    "sql",
    "INSERT INTO bp_threads(id,project,kind,title,created,updated,ui) VALUES($1,$2,$3,$4,$5,$6,$7)"
  ],
  "threads.editable": [
    "one",
    "SELECT id,version FROM bp_threads WHERE id=$1 AND project=$2 AND archived=0"
  ],
  "threads.find": [
    "one",
    "SELECT id FROM bp_threads WHERE id=$1 AND project=$2"
  ],
  "threads.finishPlan": [
    "sql",
    "UPDATE bp_threads SET ui=$5,version=version+1,updated=$1,title=CASE WHEN title='新对话' THEN $2 ELSE title END WHERE id=$3 AND version=$4"
  ],
  "threads.first": [
    "one",
    "SELECT id FROM bp_threads WHERE project=$1 ORDER BY _bp_order LIMIT 1"
  ],
  "threads.history": [
    "all",
    "SELECT body FROM bp_turns WHERE thread=$1 ORDER BY _bp_order"
  ],
  "threads.inProject": [
    "one",
    "SELECT id FROM bp_threads WHERE project=$1 AND id=$2"
  ],
  "threads.latest": [
    "one",
    "SELECT id FROM bp_threads WHERE project=$1 AND archived=0 ORDER BY updated DESC,_bp_order DESC LIMIT 1"
  ],
  "threads.latestByKind": [
    "one",
    "SELECT id FROM bp_threads WHERE project=$1 AND kind=$2 AND archived=0 ORDER BY updated DESC,_bp_order DESC LIMIT 1"
  ],
  "threads.linkRun": [
    "sql",
    "INSERT INTO bp_run_links(project,thread,turn,run,round,input,state,\"resultHash\") VALUES ($1,$2,$3,$4,$5,$6,$7,$8)"
  ],
  "threads.list": [
    "all",
    "SELECT id,project,kind,title,created,updated,pinned,archived,unread FROM bp_threads ORDER BY pinned DESC,_bp_order"
  ],
  "threads.live": [
    "one",
    "SELECT id FROM bp_threads WHERE project=$1 AND id=$2 AND archived=0"
  ],
  "threads.markRead": [
    "sql",
    "UPDATE bp_threads SET unread=0 WHERE id=$1"
  ],
  "threads.markUnread": [
    "sql",
    "UPDATE bp_threads SET updated=$1,unread=1 WHERE id=$2"
  ],
  "threads.notify": [
    "sql",
    "UPDATE bp_threads SET updated=$1,unread=CASE WHEN $2=id THEN unread ELSE 1 END WHERE id=$3"
  ],
  "threads.openKind": [
    "one",
    "SELECT id,kind FROM bp_threads WHERE project=$1 AND id=$2 AND archived=0"
  ],
  "threads.pendingRuns": [
    "all",
    "SELECT * FROM bp_run_links WHERE project=$1 AND state IN ('running','ready','missing') ORDER BY _bp_order"
  ],
  "threads.read": [
    "one",
    "SELECT * FROM bp_threads WHERE project=$1 AND id=$2"
  ],
  "threads.recordRun": [
    "sql",
    "UPDATE bp_run_links SET state=$1, \"resultHash\"=$2 WHERE turn=$3 AND run=$4 AND round=$5"
  ],
  "threads.rename": [
    "sql",
    "UPDATE bp_threads SET title=$1 WHERE id=$2"
  ],
  "threads.reopen": [
    "sql",
    "UPDATE bp_threads SET archived=0 WHERE id=$1 AND project=$2"
  ],
  "threads.runStates": [
    "all",
    "SELECT thread,state FROM bp_run_links WHERE project=$1 ORDER BY _bp_order DESC"
  ],
  "threads.saveDraft": [
    "sql",
    "UPDATE bp_threads SET ui=$1, version=version+1 WHERE id=$2 AND version=$3"
  ],
  "threads.toggleArchive": [
    "sql",
    "UPDATE bp_threads SET archived=1-archived WHERE id=$1"
  ],
  "threads.togglePin": [
    "sql",
    "UPDATE bp_threads SET pinned=1-pinned WHERE id=$1"
  ],
  "threads.touch": [
    "sql",
    "UPDATE bp_threads SET updated=$1 WHERE id=$2"
  ],
  "threads.turn": [
    "one",
    "SELECT body FROM bp_turns WHERE id=$1 AND thread=$2"
  ]
}
