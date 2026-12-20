const mongoose = require('mongoose');
const { watchModel } = require('../services/memoryCache');
const caches = require('../services/caches');
const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { ROLES } = require('../utils/constants');

const { ObjectId } = mongoose.Schema.Types;
const emptyToUndefined = (v) => (v === '' || v === null ? undefined : v);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // Registration number for students, username for staff and admins. Used to log in.
    regNumber: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 40 },
    email: { type: String, trim: true, lowercase: true, maxlength: 160, set: emptyToUndefined },
    phone: { type: String, trim: true, maxlength: 30, set: emptyToUndefined },
    role: { type: String, enum: Object.values(ROLES), required: true, index: true },
    passwordHash: { type: String, required: true, select: false },
    mustChangePassword: { type: Boolean, default: true },
    status: { type: String, enum: ['active', 'suspended'], default: 'active', index: true },
    class: { type: ObjectId, ref: 'Class', index: true },
    staffClasses: [{ type: ObjectId, ref: 'Class' }],
    staffSubjects: [{ type: ObjectId, ref: 'Subject' }],
    permissions: {
      viewUnreleasedResults: { type: Boolean, default: false },
    },
    avatar: { url: String, publicId: String },
    tokenVersion: { type: Number, default: 0, select: false },
    activeSessionId: { type: String, select: false },
    resetTokenHash: { type: String, select: false },
    resetTokenExpires: { type: Date, select: false },
    lastLoginAt: Date,
  },
  { timestamps: true }
);

userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } }
);
userSchema.index({ role: 1, name: 1 });

userSchema.statics.hashPassword = function hashPassword(plain) {
  return bcrypt.hash(String(plain), config.bcryptRounds);
};

userSchema.methods.setPassword = async function setPassword(plain) {
  this.passwordHash = await bcrypt.hash(String(plain), config.bcryptRounds);
};

userSchema.methods.comparePassword = function comparePassword(plain) {
  if (!this.passwordHash) return Promise.resolve(false);
  return bcrypt.compare(String(plain), this.passwordHash);
};

userSchema.set('toJSON', {
  transform(doc, ret) {
    delete ret.passwordHash;
    delete ret.tokenVersion;
    delete ret.activeSessionId;
    delete ret.resetTokenHash;
    delete ret.resetTokenExpires;
    delete ret.__v;
    return ret;
  },
});

// Keep the in-memory caches in step with changes made through this server
watchModel(userSchema, (id) => (id ? caches.users.delete(id) : caches.users.clear()));

module.exports = mongoose.model('User', userSchema);
