import mongoose from 'mongoose';
import Seller from './seller-model.js';
import Order from './order-model.js';

async function seedSellers() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    const sellers = [
      { id: 'seller-101', name: 'ABC Store', city: 'Bengaluru' },
      { id: 'seller-102', name: 'XYZ Store', city: 'Mumbai' }
    ];

    for (const seller of sellers) {
      await Seller.updateOne(
        { id: seller.id },
        { $set: seller },
        { upsert: true }
      );
    }

    const orders = [
      {
        id: 'DAY10-ORD-101',
        sellerId: 'seller-101',
        customer: 'Customer A',
        product: 'Laptop',
        status: 'Shipped'
      },
      {
        id: 'DAY10-ORD-102',
        sellerId: 'seller-101',
        customer: 'Customer B',
        product: 'Keyboard',
        status: 'Shipped'
      },
      {
        id: 'DAY10-ORD-103',
        sellerId: 'seller-101',
        customer: 'Customer C',
        product: 'Mouse',
        status: 'Pending'
      },
      {
        id: 'DAY10-ORD-104',
        sellerId: 'seller-102',
        customer: 'Customer D',
        product: 'Phone',
        status: 'Shipped'
      },
      {
        id: 'DAY10-ORD-105',
        sellerId: 'seller-102',
        customer: 'Customer E',
        product: 'Tablet',
        status: 'Shipped'
      }
    ];

    for (const order of orders) {
      await Order.updateOne(
        { id: order.id },
        { $set: order },
        { upsert: true }
      );
    }

    console.log('Sample sellers and orders seeded successfully.');
  } catch (error) {
    console.error('Seeding failed:', error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seedSellers();