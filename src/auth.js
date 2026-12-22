const { createHmac, timingSafeEqual } = require('node:crypto');

function isValidBearerToken(expected, authorization) {
  if (typeof expected !== 'string' || !expected || typeof authorization !== 'string') return false;
  if (!authorization.startsWith('Bearer ')) return false;

  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(authorization.slice(7));
  return suppliedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(suppliedBuffer, expectedBuffer);
}

function isValidMetaSignature(appSecret, signature, rawBody) {
  if (typeof appSecret !== 'string' || !appSecret || typeof signature !== 'string' || !Buffer.isBuffer(rawBody)) {
    return false;
  }

  const match = /^sha256=([a-f0-9]{64})$/i.exec(signature);
  if (!match) return false;

  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  const supplied = Buffer.from(match[1], 'hex');
  return timingSafeEqual(supplied, expected);
}

module.exports = { isValidBearerToken, isValidMetaSignature };
