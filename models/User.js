const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    // Data dari akun Google (diisi otomatis setiap kali login)
    googleId: { type: String, required: true, unique: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    googleName: { type: String, default: '' },
    picture: { type: String, default: '' },
    lastLoginAt: { type: Date },
    termsAccepted: { type: Boolean },
    termsAcceptedAt: { type: Date },
    termsVersion: { type: String, default: '' },

    // Data dari form (diisi pengguna setelah login)
    profile: {
      nama: { type: String, trim: true, maxlength: 100 },
      noHp: { type: String, trim: true, maxlength: 20 },
      alamat: { type: String, trim: true, maxlength: 500 },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
