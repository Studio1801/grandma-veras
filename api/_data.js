// One door for menu, prices and orders.
//
// Everything that reads the menu or writes an order goes through these functions.
// The menu and prices always come from our own store (the dashboard); Square only takes payment.

import { getContent, saveOrder, listOrders, setOrderStatus, deleteOrder } from './_store.js';

export const SOURCE = 'own';

// Menu sections with items, sizes and prices, in the shape the website already uses.
export async function getMenu() {
  return (await getContent()).menu;
}

// Saves a new pickup order. Returns the saved order. (Card payment goes through Square separately: see order.js.)
export async function createOrder(order) {
  return saveOrder(order);
}

export const getOrders = fromDate => listOrders(fromDate);
export const updateOrderStatus = (id, status) => setOrderStatus(id, status);
export const removeOrder = id => deleteOrder(id);
