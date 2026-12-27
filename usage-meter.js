'use strict';
// Records each AI request and enforces the tenant plan's monthly limit (usage_limits table).
const RESERVE = `INSERT INTO usage_events(tenant_id,user_id,event_type)
 SELECT $1::uuid,$2::uuid,'ai_request'
 WHERE (SELECT count(*) FROM usage_events WHERE tenant_id=$1::uuid AND event_type='ai_request' AND created_at>=date_trunc('month',now()))
     < (SELECT l.monthly_ai_requests FROM tenants t JOIN usage_limits l ON l.plan=t.plan WHERE t.id=$1::uuid)
 RETURNING id`;
function usageMeter(pool) {
  return async function (req, res, next) {
    try {
      const user = req.session.user;
      const q = await pool.query(RESERVE, [user.tenant_id, user.id]);
      if (!q.rowCount) return res.status(429).json({ error: 'Monthly AI request limit reached.' });
      // A request that failed does not count against the limit.
      res.on('finish', function () {
        if (res.statusCode >= 400) pool.query('DELETE FROM usage_events WHERE id=$1', [q.rows[0].id]).catch(function (e) { console.error('Usage cleanup failed:', e.message); });
      });
      next();
    } catch (e) { next(e); }
  };
}
module.exports = { usageMeter };
