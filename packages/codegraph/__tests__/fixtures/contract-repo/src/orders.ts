import { InventoryLedger } from "./inventory";
import { applyDiscount, totalFor } from "./pricing";

export class OrderService {
  constructor(private readonly ledger: InventoryLedger) {}

  placeOrder(sku: string, quantity: number, unitPrice: number, discount = 0): number | null {
    if (!this.ledger.reserve(sku, quantity)) return null;
    return applyDiscount(totalFor(unitPrice, quantity), discount);
  }
}
