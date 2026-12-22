import { expect, test } from '@playwright/test'
import { clickInDoc, editInDoc, gotoOp, panelField, tryIt } from './helpers.js'

const PAGE = '/tests/e2e/fixtures/app-sync.html'

const setBody = (page, json) => tryIt(page).locator('textarea').fill(json)

test('an expanded subtree opens on the values the body already holds', async ({ page }) => {
  await gotoOp(page, PAGE, 'createDeep')
  await setBody(
    page,
    JSON.stringify({
      label: 'top',
      level1: { level2: { level3: { level4: { buried: 'gold' } } } },
    }),
  )

  const doc = page.locator('main #body')
  await expect(doc.getByRole('button', { name: /Expand/ })).toBeVisible()
  await expect(
    page.locator('main [aria-label="Try-it value for level1.level2.level3.level4.buried"]'),
  ).toHaveCount(0)

  await clickInDoc(page, doc.getByRole('button', { name: /Expand/ }).first())
  await expect(
    page.locator('main [aria-label="Try-it value for level1.level2.level3.level4.buried"]'),
  ).toHaveValue('gold')
})

test('a recursive subtree expanded by hand is editable, and edits reach the panel', async ({
  page,
}) => {
  await gotoOp(page, PAGE, 'createNode')
  await setBody(page, JSON.stringify({ name: 'root', child: { name: 'kid' } }))

  const doc = page.locator('main #body')
  await clickInDoc(page, doc.getByRole('button', { name: /Expand/ }).first())
  const childName = page.locator('main [aria-label="Try-it value for child.name"]')
  await expect(childName).toHaveValue('kid')

  await editInDoc(page, () => childName.fill('renamed'))
  await expect(tryIt(page).locator('textarea')).toHaveValue(/"renamed"/)
})

test('a scalar parameter mirrors both ways from its stacked row', async ({ page }) => {
  await gotoOp(page, PAGE, 'createDeep')
  const docField = page
    .locator('#params .api-param-row', {
      has: page.locator('code:text-is("limit")'),
    })
    .getByLabel('Try-it value for limit')
  await editInDoc(page, () => docField.fill('25'))
  await expect(panelField(page, 'limit')).toHaveValue('25')
  await panelField(page, 'limit').fill('50')
  await expect(docField).toHaveValue('50')
})

test('parameters of every shape mirror both ways', async ({ page }) => {
  await gotoOp(page, PAGE, 'createDeep')

  const panelTags = tryIt(page).locator('.api-param').filter({ hasText: 'tags' }).locator('input')
  await panelTags.first().fill('cat')
  await expect(page.locator('main [aria-label="Try-it value for tags"]').first()).toHaveValue('cat')

  await editInDoc(page, () =>
    page.locator('main [aria-label="Try-it value for owner city"]').fill('Lyon'),
  )
  await expect(tryIt(page).locator('[aria-label="owner city"]')).toHaveValue('Lyon')
})

test('a header parameter mirrors into the panel header rows, both ways', async ({ page }) => {
  await gotoOp(page, PAGE, 'createShapes')
  const docField = page.locator('main [aria-label="Try-it value for X-Trace-Id"]')
  const panelName = tryIt(page).locator('[aria-label="Header name"]').first()
  const panelValue = tryIt(page).locator('[aria-label="Header value"]').first()

  await expect(panelName).toHaveValue('X-Trace-Id')
  await editInDoc(page, () => docField.fill('from-doc'))
  await expect(panelValue).toHaveValue('from-doc')
  await panelValue.fill('from-panel')
  await expect(docField).toHaveValue('from-panel')
})

test('an in: querystring parameter mirrors both ways', async ({ page }) => {
  await gotoOp(page, PAGE, 'searchShapes')
  const docField = page.locator('main [aria-label="Try-it value for filter"]')
  await editInDoc(page, () => docField.fill('$.a[0]'))
  await expect(panelField(page, 'filter')).toHaveValue('$.a[0]')
  await panelField(page, 'filter').fill('$.b[1]')
  await expect(docField).toHaveValue('$.b[1]')
})

test('a free-form map mirrors its keys as well as its values', async ({ page }) => {
  await gotoOp(page, PAGE, 'createShapes')
  await setBody(page, JSON.stringify({ map: { alpha: 'one' } }))

  const doc = page.locator('main #body')
  await expect(doc.locator('[aria-label="map key"]')).toHaveValue('alpha')
  await expect(doc.locator('[aria-label="Try-it value for map"]')).toHaveValue('one')

  await editInDoc(page, () => doc.locator('[aria-label="map key"]').fill('beta'))
  await expect(tryIt(page).locator('textarea')).toHaveValue(/"beta"/)
  await editInDoc(page, () => doc.locator('[aria-label="Try-it value for map"]').fill('two'))
  await expect(tryIt(page).locator('textarea')).toHaveValue(/"two"/)
})

test('a tuple mirrors position by position', async ({ page }) => {
  await gotoOp(page, PAGE, 'createShapes')
  await setBody(page, JSON.stringify({ pair: ['left', 7] }))

  const doc = page.locator('main #body')
  await expect(doc.locator('[aria-label="Try-it value for pair[0]"]')).toHaveValue('left')
  await expect(doc.locator('[aria-label="Try-it value for pair[1]"]')).toHaveValue('7')

  await editInDoc(page, () => doc.locator('[aria-label="Try-it value for pair[1]"]').fill('9'))
  await expect(tryIt(page).locator('textarea')).toHaveValue(/"left",\s*9/)
})

test('the response status is one choice, shared by both columns', async ({ page }) => {
  await gotoOp(page, PAGE, 'createShapes')
  const docTabs = page.locator('main #responses [role="tab"]')
  const panelPills = tryIt(page)
    .locator('button[title]')
    .filter({ hasText: /^(201|422)$/ })

  await panelPills.filter({ hasText: '422' }).click()
  await expect(docTabs.filter({ hasText: '422' })).toHaveClass(/tab-active/)

  await clickInDoc(page, docTabs.filter({ hasText: '201' }))
  await expect(panelPills.filter({ hasText: '422' })).toHaveAttribute('aria-pressed', 'false')
})

test('a media type change rebuilds the variant and its fields, in that order', async ({ page }) => {
  await gotoOp(page, PAGE, 'createPet')
  const doc = page.locator('main #body')

  await expect(doc.locator('[aria-label="Try-it value for note"]')).toBeVisible()
  await expect(doc.locator('[aria-label="Try-it value for petType"]')).toHaveCount(0)

  await doc.locator('select[aria-label="Media type"]').selectOption({ label: 'application/json' })

  // No interaction before these assertions: an edit would refill the editors and hide a wrong
  // rebuild order.
  const variant = doc.locator('select[aria-label*="petType"]')
  await expect(variant).toHaveValue('0')
  await expect(doc.locator('[aria-label="Try-it value for petType"]')).toHaveValue('cat')
  await expect(doc.locator('[aria-label="Try-it value for note"]')).toHaveCount(0)
  await expect(tryIt(page).locator('select[aria-label="Media type"]')).toHaveValue('1')
  await expect(tryIt(page).locator('textarea')).toHaveValue(/"livesLeft":\s*0/)
  await expect(doc.locator('[aria-label="Try-it value for livesLeft"]')).toHaveValue('0')

  await variant.selectOption({ label: 'dog — object' })
  await expect(doc.locator('[aria-label="Try-it value for petType"]')).toHaveValue('dog')
  await expect(doc.locator('[aria-label="Try-it value for packSize"]')).toBeVisible()
  await expect(doc.locator('[aria-label="Try-it value for livesLeft"]')).toHaveCount(0)
  await expect(tryIt(page).locator('textarea')).toHaveValue(/"petType":\s*"dog"/)
})

test('the auth scheme the send will use is marked in the doc', async ({ page }) => {
  await gotoOp(page, PAGE, 'createPet')
  const auth = page.locator('api-endpoint-doc details', { hasText: 'Authentication' })

  await expect(auth.locator('[data-auth-active="bearerAuth"]')).toBeVisible()
  await expect(auth.locator('[data-auth-active="apiKeyAuth"]')).toBeHidden()

  await tryIt(page).getByLabel('Credentials').selectOption('apiKeyAuth')
  await expect(auth.locator('[data-auth-active="apiKeyAuth"]')).toBeVisible()
  await expect(auth.locator('[data-auth-active="bearerAuth"]')).toBeHidden()
})
