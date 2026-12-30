const test = require('node:test');
const assert = require('node:assert/strict');

process.env.PORT = '4000';
process.env.ISSUER = 'http://localhost:4000';
process.env.MONGODB_URI = 'mongodb://localhost/test';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.FRONTEND_BASE_URL = 'https://portal.example.test';

const express = require('express');
const users = require('../src/models/userModel');
const userRoles = require('../src/models/userRoleModel');
const roles = require('../src/models/roleModel');
const applications = require('../src/models/applicationModel');
const permissions = require('../src/models/permissionModel');
const audit = require('../src/models/auditLogModel');
const router = require('../src/routes/portalAdmin');

test('portal administration enforces session, permissions and origin and supports updates', async () => {
  let allowedPermissions = ['users.manage', 'roles.manage'];
  let assignment;
  const events = [];
  const user = { id: 'target', email: 'member@example.test', username: 'member', status: 'active', password_hash: 'secret' };
  permissions.getGlobalPermissionCodesForUser = async () => allowedPermissions;
  users.findById = async (id) => id === user.id ? user : null;
  users.listPaginated = async () => ({ rows: [user], total: 1, page: 1, pageSize: 12 });
  users.updateProfile = async (id, fields) => ({ ...user, first_name: fields.firstName, mobile: fields.mobile });
  roles.findByName = async (name) => name === 'USER' ? { name } : null;
  applications.findByCode = async (code) => code === 'LMS' ? { code } : null;
  userRoles.assignRole = async (value) => { assignment = value; };
  userRoles.removeRole = async (value) => { assignment = value; };
  userRoles.listForUser = async () => [];
  audit.record = async (event) => { events.push(event); };

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.isAuthenticated = () => req.get('x-test-session') === 'active';
    req.user = { id: 'admin', status: 'active' };
    next();
  });
  app.use('/portal-admin', router);
  app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ error: err.errorCode }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const base = `http://127.0.0.1:${server.address().port}/portal-admin`;
  const get = (path, session = true) => fetch(base + path, { headers: session ? { 'x-test-session': 'active' } : {} });
  const post = (path, body, origin = 'https://portal.example.test') => fetch(base + path, {
    method: 'POST',
    headers: { 'x-test-session': 'active', 'content-type': 'application/json', ...(origin ? { origin } : {}) },
    body: JSON.stringify(body),
  });
  try {
    assert.equal((await get('/users', false)).status, 401);
    allowedPermissions = ['users.manage'];
    assert.equal((await get('/users')).status, 403);
    allowedPermissions = ['users.manage', 'roles.manage'];
    const response = await get('/users');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).users[0].password_hash, undefined);
    const profile = { first_name: 'New', last_name: 'Name', mobile: '123' };
    assert.equal((await post('/users/target/profile', profile, 'https://evil.example.test')).status, 403);
    assert.equal((await post('/users/target/profile', profile, null)).status, 403);
    assert.equal((await post('/users/target/profile', { ...profile, mobile: {} })).status, 400);
    assert.equal((await post('/users/target/profile', profile)).status, 200);
    assert.equal(events.at(-1).eventType, 'ADMIN_USER_UPDATED');
    assert.equal((await post('/users/target/roles', { action: 'assign', role_name: 'UNKNOWN' })).status, 404);
    assert.equal((await post('/users/target/roles', { action: 'assign', role_name: 'USER', application_code: 'MISSING' })).status, 404);
    assert.equal((await post('/users/target/roles', { action: 'assign', role_name: 'USER', application_code: 'LMS' })).status, 200);
    assert.deepEqual(assignment, { userId: 'target', roleName: 'USER', applicationCode: 'LMS' });
    assert.equal(events.at(-1).eventType, 'ROLE_ASSIGNED');
    assert.equal((await post('/users/target/roles', { action: 'remove', role_name: 'USER' })).status, 200);
    assert.equal(assignment.applicationCode, null);
    assert.equal(events.at(-1).eventType, 'ROLE_REMOVED');
    allowedPermissions = [];
    assert.equal((await get('/access')).status, 403);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});
