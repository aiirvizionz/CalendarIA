
/** All queries run in one transaction, under the same role as the old Data API.
 * Only the Google subject verified by the Edge Function reaches these methods.
 */
export function createCategoryStore(pool, defaults, {pause = ms => new Promise(resolve => setTimeout(resolve, ms))} = {}) {
  async function transaction(sub, action) {
    return pool.begin(async tx => {
      await tx`set local role service_role`;
      await tx`set local statement_timeout = '5s'`;
      await tx`set local lock_timeout = '3s'`;
      // Serialize initialization, replacement and deletion for this account.
      await tx`select pg_advisory_xact_lock(hashtextextended(${'calendaria:event-types:' + sub}, 0))`;
      return action(tx);
    });
  }
  async function parent(tx, sub) {
    await tx`insert into public.user_event_preferences (google_sub) values (${sub}) on conflict (google_sub) do nothing`;
  }
  async function read(tx, sub) {
    const rows = await tx`select id, name, name_key, google_color_id, position from public.event_types where google_sub = ${sub} order by position, created_at`;
    return rows.map(row => ({
      id: String(row.id), name: row.name, key: row.name_key,
      googleColorId: Number(row.google_color_id), position: Number(row.position),
    }));
  }
  async function upsert(tx, sub, rows) {
    await tx`insert into public.event_types (google_sub, name, name_key, google_color_id, position)
      select ${sub}, x.name, x.name_key, x.google_color_id, x.position
      from jsonb_to_recordset(${tx.json(rows)}::jsonb) as x(name text, name_key text, google_color_id smallint, position smallint)
      on conflict (google_sub, name_key) do update
      set name=excluded.name, google_color_id=excluded.google_color_id, position=excluded.position, updated_at=now()`;
  }
  async function list(sub) {
    // Only the idempotent read/initialize transaction can be retried.
    for (let attempt = 0; ; attempt++) {
      try {
        return await transaction(sub, async tx => {
          await parent(tx, sub);
          const existing = await read(tx, sub);
          if (existing.length) return existing;
          await upsert(tx, sub, defaults);
          return read(tx, sub);
        });
      } catch (error) {
        if (attempt || !isTransient(error)) throw error;
        await pause(200);
      }
    }
  }
  async function replace(sub, rows) {
    return transaction(sub, async tx => {
      await parent(tx, sub);
      await upsert(tx, sub, rows);
      await tx`delete from public.event_types where google_sub = ${sub}
        and name_key not in (select value from jsonb_array_elements_text(${tx.json(rows.map(row => row.name_key))}::jsonb))`;
      return read(tx, sub);
    });
  }
  async function remove(sub) {
    return transaction(sub, tx => tx`delete from public.user_event_preferences where google_sub = ${sub}`);
  }
  // Read-only, no user data, uses the exact same DB connection and role.
  async function probe() {
    return pool.begin(async tx => {
      await tx`set local role service_role`;
      await tx`set local statement_timeout = '3s'`;
      await tx`select 1 from public.event_types limit 1`;
      await tx`select 1 from public.user_event_preferences limit 1`;
    });
  }
  return {list, replace, remove, probe};
}
export function isTransient(error) {
  const code = String(error?.code || '');
  return /^(08|53)/.test(code) || ['40001','40P01','55P03','57014','57P01','57P02','57P03','ECONNRESET','ETIMEDOUT','ECONNREFUSED','EPIPE','CONNECTION_CLOSED','CONNECTION_ENDED','CONNECT_TIMEOUT','CONNECTION_DESTROYED'].includes(code);
}
