import Seller from './seller-model.js';
import { listOrders } from './order-store.js';

export function checkLimit(limit) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Limit must be between 1 and 100');
  }

  return limit;
}

export const resolvers = {
  Query: {
    seller: async (_parent, { id }) => {
      return await Seller.findOne({ id }).select('-_id');
    },
    sellers: async () => {
      return await Seller.find().select('-_id');
    }
  },

  Seller: {
    shippedOrders: async (seller, { limit = 5 }) => {
      const validLimit = checkLimit(limit);

      // Keep filtering and database access in the store layer.
      return await listOrders({
        sellerId: seller.id,
        status: 'Shipped',
        limit: validLimit
      });
    }
  }
};
