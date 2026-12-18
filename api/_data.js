// One door for menu, prices and orders.
//
// Everything that reads the menu or writes an order goes through these functions, so the
// source can later switch from our own store to Nathaniel's Square account without a rewrite.
// Today MENU_SOURCE is not set, so it is always our own store.

import { getContent, saveOrder, listOrders, setOrderStatus, deleteOrder } from './_store.js';
import * as square from './_square.js';

export const SOURCE = process.env.MENU_SOURCE === 'square' && square.isConnected() ? 'square' : 'own';

// Menu sections with items, sizes and prices, in the shape the website already uses.
export async function getMenu() {
  if (SOURCE === 'square') return square.getMenu();
  return (await getContent()).menu;
}

// Saves a new pickup order. Returns the saved order.
export async function createOrder(order) {
  if (SOURCE === 'square') {
    // Keep our own copy either way, so the Orders tab keeps working.
    await saveOrder(order);
    await square.createOrder(order);
    return order;
  }
  return saveOrder(order);
}

export const getOrders = fromDate => listOrders(fromDate);
export const updateOrderStatus = (id, status) => setOrderStatus(id, status);
export const removeOrder = id => deleteOrder(id);
