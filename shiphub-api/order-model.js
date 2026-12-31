import mongoose from 'mongoose';

const orderSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true
    },
    idempotencyKey: {
      type: String,
      unique: true,
      sparse: true
    },
    customer: {
      type: String,
      required: true
    },
    product: {
      type: String,
      required: true
    },
      sellerId: {
      type: String,
      index: true
    },
    status: {
      type: String,
      required: true,
      enum: ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'],
      default: 'Pending'
    },
    shipmentState: {
      type: String,
      enum: ['created', 'label_created', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'returned']
    },
    trackingNumber: {
      type: String,
      unique: true,
      sparse: true
    },
    lastCarrierEventAt: Date,
    shipmentHistory: [{
      eventId: { type: String, required: true },
      carrier: { type: String, required: true },
      status: { type: String, required: true },
      shipmentState: { type: String, required: true },
      occurredAt: { type: Date, required: true }
    }],
    failedDeliveryAttempts: {
      type: Number,
      min: 0,
      max: 3,
      default: 0
    },
    priority: {
      type: String,
      enum: ['low', 'normal', 'high'],
      default: 'normal'
    }
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform: (_doc, ret) => {
        delete ret._id;
        delete ret.idempotencyKey;
        return ret;
      }
    }
  }
);
orderSchema.index({
  priority: 1,
  createdAt: -1,
  id: 1
});
const Order = mongoose.model('Order', orderSchema);

export default Order;
