import jwt from 'jsonwebtoken';
import Seller from './seller-model.js';
import { getOrderById } from './order-store.js';
import { verifyPassword, DUMMY_PASSWORD_HASH } from './passwords.js';

const JWT_ISSUER = 'shiphub-api';
const JWT_AUDIENCE = 'shiphub-api';

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  let secretBytes;
  if (typeof secret === 'string' && /^(?:[0-9a-f]{2})+$/i.test(secret)) {
    secretBytes = Buffer.from(secret, 'hex');
  } else if (typeof secret === 'string' && /^[A-Za-z0-9_-]+$/.test(secret)) {
    const decoded = Buffer.from(secret, 'base64url');
    if (decoded.toString('base64url') === secret) secretBytes = decoded;
  }
  const uniqueByteCount = secretBytes ? new Set(secretBytes).size : 0;
  if (
    typeof secret !== 'string' ||
    !secretBytes ||
    secretBytes.length < 32 ||
    uniqueByteCount < 16 ||
    /replace|change[-_ ]?me|example|default/i.test(secret)
  ) {
    throw new Error('JWT_SECRET must be at least 32 random bytes encoded as hex or base64url');
  }
  return secret;
}

export function assertJwtConfiguration() {
  return getJwtSecret();
}

export function signSellerToken(seller) {
  return jwt.sign(
    { role: seller.role },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      subject: String(seller.id),
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: '1h'
    }
  );
}

export async function login(req, res, next) {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  try {
  const seller = email && email.length <= 254 && password.length >= 10 && password.length <= 1024
      ? await Seller.findOne({ email }).select('+passwordHash')
      : null;
    const passwordValid = await verifyPassword(password || 'invalid-password', seller?.passwordHash || DUMMY_PASSWORD_HASH);
    if (!seller || !seller.isActive || !passwordValid) {
      return res.status(401).json({ success: false, error: 'Invalid email or password' });
    }
    if (!['seller', 'admin'].includes(seller.role)) {
      return res.status(401).json({ success: false, error: 'Invalid email or password' });
    }

    const token = signSellerToken(seller);
    return res.json({
      success: true,
      token,
      tokenType: 'Bearer',
      expiresIn: 3600,
      seller: { id: seller.id, name: seller.name, role: seller.role }
    });
  } catch (error) {
    return next(error);
  }
}

export async function authenticate(req, res, next) {
  const authorization = req.get?.('authorization') || req.headers?.authorization;
  if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }
  const token = authorization.slice(7).trim();
  if (!token) return res.status(401).json({ success: false, error: 'Authentication required' });

  try {
    const claims = jwt.verify(token, getJwtSecret(), {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE
    });
    if (
      typeof claims.sub !== 'string' ||
      typeof claims.iat !== 'number' ||
      typeof claims.exp !== 'number' ||
      !['seller', 'admin'].includes(claims.role)
    ) {
      return res.status(401).json({ success: false, error: 'Invalid or expired token' });
    }
    const seller = await Seller.findOne({ id: claims.sub });
    if (!seller || !seller.isActive || seller.role !== claims.role) {
      return res.status(401).json({ success: false, error: 'Invalid or expired token' });
    }
    req.auth = { sellerId: seller.id, role: seller.role };
    return next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError || error instanceof jwt.NotBeforeError) {
      return res.status(401).json({ success: false, error: 'Invalid or expired token' });
    }
    return next(error);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.auth) return res.status(401).json({ success: false, error: 'Authentication required' });
    if (!allowedRoles.includes(req.auth.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient role' });
    }
    return next();
  };
}

export async function ownedOrder(req, res, next) {
  if (!req.auth) return res.status(401).json({ success: false, error: 'Authentication required' });
  try {
    const order = await getOrderById(req.params.id);
    if (!order || String(order.sellerId) !== String(req.auth.sellerId)) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }
    req.order = order;
    return next();
  } catch (error) {
    return next(error);
  }
}
