import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import env from '../config/env.js';
import asyncHandler from '../middleware/asyncHandler.js';
import RevokedToken from '../models/RevokedToken.js';
import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import { userRoom } from '../realtime/rooms.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MAX_BYTES = 72;

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
  };
}

function validateCredentials({ name, email, password }, includeName = false) {
  if (includeName && (typeof name !== 'string' || !name.trim() || name.trim().length > 80)) {
    throw new AppError(400, 'Name must be between 1 and 80 characters.');
  }

  if (typeof email !== 'string' || email.trim().length > 254 || !EMAIL_PATTERN.test(email.trim())) {
    throw new AppError(400, 'Enter a valid email address.');
  }

  if (
    typeof password !== 'string'
    || password.length < 8
    || Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES
  ) {
    throw new AppError(400, 'Password must be at least 8 characters and no more than 72 bytes.');
  }
}

function issueToken(user) {
  const jti = randomUUID();
  const token = jwt.sign({ jti }, env.jwtSecret, {
    algorithm: 'HS256',
    audience: 'syncspace-client',
    expiresIn: env.jwtExpiresIn,
    issuer: 'syncspace-api',
    subject: user.id,
  });

  return token;
}

function sendAuthResponse(response, user, statusCode = 200) {
  return response.status(statusCode).json({
    user: publicUser(user),
    token: issueToken(user),
  });
}

export const register = asyncHandler(async (request, response) => {
  const { name, email, password } = request.body ?? {};
  validateCredentials({ name, email, password }, true);

  const normalizedEmail = email.trim().toLowerCase();
  if (await User.exists({ email: normalizedEmail })) {
    throw new AppError(409, 'An account with that email already exists.');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
  });

  return sendAuthResponse(response, user, 201);
});

export const login = asyncHandler(async (request, response) => {
  const { email, password } = request.body ?? {};
  if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
    throw new AppError(400, 'Email and password are required.');
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new AppError(401, 'Email or password is incorrect.');
  }

  return sendAuthResponse(response, user);
});

export const getCurrentUser = asyncHandler(async (request, response) => {
  return response.json({ user: publicUser(request.user) });
});

export const logout = asyncHandler(async (request, response) => {
  await RevokedToken.create({
    jti: request.auth.jti,
    expiresAt: new Date(request.auth.expiresAt * 1000),
  });
  request.app.get('io')?.in(userRoom(request.auth.userId)).disconnectSockets(true);
  return response.json({ message: 'You have been logged out.' });
});

