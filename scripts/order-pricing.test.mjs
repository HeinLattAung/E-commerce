import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { z } from 'zod'

function load(file, mocks) {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, require: name => {
    assert.ok(name in mocks, `Unexpected import: ${name}`)
    return mocks[name]
  }, console })
  return exports
}
const pricing = load('src/lib/pricing.ts', { '@/lib/constants': load('src/lib/constants.ts', {}) })
const validators = load('src/lib/validators.ts', { zod: { z } })

const productId = 'a'.repeat(24)
const address = { fullName: 'Test Customer', street: '1 Test Road', city: 'Bangkok', state: 'Bangkok', zipCode: '10110', country: 'Thailand', phone: '0800000000' }
const line = { productId, variantSku: 'BAG-1', quantity: 2 }

function setup({ isActive = true } = {}) {
  const calls = { orders: [], reservations: 0 }
  const product = {
    name: 'Leather Bag', slug: 'leather-bag', isActive, images: [{ url: 'https://example.com/bag.jpg' }],
    variants: [{ sku: 'BAG-1', size: 'M', color: 'Black', price: 40, stock: 5, reservedStock: 0 }],
  }
  const { createOrder } = load('src/actions/order.actions.ts', {
    '@/lib/auth': { auth: async () => ({ user: { id: 'user-1' } }) },
    '@/lib/stripe': { stripe: {} },
    '@/lib/pricing': pricing,
    '@/lib/validators': validators,
    '@/lib/db': { db: {
      product: {
        findUnique: async ({ where }) => (where.id === productId ? product : null),
        update: async () => { calls.reservations++ },
      },
      order: { create: async ({ data }) => { calls.orders.push(data); return { id: 'order-1' } } },
    } },
  })
  const order = (items, expectedTotal) => createOrder({ items, shippingAddress: address, expectedTotal })
  return { order, calls }
}
function assertNothingSaved(calls) {
  assert.equal(calls.orders.length, 0)
  assert.equal(calls.reservations, 0)
}

test('totals include tax, and shipping is free from 100', () => {
  assert.deepEqual({ ...pricing.calculateTotals([{ price: 40, quantity: 2 }]) }, { itemsPrice: 80, shippingPrice: 10, taxPrice: 12, totalPrice: 102 })
  assert.equal(pricing.calculateTotals([{ price: 50, quantity: 2 }]).shippingPrice, 0)
  assert.equal(pricing.calculateTotals([{ price: 19.99, quantity: 3 }]).itemsPrice, 59.97)
})
test('an honest order is saved with database prices', async () => {
  const { order, calls } = setup()
  assert.equal((await order([line], 102)).success, true)
  assert.equal(calls.orders[0].totalPrice, 102)
  assert.equal(calls.orders[0].items[0].price, 40)
  assert.equal(calls.reservations, 1)
})
test('price and name fields added to the request are ignored', async () => {
  const { order, calls } = setup()
  assert.equal((await order([{ ...line, price: 0.01, name: 'Cheap' }], 102)).success, true)
  assert.equal(calls.orders[0].items[0].price, 40)
  assert.equal(calls.orders[0].items[0].name, 'Leather Bag')
})
test('a wrong total is refused, saves nothing and returns the current price', async () => {
  const { order, calls } = setup()
  const result = await order([line], 0.02)
  assert.equal(result.success, false)
  assert.equal(result.currentPrices[0].price, 40)
  assertNothingSaved(calls)
})
test('invalid quantities and repeated variants are refused', async () => {
  for (const items of [[], [{ ...line, quantity: -1 }], [{ ...line, quantity: 0 }], [{ ...line, quantity: 0.5 }], [line, line]]) {
    const { order, calls } = setup()
    assert.match((await order(items, 102)).error, /not valid/)
    assertNothingSaved(calls)
  }
})
test('hidden products, unknown variants and too little stock are refused', async () => {
  for (const [options, item, message] of [
    [{ isActive: false }, line, /no longer available/],
    [{}, { ...line, variantSku: 'OTHER' }, /no longer available/],
    [{}, { ...line, quantity: 6 }, /Only 5 units/],
  ]) {
    const { order, calls } = setup(options)
    assert.match((await order([item], 102)).error, message)
    assertNothingSaved(calls)
  }
})
