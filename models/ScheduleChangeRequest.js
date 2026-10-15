const mongoose = require('mongoose');

const scheduleSchema = new mongoose.Schema(
  {
    studio: { type: Number, required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    startTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    endTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
  },
  { _id: false }
);

const scheduleChangeRequestSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    current: { type: scheduleSchema, required: true },
    requested: { type: scheduleSchema, required: true },
    applied: { type: scheduleSchema },
    userNote: { type: String, trim: true, maxlength: 500, default: '' },
    adminNote: { type: String, trim: true, maxlength: 500, default: '' },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'withdrawn'],
      default: 'pending',
      required: true,
    },
    processingAt: { type: Date },
    processedAt: { type: Date },
    processedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

// Hanya satu permintaan yang menunggu keputusan untuk satu booking.
scheduleChangeRequestSchema.index(
  { booking: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);
scheduleChangeRequestSchema.index({ user: 1, createdAt: -1 });
scheduleChangeRequestSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.models.ScheduleChangeRequest ||
  mongoose.model('ScheduleChangeRequest', scheduleChangeRequestSchema);
