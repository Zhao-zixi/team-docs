import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/server/app.js';
import { openDatabase, type Db } from '../../src/server/db.js';
import { hashToken, isoNow } from '../../src/server/security.js';

let root: string;
let db: Db;
let app: FastifyInstance;
let ownerId: string;
let viewerId: string;
let teamId: string;
let spaceId: string;
let ownerToken: string;
let viewerToken: string;

function addDocument(title: string, body: string, updatedAt: string, visibility: 'inherit' | 'restricted' = 'inherit') {
  const id = randomUUID();
  const now = isoNow();
  db.prepare(`INSERT INTO documents(id,space_id,title,body,visibility,version,created_by,created_at,updated_by,updated_at)
    VALUES(?,?,?,?,?,1,?,?,?,?)`).run(id, spaceId, title, body, visibility, ownerId, now, ownerId, updatedAt);
  return id;
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'teamshelf-search-context-'));
  db = openDatabase(root);
  ownerId = randomUUID();
  viewerId = randomUUID();
  teamId = randomUUID();
  spaceId = randomUUID();
  const now = isoNow();
  const insertUser = db.prepare('INSERT INTO users(id,email,normalized_email,name,password_hash,created_at) VALUES(?,?,?,?,?,?)');
  insertUser.run(ownerId, 'owner@example.test', 'owner@example.test', 'Owner', 'unused', now);
  insertUser.run(viewerId, 'viewer@example.test', 'viewer@example.test', 'Viewer', 'unused', now);
  db.prepare('INSERT INTO teams(id,name,created_at) VALUES(?,?,?)').run(teamId, 'Search Team', now);
  db.prepare('INSERT INTO members(team_id,user_id,role,created_at) VALUES(?,?,?,?)').run(teamId, ownerId, 'owner', now);
  db.prepare('INSERT INTO members(team_id,user_id,role,created_at) VALUES(?,?,?,?)').run(teamId, viewerId, 'viewer', now);
  db.prepare(`INSERT INTO spaces(id,team_id,name,description,visibility,created_by,created_at) VALUES(?,?,?,'','team',?,?)`)
    .run(spaceId, teamId, 'Search Space', ownerId, now);

  ownerToken = `search-owner-${randomUUID()}`;
  viewerToken = `search-viewer-${randomUUID()}`;
  for (const [userId, token] of [[ownerId, ownerToken], [viewerId, viewerToken]]) {
    db.prepare('INSERT INTO sessions(id,token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?,?)')
      .run(randomUUID(), hashToken(token), userId, now, new Date(Date.now() + 86_400_000).toISOString());
  }
  app = createApp({
    db,
    config: { port: 3000, dataDir: root, appOrigin: 'http://localhost:5173', setupToken: 'unused-test-token', cookieSecure: false, isProduction: false },
    logger: false,
    serveClient: false,
  });
  await app.ready();
});

afterEach(async () => {
  await app.close();
  db.close();
  await rm(root, { recursive: true, force: true });
});

function search(token: string, query: string) {
  return app.inject({ method: 'GET', url: `/api/teams/${teamId}/search?${query}`, headers: { cookie: `teamshelf_session=${token}` } });
}

describe('search result context and order', () => {
  it('prioritizes title matches stably, paginates that order, and includes a late body hit in its excerpt', async () => {
    const firstTitle = addDocument('Target alpha', 'ordinary summary text', '2025-01-03T00:00:00.000Z');
    const secondTitle = addDocument('Target beta', 'ordinary summary text', '2025-01-02T00:00:00.000Z');
    const bodyHit = addDocument('Body only', `${'intro '.repeat(60)}target-at-the-end`, '2025-01-04T00:00:00.000Z');

    const fullPage = await search(ownerToken, 'q=target&limit=3');
    expect(fullPage.json().documents.map((document: { id: string }) => document.id)).toEqual([firstTitle, secondTitle, bodyHit]);
    expect(fullPage.json()).toMatchObject({ hasMore: false, nextOffset: null });

    const first = await search(ownerToken, 'q=target&limit=1');
    expect(first.statusCode).toBe(200);
    expect(first.json().documents.map((document: { id: string }) => document.id)).toEqual([firstTitle]);
    expect(first.json()).toMatchObject({ hasMore: true, nextOffset: 1 });
    const second = await search(ownerToken, 'q=target&offset=1&limit=1');
    expect(second.json().documents.map((document: { id: string }) => document.id)).toEqual([secondTitle]);
    expect(second.json()).toMatchObject({ hasMore: true, nextOffset: 2 });
    const third = await search(ownerToken, 'q=target&offset=2&limit=1');
    expect(third.json().documents.map((document: { id: string }) => document.id)).toEqual([bodyHit]);
    expect(third.json()).toMatchObject({ hasMore: false, nextOffset: null });
    const bodyResult = third.json().documents[0];
    expect(bodyResult.excerpt).toContain('target-at-the-end');
    expect(bodyResult.excerpt.startsWith('…')).toBe(true);
  });

  it('rechecks current ancestor grants on consecutive searches using the same connection', async () => {
    const parent = addDocument('Private folder', '', isoNow(), 'restricted');
    const child = addDocument('Inherited note', 'urgent-review', isoNow());
    db.prepare('UPDATE documents SET parent_id=? WHERE id=?').run(parent, child);
    const q = `q=urgent-review&spaceId=${spaceId}`;
    const read = async (token: string) => {
      const response = await search(token, q);
      expect(response.statusCode).toBe(200);
      return response.json().documents.map((document: { id: string }) => document.id);
    };
    expect(await read(ownerToken)).toEqual([child]);
    expect(await read(viewerToken)).toEqual([]);
    db.prepare("INSERT INTO document_grants(document_id,user_id,role) VALUES(?,?,'viewer')").run(parent, viewerId);
    expect(await read(viewerToken)).toEqual([child]);
    db.prepare('DELETE FROM document_grants WHERE document_id=? AND user_id=?').run(parent, viewerId);
    expect(await read(viewerToken)).toEqual([]);
    expect(await read(ownerToken)).toEqual([child]);
  });

  it('does not expose body matches from documents hidden by document ACLs', async () => {
    addDocument('Private', 'unshared-phrase', '2025-01-01T00:00:00.000Z', 'restricted');
    const result = await search(viewerToken, 'q=unshared-phrase');
    expect(result.statusCode).toBe(200);
    expect(result.json().documents).toEqual([]);
    expect(result.json()).toMatchObject({ hasMore: false, nextOffset: null });
  });
});
