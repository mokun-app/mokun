import { InventoryLedger } from "./inventory";
import { OrderService } from "./orders";

export function runDemo(): number | null {
  const ledger = new InventoryLedger();
  ledger.receive("tea", 10);
  const orders = new OrderService(ledger);
  return orders.placeOrder("tea", 3, 250, 10);
}
