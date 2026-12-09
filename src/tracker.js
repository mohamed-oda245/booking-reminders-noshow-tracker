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
