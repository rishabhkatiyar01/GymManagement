const mongoose = require('mongoose');
const { z } = require('zod');
const { AppError } = require('../utils/errors');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'is not a valid id');

const validate =
  (schema, source = 'body') =>
  (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const issue = result.error.issues[0];
      const where = issue.path.length ? `${issue.path.join('.')} ` : '';
      return next(new AppError(400, `${where}${issue.message}`.trim(), 'VALIDATION'));
    }
    req[source] = result.data;
    next();
  };

// Rejects malformed :id params before they reach the database.
const validId = (name = 'id') => (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params[name]) || String(req.params[name]).length !== 24) {
    return next(new AppError(404, 'Not found.', 'NOT_FOUND'));
  }
  next();
};

module.exports = { validate, validId, objectId };
