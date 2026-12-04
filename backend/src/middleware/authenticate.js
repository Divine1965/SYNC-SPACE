import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import asyncHandler from './asyncHandler.js';
import RevokedToken from '../models/RevokedToken.js';
import User from '../models/User.js';
import AppError from '../utils/AppError.js';

function unauthorized() {
  return new AppError(401, 'Authentication is required.');
}

const authenticate = asyncHandler(async (request, _response, next) => {
  const match = /^Bearer\s+([^\s]+)$/i.exec(request.get('authorization') ?? '');
  if (!match) {
    throw unauthorized();
  }

  let payload;
  try {
    payload = jwt.verify(match[1], env.jwtSecret, {
      algorithms: ['HS256'],
      audience: 'syncspace-client',
      issuer: 'syncspace-api',
    });
  } catch {
    throw unauthorized();
  }

  if (
    typeof payload === 'string'
    || typeof payload.sub !== 'string'
    || typeof payload.jti !== 'string'
    || typeof payload.exp !== 'number'
  ) {
    throw unauthorized();
  }

  if (await RevokedToken.exists({ jti: payload.jti, expiresAt: { $gt: new Date() } })) {
    throw unauthorized();
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    throw unauthorized();
  }

  request.auth = { userId: user.id, jti: payload.jti, expiresAt: payload.exp };
  request.user = user;
  next();
});

export default authenticate;

