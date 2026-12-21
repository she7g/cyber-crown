const { parseApiKey, verifyApiKey } = require('../../services/apiKeys');
const clans = require('../../database/repositories/clans');

// Expects the header "Authorization: Bearer <api key>".
function extractKey(req) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  return scheme && scheme.toLowerCase() === 'bearer' ? token : null;
}

// Identifies the clan from its API key. The clan is never read from the request body or URL,
// so one clan cannot act on behalf of another.
async function authenticateClan(req, res, next) {
  try {
    const key = extractKey(req);
    const parsed = parseApiKey(key);
    const record = parsed ? await clans.findForAuth(parsed.prefix) : null;

    if (!record || !verifyApiKey(key, record.apiKeyHash)) {
      return res.status(401).json({ error: 'Invalid or missing API key.' });
    }

    req.clan = record.clan;
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = authenticateClan;
