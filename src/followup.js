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
