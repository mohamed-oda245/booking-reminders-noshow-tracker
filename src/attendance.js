// End of day: what actually happened to each booking, and the no-show rate that comes out of it.
// A booking resolves when its start time plus the grace period has passed.

const GRACE_MIN = 30;

function resolve(bookings, nowISO, graceMin) {
  const grace = (graceMin == null ? GRACE_MIN : graceMin) * 60000;
  const now = new Date(nowISO).getTime();
  const res = { attended: [], noShow: [], cancelled: [], pending: [] };
  for (const b of bookings) {
    if (!b || !b.startAt) continue;
    const start = new Date(b.startAt).getTime();
    if (b.status === 'cancelled') { res.cancelled.push(b.id); continue; }
    if (b.status === 'attended') { res.attended.push(b.id); continue; }
    if (b.status === 'no_show') { res.noShow.push(b.id); continue; }
    if (start + grace > now) { res.pending.push(b.id); continue; }
    res.noShow.push(b.id);
  }
  return res;
}

function noShowRate(bookings, nowISO, graceMin) {
  const r = resolve(bookings, nowISO, graceMin);
  const expected = r.attended.length + r.noShow.length;
  return expected ? Math.round((r.noShow.length / expected) * 1000) / 10 : null;
}

function byService(bookings, nowISO, graceMin) {
  const r = resolve(bookings, nowISO, graceMin);
  const seen = {};
  for (const b of bookings) {
    const key = b.serviceEn || b.serviceAr || 'other';
    seen[key] = seen[key] || { service: key, attended: 0, noShow: 0 };
    if (r.attended.includes(b.id)) seen[key].attended += 1;
    if (r.noShow.includes(b.id)) seen[key].noShow += 1;
  }
  return Object.values(seen).map((s) => {
    const expected = s.attended + s.noShow;
    s.rate = expected ? Math.round((s.noShow / expected) * 1000) / 10 : null;
    return s;
  });
}

module.exports = { resolve, noShowRate, byService, GRACE_MIN };
