import 'dotenv/config';

function getPort(value) {
  const port = Number(value ?? 5000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }
  return port;
}

function getClientOrigins(value, nodeEnv) {
  const origins = (value ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length === 0) {
    throw new Error('CLIENT_ORIGIN must contain at least one allowed origin.');
  }
  if (nodeEnv === 'production') {
    const invalidOrigin = origins.some((origin) => {
      try {
        const parsedOrigin = new URL(origin);
        return parsedOrigin.protocol !== 'https:' || parsedOrigin.origin !== origin;
      } catch {
        return true;
      }
    });
    if (invalidOrigin) {
      throw new Error('CLIENT_ORIGIN must contain exact HTTPS origins in production.');
    }
  }

  return origins;
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
if (nodeEnv === 'production' && !process.env.CLIENT_ORIGIN?.trim()) {
  throw new Error('CLIENT_ORIGIN must be set to the deployed frontend origin in production.');
}

const env = {
  nodeEnv,
  port: getPort(process.env.PORT ?? 5001),
  mongoUri: process.env.MONGODB_URI,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  clientOrigins: getClientOrigins(process.env.CLIENT_ORIGIN, nodeEnv),
};

if (!env.mongoUri) {
  throw new Error('MONGODB_URI is required. Set it in backend/.env.');
}

if (!env.jwtSecret || env.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be set to at least 32 characters in backend/.env.');
}
if (env.nodeEnv === 'production' && env.jwtSecret.startsWith('replace-')) {
  throw new Error('Set JWT_SECRET to a unique random value before running in production.');
}

export default env;

