export function applyDiscount(total: number, percent: number): number {
  return Math.round(total * (1 - percent / 100));
}

export function totalFor(unitPrice: number, quantity: number): number {
  return unitPrice * quantity;
}
