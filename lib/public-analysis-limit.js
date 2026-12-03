import { createHmac } from 'node:crypto';
import { pool } from './db';

let ready;
export async function reservePublicAnalysis(address) {
  ready ??= pool.query(`
    CREATE TABLE IF NOT EXISTS forever_quiz_analysis_limits (
      bucket text NOT NULL,
      window_start bigint NOT NULL,
      hits integer NOT NULL,
      PRIMARY KEY (bucket, window_start)
    )
  `).catch((error) => { ready = undefined; throw error; });
  await ready;
  const minute = Math.floor(Date.now() / 60000);
  const digest = createHmac('sha256', process.env.SKIN_RESULTS_SECRET).update(address).digest('hex');
  await pool.query('DELETE FROM forever_quiz_analysis_limits WHERE window_start < $1', [minute - 60]);
  for (const [bucket, windowStart, limit] of [[digest, minute, 4], ['public-total', minute, 30]]) {
    const result = await pool.query(`
      INSERT INTO forever_quiz_analysis_limits VALUES ($1, $2, 1)
      ON CONFLICT (bucket, window_start) DO UPDATE SET hits = forever_quiz_analysis_limits.hits + 1
      WHERE forever_quiz_analysis_limits.hits < $3
      RETURNING hits
    `, [bucket, windowStart, limit]);
    if (result.rowCount !== 1) return false;
  }
  return true;
}
