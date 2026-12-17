import { useCartStore } from "@/store/cart-store"
import { calculateTotals } from "@/lib/pricing"

export function useCart() {
  const store = useCartStore()

  return {
    ...store,
    ...calculateTotals(store.items),
  }
}
