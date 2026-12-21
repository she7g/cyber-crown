// Refuses the request unless the API key has the access grant (or, with a list, at least one of them).
// It must come after authenticateClan, which sets req.clan.
function requireScope(scopes) {
  const accepted = Array.isArray(scopes) ? scopes : [scopes];

  return (req, res, next) => {
    const granted = req.clan.apiScopes ?? [];

    if (accepted.some((scope) => granted.includes(scope))) return next();

    return res.status(403).json({
      error: `This API key does not have the "${accepted.join('" or "')}" access grant. The clan owner can turn it on with /apiaccess.`,
    });
  };
}

module.exports = requireScope;
