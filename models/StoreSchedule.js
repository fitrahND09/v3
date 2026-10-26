const mongoose = require('mongoose');

const closureSchema = new mongoose.Schema({
  startDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  endDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  reason: { type: String, trim: true, maxlength: 120, default: 'Libur' },
});

const storeScheduleSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'default' },
    fridayClosed: { type: Boolean, default: true },
    closures: { type: [closureSchema], default: [] },
  },
  { timestamps: true, versionKey: false }
);

module.exports = mongoose.models.StoreSchedule || mongoose.model('StoreSchedule', storeScheduleSchema);
