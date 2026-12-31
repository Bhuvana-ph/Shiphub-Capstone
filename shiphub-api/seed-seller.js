import mongoose from 'mongoose';
import Seller from './seller-model.js';
import Order from './order-model.js';
import { hashPassword } from './passwords.js';

async function seedSellers() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    const sellers = [
      {
        id: 'seller-101', name: 'ABC Store', city: 'Bengaluru',
        email: process.env.SEED_SELLER_101_EMAIL,
        password: process.env.SEED_SELLER_101_PASSWORD
      },
      {
        id: 'seller-102', name: 'XYZ Store', city: 'Mumbai',
        email: process.env.SEED_SELLER_102_EMAIL,
        password: process.env.SEED_SELLER_102_PASSWORD
      }
    ];

    for (const seller of sellers) {
      const { password, ...profile } = seller;
      const update = { ...profile, role: 'seller', isActive: true };
      if (seller.email || password) {
        if (!seller.email || !password) {
          throw new Error(`Both email and password are required to seed ${seller.id}`);
        }
        update.passwordHash = await hashPassword(password);
      } else {
        delete update.email;
      }
      await Seller.updateOne(
        { id: seller.id },
        { $set: update },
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