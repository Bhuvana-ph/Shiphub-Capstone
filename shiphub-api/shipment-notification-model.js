import mongoose from 'mongoose';

const shipmentNotificationSchema = new mongoose.Schema({
  eventKey: { type: String, required: true, unique: true },
  carrier: { type: String, required: true },
  eventId: { type: String, required: true },
  tracking: { type: String, required: true },
  shipmentState: { type: String, required: true },
  message: { type: String, required: true }
}, { timestamps: true, versionKey: false });

export default mongoose.model('ShipmentNotification', shipmentNotificationSchema);
