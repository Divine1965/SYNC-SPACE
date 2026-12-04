import env from '../config/env.js';
import logError from '../utils/logError.js';

export function errorHandler(error, _request, response, _next) {
  let candidateStatus = error.statusCode ?? error.status;
  let message = error.message;

  if (error.code === 11000) {
    candidateStatus = 409;
    message = 'A record with the provided unique value already exists.';
  } else if (error.name === 'ValidationError' || error.name === 'CastError') {
    candidateStatus = 400;
    message = 'Request data is invalid.';
  }

  const statusCode = Number.isInteger(candidateStatus) && candidateStatus >= 400 && candidateStatus <= 599
    ? candidateStatus
    : 500;
  const responseMessage = statusCode >= 500 && env.nodeEnv === 'production'
    ? 'An unexpected server error occurred.'
    : message;

  if (statusCode >= 500) {
    logError('Unhandled API request error.', error);
  }

  const body = {
    status: 'error',
    message: responseMessage,
  };
  if (error.details) {
    body.details = error.details;
  }
  return response.status(statusCode).json(body);
}

