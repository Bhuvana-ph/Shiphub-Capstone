import mongoose from 'mongoose';

const sellerSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true
    },
    name: {
      type: String,
      required: true
    },
    city: {
      type: String,
      required: true
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

const Seller = mongoose.model('Seller', sellerSchema);

export default Seller;