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
