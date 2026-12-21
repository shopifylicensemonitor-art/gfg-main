/**
 * middleware/session.js — JWT session verification middleware.
 *
 * Requires a valid JWT Bearer token in the Authorization header.
 */

const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || null;

// Only the Gmail account-connection OAuth endpoints are public.
const PUBLIC_PATHS = new Set(['/api/accounts/callback', '/api/accounts/auth-url']);

/** Middleware that requires a valid JWT Bearer token. */
function requireAuth(req, res, next) {
  if (PUBLIC_PATHS.has(`${req.baseUrl}${req.path}`)) {
    return next();
  }

  // Try JWT Bearer token
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    if (!JWT_SECRET) {
      return res.status(401).json({ error: 'Unauthorized. JWT authentication is not configured.' });
    }

    try {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, JWT_SECRET);
      req.user = decoded;
      return next();
    } catch (_) {
      return res.status(401).json({ error: 'Unauthorized. Invalid or expired token.' });
    }
  }

  return res.status(401).json({ error: 'Unauthorized. Please sign in.' });
}

module.exports = { requireAuth };
