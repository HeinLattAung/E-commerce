import { FREE_SHIPPING_THRESHOLD, SHIPPING_PRICE, TAX_RATE } from "@/lib/constants"

const toCents = (amount: number) => Math.round(amount * 100)

/**
 * Order totals, added up in whole cents so they match what Stripe charges.
 * The cart uses this for display; the server uses it for the real charge.
 */
export function calculateTotals(items: { price: number; quantity: number }[]) {
  const itemsCents = items.reduce(
    (sum, item) => sum + toCents(item.price) * item.quantity,
    0
  )
  const shippingCents =
    itemsCents >= toCents(FREE_SHIPPING_THRESHOLD) ? 0 : toCents(SHIPPING_PRICE)
  const taxCents = Math.round(itemsCents * TAX_RATE)

  return {
    itemsPrice: itemsCents / 100,
    shippingPrice: shippingCents / 100,
    taxPrice: taxCents / 100,
    totalPrice: (itemsCents + shippingCents + taxCents) / 100,
  }
}
