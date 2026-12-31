import mongoose from 'mongoose';

const carrierEventSchema = new mongoose.Schema({
  carrier: { type: String, required: true },
  eventId: { type: String, required: true },
  tracking: { type: String, required: true },
  status: { type: String, required: true },
  occurredAt: { type: Date, required: true },
  state: { type: String, enum: ['processing', 'applied', 'ignored', 'rejected'], required: true },
  response: { type: mongoose.Schema.Types.Mixed }
}, { timestamps: true, versionKey: false });

carrierEventSchema.index({ carrier: 1, eventId: 1 }, { unique: true });

export default mongoose.model('CarrierEvent', carrierEventSchema);
