export interface StockItem {
  sku: string;
  quantity: number;
}

export class InventoryLedger {
  private items = new Map<string, StockItem>();

  receive(sku: string, quantity: number): StockItem {
    const current = this.items.get(sku) ?? { sku, quantity: 0 };
    current.quantity += quantity;
    this.items.set(sku, current);
    return current;
  }

  reserve(sku: string, quantity: number): boolean {
    const current = this.items.get(sku);
    if (!current || current.quantity < quantity) return false;
    current.quantity -= quantity;
    return true;
  }
}
