/* Browser bundle of src/: tracker, reminders, attendance, follow-up. Same code as the tests. */
(function () {
  var modules = {}, cache = {};
  function define(n, f) { modules[n] = f; }
  function req(n) { if (cache[n]) return cache[n].exports; var m = { exports: {} }; cache[n] = m; modules[n](m, m.exports); return m.exports; }

define("tracker", function (module, exports) {
// Booking state machine. One place that decides what a booking is allowed to become next.
// States: scheduled -> confirmed -> attended | no_show | cancelled | rescheduled
// Anything else is rejected, so a late webhook cannot turn an attended visit into a no-show.

const ALLOWED = {
  scheduled: ['confirmed', 'cancelled', 'rescheduled', 'attended', 'no_show'],
  confirmed: ['cancelled', 'rescheduled', 'attended', 'no_show'],
  rescheduled: ['confirmed', 'cancelled', 'attended', 'no_show'],
  attended: [],
  no_show: ['attended'], // a late check-in correction, kept explicit and rare
  cancelled: [],
};

function canMove(from, to) {
  return (ALLOWED[from] || []).includes(to);
}

function transition(booking, event) {
  const to = String((event && event.to) || '');
  const at = String((event && event.at) || '');
  if (!canMove(booking.status, to)) {
    return { ok: false, reason: 'not allowed: ' + booking.status + ' -> ' + to, booking };
  }
  const next = Object.assign({}, booking, { status: to, updatedAt: at });
  if (to === 'confirmed') next.confirmedAt = at;
  if (to === 'attended') next.arrivedAt = at;
  if (to === 'no_show') next.noShowMarkedAt = at;
  if (to === 'cancelled') next.cancelledAt = at;
  if (to === 'rescheduled') next.rescheduledAt = at;
  return { ok: true, booking: next };
}

module.exports = { ALLOWED, canMove, transition };

});

define("reminders", function (module, exports) {
// Which reminders are due right now, and what each one says.
// Two reminders per booking: one the day before, one two hours before.
// Cancelled, attended and no-show bookings are never reminded.

const WINDOW_MS = 30 * 60 * 1000; // a reminder is due inside a 30 minute band, so a 15 minute schedule never misses or doubles

function hoursUntil(startAt, nowISO) {
  return (new Date(startAt).getTime() - new Date(nowISO).getTime()) / 3600000;
}

function text(b, kind) {
  const ar = (b.lang || 'ar') === 'ar';
  const when = ar ? b.whenAr : b.whenEn;
  if (kind === '24h') {
    return ar
      ? 'أهلاً ' + b.name + '، فاكرينك بكره في ' + b.serviceAr + ' الساعة ' + when + ' في ' + b.branchAr + '. تحب تأكد الحضور؟ رد بـ ١ للتأكيد أو ٢ لتغيير الميعاد.'
      : 'Hi ' + b.name + ', a reminder for tomorrow: ' + b.serviceEn + ' at ' + when + ' at ' + b.branchEn + '. Reply 1 to confirm or 2 to change the time.';
  }
  return ar
    ? b.name + '، ميعادك بعد ساعتين (' + when + '). لو جاي قول ١، ولو محتاج تأجله قول ٢.'
    : b.name + ', your appointment is in two hours (' + when + '). Reply 1 if you are coming, 2 to move it.';
}

function dueReminders(bookings, nowISO) {
  const out = [];
  for (const b of bookings) {
    if (!b || !b.startAt) continue;
    if (['cancelled', 'attended', 'no_show'].includes(b.status)) continue;
    const h = hoursUntil(b.startAt, nowISO);
    if (h < 0) continue;
    const reminded = b.reminded || {};
    if (!reminded.t24 && Math.abs(h - 24) <= WINDOW_MS / 3600000) {
      out.push({ bookingId: b.id, kind: '24h', text: text(b, '24h') });
      continue;
    }
    if (!reminded.t2 && Math.abs(h - 2) <= WINDOW_MS / 3600000) {
      out.push({ bookingId: b.id, kind: '2h', text: text(b, '2h') });
    }
  }
  return out;
}

module.exports = { dueReminders, hoursUntil, text };

});

define("attendance", function (module, exports) {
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

});

define("followup", function (module, exports) {
// What to do next with the bookings that went wrong.
// A no-show gets one rebooking message, a late cancellation releases the slot to the waitlist.

function followUpQueue(bookings, nowISO, opts) {
  const hours = (opts && opts.noShowFollowUpHours) || 12;
  const now = new Date(nowISO).getTime();
  const out = [];
  for (const b of bookings) {
    const ar = (b.lang || 'ar') === 'ar';
    if (b.status === 'no_show' && b.noShowMarkedAt && !b.followedUpAt) {
      const age = (now - new Date(b.noShowMarkedAt).getTime()) / 3600000;
      if (age <= hours) {
        out.push({
          bookingId: b.id,
          action: 'rebook',
          text: ar
            ? 'وحشنا ناقصينك النهارده ' + b.name + '. تحب نحجزلك ميعاد تاني الأسبوع ده؟'
            : 'We missed you today, ' + b.name + '. Would you like another appointment this week?',
        });
      }
    }
    if (b.status === 'cancelled' && b.cancelledAt && b.startAt) {
      const lead = (new Date(b.startAt).getTime() - new Date(b.cancelledAt).getTime()) / 3600000;
      if (lead <= 24 && !b.slotReleasedAt) {
        out.push({ bookingId: b.id, action: 'fill_slot', text: 'Slot released, offer it to the waitlist: ' + (b.serviceEn || b.serviceAr) });
      }
    }
  }
  return out;
}

module.exports = { followUpQueue };

});

  window.BNT = { tracker: req("tracker"), reminders: req("reminders"), attendance: req("attendance"), followup: req("followup") };
})();
