const StoreSchedule = require('../models/StoreSchedule');
const B = require('./booking');

async function getStoreSchedule() {
  const existing = await StoreSchedule.findById('default').lean();
  if (existing) return existing;
  try {
    const created = await StoreSchedule.create({ _id: 'default', fridayClosed: true, closures: [] });
    return created.toObject();
  } catch (error) {
    if (error.code !== 11000) throw error;
    return StoreSchedule.findById('default').lean();
  }
}

function getClosureForDate(date, schedule) {
  if (!B.isValidDate(date)) return null;
  const closures = schedule && Array.isArray(schedule.closures) ? schedule.closures : [];
  const closure = closures.find((item) => date >= item.startDate && date <= item.endDate);
  if (closure) return { id: String(closure._id), reason: closure.reason || 'Libur' };

  const dayOfWeek = new Date(date + 'T00:00:00Z').getUTCDay();
  if (schedule && schedule.fridayClosed && dayOfWeek === 5) {
    return { reason: 'Libur rutin setiap Jumat.' };
  }
  return null;
}

function getClosureError(closure) {
  return closure ? 'Toko tutup pada tanggal yang dipilih. ' + closure.reason : null;
}

module.exports = { getStoreSchedule, getClosureForDate, getClosureError };
