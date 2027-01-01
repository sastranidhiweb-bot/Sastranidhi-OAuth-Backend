// Session-based, narrowly scoped administration for the first-party portal.
const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');
const userModel = require('../models/userModel');
const userRoleModel = require('../models/userRoleModel');
const roleModel = require('../models/roleModel');
const applicationModel = require('../models/applicationModel');
const permissionModel = require('../models/permissionModel');
const auditLogModel = require('../models/auditLogModel');
const { Donation } = require('./donations');

const router = express.Router();

router.use(asyncHandler(async (req, res, next) => {
  if (!req.isAuthenticated() || req.user.status !== 'active') {
    throw new ApiError(401, 'unauthenticated', 'Please log in to continue');
  }
  const permissions = await permissionModel.getGlobalPermissionCodesForUser(req.user.id);
  if (!permissions.includes('users.manage') || !permissions.includes('roles.manage')) {
    throw new ApiError(403, 'insufficient_scope', 'Global user and role management permissions are required');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.get('Origin');
    if (!origin || origin !== new URL(env.frontendBaseUrl).origin) {
      throw new ApiError(403, 'invalid_origin', 'Request origin is not allowed');
    }
  }
  next();
}));

router.get('/access', (req, res) => res.json({ allowed: true }));

router.get('/donations', asyncHandler(async (req, res) => {
  const page = Math.max(1, Math.min(1000000, parseInt(req.query.page, 10) || 1));
  const rows = await Donation.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 50).limit(51).lean();
  res.json({ donations: rows.slice(0, 50), hasMore: rows.length > 50 });
}));

router.get('/users', asyncHandler(async (req, res) => {
  const { rows, total, page, pageSize } = await userModel.listPaginated(req.query);
  res.json({ users: rows.map(userModel.toPublic), total, page, pageSize });
}));

router.get('/options', asyncHandler(async (req, res) => {
  const [roles, applications] = await Promise.all([roleModel.listAll(), applicationModel.listActive()]);
  res.json({ roles, applications: applications.map(({ code, name }) => ({ code, name })) });
}));

router.get('/users/:id', asyncHandler(async (req, res) => {
  const user = await userModel.findById(req.params.id);
  if (!user) throw new ApiError(404, 'not_found', 'User not found');
  res.json({ user: userModel.toPublic(user), roles: await userRoleModel.listForUser(user.id) });
}));

router.post('/users/:id/profile', asyncHandler(async (req, res) => {
  const user = await userModel.findById(req.params.id);
  if (!user) throw new ApiError(404, 'not_found', 'User not found');
  const fields = ['first_name', 'last_name', 'mobile'];
  for (const field of fields) {
    if (typeof req.body[field] !== 'string' || req.body[field].length > 200) {
      throw new ApiError(400, 'invalid_request', `${field} must be a string of at most 200 characters`);
    }
  }
  const updated = await userModel.updateProfile(user.id, {
    firstName: req.body.first_name.trim(),
    lastName: req.body.last_name.trim(),
    mobile: req.body.mobile.trim(),
  });
  await auditLogModel.record({
    userId: req.user.id, eventType: 'ADMIN_USER_UPDATED', ipAddress: req.ip,
    userAgent: req.headers['user-agent'], metadata: { targetUserId: user.id, fields },
  });
  res.json({ user: userModel.toPublic(updated) });
}));

router.post('/users/:id/roles', asyncHandler(async (req, res) => {
  const user = await userModel.findById(req.params.id);
  if (!user) throw new ApiError(404, 'not_found', 'User not found');
  const { role_name, application_code, action } = req.body;
  if (!['assign', 'remove'].includes(action) || typeof role_name !== 'string' ||
      (application_code && typeof application_code !== 'string')) {
    throw new ApiError(400, 'invalid_request', 'A valid action and role are required');
  }
  if (!(await roleModel.findByName(role_name))) {
    throw new ApiError(404, 'not_found', 'Role not found');
  }
  if (application_code && !(await applicationModel.findByCode(application_code))) {
    throw new ApiError(404, 'not_found', 'Application not found');
  }
  const assignment = { userId: user.id, roleName: role_name, applicationCode: application_code || null };
  if (action === 'assign') await userRoleModel.assignRole(assignment);
  else await userRoleModel.removeRole(assignment);
  await auditLogModel.record({
    userId: req.user.id, eventType: action === 'assign' ? 'ROLE_ASSIGNED' : 'ROLE_REMOVED',
    ipAddress: req.ip, userAgent: req.headers['user-agent'],
    metadata: { targetUserId: user.id, role: role_name, applicationCode: application_code || null },
  });
  res.json({ roles: await userRoleModel.listForUser(user.id) });
}));

module.exports = router;
