import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/server/app.js';
import { openDatabase, type Db } from '../../src/server/db.js';
import { hashToken, isoNow } from '../../src/server/security.js';

let root: string; let db: Db; let app: FastifyInstance;
const f = { owner: randomUUID(), viewer: randomUUID(), team: randomUUID(), otherTeam: randomUUID(), space: randomUUID(), otherSpace: randomUUID(), otherTeamSpace: randomUUID(), parent: randomUUID(), child: randomUUID(), directHidden: randomUUID(), visible: randomUUID(), otherSpaceDoc: randomUUID(), otherTeamDoc: randomUUID() };
const token = { owner: '', viewer: '' };

function request(user: 'owner' | 'viewer', url: string) {
  return app.inject({ method: 'GET', url, headers: { cookie: `teamshelf_session=${token[user]}` } });
}
function insertDocument(id: string, spaceId: string, parentId: string | null = null, visibility = 'inherit') {
  const now = isoNow();
  db.prepare(`INSERT INTO documents(id,space_id,parent_id,title,body,visibility,version,created_by,created_at,updated_by,updated_at)
    VALUES(?,?,?,'Doc','body',?,1,?,?,?,?)`).run(id, spaceId, parentId, visibility, f.owner, now, f.owner, now);
}
function plan(id: string, reviewAt: string | null, dueAt: string | null, responsibleUserId: string | null = f.owner) {
  const now = isoNow();
  db.prepare(`INSERT INTO document_workflow(document_id,responsible_user_id,review_at,last_reviewed_at,due_at,metadata_version,updated_by,updated_at)
    VALUES(?,?,?,?,?,1,?,?)`).run(id, responsibleUserId, reviewAt, reviewAt === null ? now : null, dueAt, f.owner, now);
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'teamshelf-attention-')); db = openDatabase(root); const now = isoNow();
  for (const [key, id] of Object.entries({ owner: f.owner, viewer: f.viewer })) {
    db.prepare('INSERT INTO users(id,email,normalized_email,name,password_hash,created_at) VALUES(?,?,?,?,?,?)').run(id, `${key}@example.test`, `${key}@example.test`, key, 'unused', now);
    const session = `attention-${key}-${randomUUID()}`; token[key as keyof typeof token] = session;
    db.prepare('INSERT INTO sessions(id,token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?,?)').run(randomUUID(), hashToken(session), id, now, new Date(Date.now() + 86400000).toISOString());
  }
  for (const id of [f.team, f.otherTeam]) db.prepare('INSERT INTO teams(id,name,created_at) VALUES(?,?,?)').run(id, 'Team', now);
  db.prepare('INSERT INTO members(team_id,user_id,role,created_at) VALUES(?,?,?,?)').run(f.team, f.owner, 'owner', now);
  db.prepare('INSERT INTO members(team_id,user_id,role,created_at) VALUES(?,?,?,?)').run(f.team, f.viewer, 'viewer', now);
  db.prepare('INSERT INTO members(team_id,user_id,role,created_at) VALUES(?,?,?,?)').run(f.otherTeam, f.owner, 'owner', now);
  for (const [id, teamId] of [[f.space, f.team], [f.otherSpace, f.team], [f.otherTeamSpace, f.otherTeam]]) {
    db.prepare("INSERT INTO spaces(id,team_id,name,description,visibility,created_by,created_at) VALUES(?,?,?,'','team',?,?)").run(id, teamId, 'Space', f.owner, now);
  }
  insertDocument(f.parent, f.space, null, 'restricted');
  insertDocument(f.child, f.space, f.parent);
  insertDocument(f.directHidden, f.space, null, 'restricted');
  insertDocument(f.visible, f.space);
  insertDocument(f.otherSpaceDoc, f.otherSpace);
  insertDocument(f.otherTeamDoc, f.otherTeamSpace);
  db.prepare("INSERT INTO document_grants(document_id,user_id,role) VALUES(?,?,'viewer')").run(f.parent, f.owner);
  db.prepare("INSERT INTO document_grants(document_id,user_id,role) VALUES(?,?,'viewer')").run(f.directHidden, f.owner);
  const active = new Date(Date.now() + 86400000).toISOString();
  plan(f.parent, active, null); plan(f.child, null, active); plan(f.directHidden, active, active);
  plan(f.visible, null, null); plan(f.otherSpaceDoc, active, null); plan(f.otherTeamDoc, active, null);
  app = createApp({ db, config: { port: 3000, dataDir: root, appOrigin: 'http://localhost:5173', setupToken: 'unused', cookieSecure: false, isProduction: false }, logger: false, serveClient: false });
  await app.ready();
});
afterEach(async () => { await app.close(); db.close(); await rm(root, { recursive: true, force: true }); });

describe('space attention overview', () => {
  it('returns only configured plans for documents readable through their parent chain', async () => {
    const response = await request('viewer', `/api/spaces/${f.space}/attention`);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ items: [] });
    db.prepare("INSERT INTO document_grants(document_id,user_id,role) VALUES(?,?,'viewer')").run(f.parent, f.viewer);
    const afterParentGrant = await request('viewer', `/api/spaces/${f.space}/attention`);
    expect(afterParentGrant.json().items.map((item: { documentId: string }) => item.documentId).sort()).toEqual([f.parent, f.child].sort());
  });

  it('excludes completed reviews without a due date and scopes results to the requested space', async () => {
    const completed = randomUUID(); insertDocument(completed, f.space); plan(completed, null, null);
    const dueOnly = randomUUID(); insertDocument(dueOnly, f.space); plan(dueOnly, null, new Date(Date.now() + 3600000).toISOString(), null);
    const response = await request('owner', `/api/spaces/${f.space}/attention`);
    expect(response.statusCode).toBe(200);
    expect(response.json().items.map((item: { documentId: string }) => item.documentId).sort()).toEqual([f.parent, f.child, f.directHidden, dueOnly].sort());
    expect((await request('owner', `/api/spaces/${f.otherSpace}/attention`)).json().items.map((item: { documentId: string }) => item.documentId)).toEqual([f.otherSpaceDoc]);
  });

  it('hides inaccessible spaces and documents belonging to another team', async () => {
    expect((await request('viewer', `/api/spaces/${f.otherTeamSpace}/attention`)).statusCode).toBe(404);
    expect((await request('viewer', `/api/spaces/${randomUUID()}/attention`)).statusCode).toBe(404);
  });
});
