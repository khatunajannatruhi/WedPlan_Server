function notFoundHandler(req, res, _next) {
  res.status(404).json({
    message: `API route not found: ${req.method} ${req.originalUrl}`,
    code: 'NOT_FOUND',
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  console.error('Server error:', err);

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON payload.', code: 'INVALID_JSON' });
  }

  if (err.code === 11000) {
    return res.status(409).json({
      message: 'A record with this unique value already exists.',
      code: 'DUPLICATE_RECORD',
    });
  }

  const statusCode = err.statusCode || err.status || 500;
  res.status(statusCode).json({
    message:
      statusCode >= 500 && process.env.NODE_ENV === 'production'
        ? 'An unexpected server error occurred.'
        : err.message || 'Internal server error',
    code: err.code || 'INTERNAL_ERROR',
  });
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
