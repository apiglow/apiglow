import { test, expect } from '@playwright/test'
import {
  API_BASE,
  clickNavOp,
  clipboardText,
  closeMobilePanels,
  editInDoc,
  expectResponded,
  gotoApp,
  mockApi,
  openDrawerIfMobile,
  openHistory,
  openTryItIfMobile,
  panelField,
  send,
  tryIt,
} from './helpers.js'

async function sendOne(page) {
  const calls = await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expectResponded(page)
  await expect.poll(() => calls.length).toBe(1)
  return calls
}

// daisyUI's collapse checkbox covers the title and would intercept a click on it.
function expandEntry(entry) {
  return entry.locator('input[type="checkbox"]').first().check()
}

function historyModal(page) {
  return page.locator('request-history-list .modal-box')
}

test('a sent request lands in the history, sensitive values masked by default', async ({
  page,
}) => {
  await sendOne(page)
  await openHistory(page)
  const entry = historyModal(page).locator('.collapse')
  await expect(entry).toHaveCount(1)
  await expect(entry).toContainText('200')
  await expect(entry).toContainText('e2e')
  await expect(entry).toContainText('Pets')
  await expandEntry(entry)
  await expect(entry).toContainText('••••')
  await expect(entry).not.toContainText('e2e-bearer-token')
  await historyModal(page)
    .locator('label', { hasText: 'Mask sensitive values' })
    .locator('input.toggle')
    .uncheck()
  const rebuilt = historyModal(page).locator('.collapse')
  await expandEntry(rebuilt)
  await expect(rebuilt).toContainText('e2e-bearer-token')
})

test('a collapsed entry carries no detail until it is opened', async ({ page }) => {
  await sendOne(page)
  await openHistory(page)
  const entry = historyModal(page).locator('.collapse').first()
  const detail = entry.locator('.collapse-content')
  expect(await detail.evaluate((node) => node.childElementCount)).toBe(0)

  await expandEntry(entry)
  await expect(entry.getByRole('button', { name: 'Replay' })).toBeVisible()
  expect(await detail.evaluate((node) => node.childElementCount)).toBeGreaterThan(0)
})

test('opening the history reads the store once, and filtering re-reads nothing', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__historyCursors = 0
    const openCursor = IDBIndex.prototype.openCursor
    IDBIndex.prototype.openCursor = function (...args) {
      if (this.objectStore.transaction.db.name === 'apidoc-history') window.__historyCursors++
      return openCursor.apply(this, args)
    }
  })
  await sendOne(page)
  // The send also triggers an asynchronous store walk; this strip proves it is over before the
  // counter is read.
  await expect(page.locator('main section#recent')).toBeVisible()

  const before = await page.evaluate(() => window.__historyCursors)
  await openHistory(page)
  await expect(historyModal(page).locator('.collapse')).toHaveCount(1)
  // One walk for the rows, one for the retention line's stats.
  const onOpen = (await page.evaluate(() => window.__historyCursors)) - before
  expect(onOpen).toBeLessThanOrEqual(2)

  await historyModal(page).locator('input[type="search"]').pressSequentially('listpets')
  await expect(historyModal(page).locator('.collapse')).toHaveCount(1)
  expect((await page.evaluate(() => window.__historyCursors)) - before).toBe(onOpen)
})

test('an archived entry shows the same insights, without the live actions', async ({ page }) => {
  await mockApi(page, {
    headers: {
      'ratelimit-limit': '100',
      'ratelimit-remaining': '7',
      'ratelimit-reset': '30',
      etag: 'W/"pets-p1"',
    },
  })
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expectResponded(page)
  await openHistory(page)
  const entry = historyModal(page).locator('.collapse')
  await expandEntry(entry)
  const strip = entry.locator('[data-insight-strip]')
  await expect(strip).toContainText('Rate limit 7/100 left')
  await expect(strip).toContainText('reset at')
  await expect(strip).not.toContainText('resets in')
  await expect(strip.getByRole('button', { name: 'Conditional replay' })).toHaveCount(0)
})

// Written into the entry: Chromium reports the same encoded and decoded size for an intercepted
// response, so no compression ratio.
test('the transfer snapshot reads as a protocol badge and a compression ratio', async ({
  page,
}) => {
  await sendOne(page)
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('apidoc-history', 2)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction('entries', 'readwrite')
      const store = tx.objectStore('entries')
      store.getAll().onsuccess = (event) => {
        for (const entry of event.target.result) {
          entry.transfer = {
            protocol: 'h2',
            transferSize: 9000,
            encodedBodySize: 8192,
            decodedBodySize: 65536,
            fromCache: false,
          }
          store.put(entry)
        }
      }
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
  })
  await openHistory(page)
  const entry = historyModal(page).locator('.collapse')
  await expandEntry(entry)
  const strip = entry.locator('[data-insight-strip]')
  await expect(strip).toContainText('HTTP/2')
  await expect(strip).toContainText('Compressed 8.0 kB on the wire → 64.0 kB (×8.0)')
})

test('the history states its retention rules and the age of its oldest entry', async ({ page }) => {
  await sendOne(page)
  await openHistory(page)
  await expect(historyModal(page)).toContainText('1/500 entries kept')
  await expect(historyModal(page)).toContainText('deleted after 30 days')
  page.once('dialog', (dialog) => dialog.accept())
  await historyModal(page).getByRole('button', { name: 'Clear history' }).click()
  await expect(historyModal(page)).not.toContainText('entries kept')
})

test('history survives a page reload (IndexedDB)', async ({ page }) => {
  await sendOne(page)
  await page.reload()
  await openDrawerIfMobile(page)
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeVisible()
  await openHistory(page)
  await expect(historyModal(page).locator('.collapse')).toHaveCount(1)
})

test('replay re-sends the stored request as-is and appends a new entry', async ({ page }) => {
  const calls = await sendOne(page)
  await openHistory(page)
  await expandEntry(historyModal(page).locator('.collapse').first())
  await historyModal(page).getByRole('button', { name: 'Replay' }).click()
  await expect.poll(() => calls.length).toBe(2)
  expect(calls[1].url).toBe(calls[0].url)
  expect(calls[1].headers.authorization).toBe(calls[0].headers.authorization)
  await expect(historyModal(page).locator('.collapse')).toHaveCount(2)
})

test('load in try-it reopens the operation with the stored request as editable state', async ({
  page,
}) => {
  await sendOne(page)
  await clickNavOp(page, 'getPet')
  await openHistory(page)
  await expandEntry(historyModal(page).locator('.collapse').first())
  await historyModal(page).getByRole('button', { name: 'Load in try-it' }).click()
  await expect(historyModal(page)).not.toBeVisible()
  await expect(page.locator('main h1')).toHaveText('List all pets')
  await openTryItIfMobile(page)
  await expect(tryIt(page).locator('input[aria-label="Header name"]').first()).toBeVisible()
  const names = await tryIt(page)
    .locator('input[aria-label="Header name"]')
    .evaluateAll((els) => els.map((e) => e.value))
  expect(names).toContain('Authorization')
})

test('history filters narrow the list; clear empties it after confirmation', async ({ page }) => {
  await sendOne(page)
  await openHistory(page)
  const search = historyModal(page).locator('input[type="search"]')
  await search.fill('zzz-no-match')
  await expect(historyModal(page).locator('.collapse')).toHaveCount(0)
  await search.fill('listPets')
  await expect(historyModal(page).locator('.collapse')).toHaveCount(1)
  page.on('dialog', (d) => d.accept())
  await historyModal(page).getByRole('button', { name: 'Clear history' }).click()
  await expect(historyModal(page)).toContainText('No requests yet.')
})

test('a network failure is also recorded, filterable by status "Network error"', async ({
  page,
}) => {
  await page.route('https://api.e2e.test/**', (r) => r.abort('failed'))
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expect(tryIt(page)).toContainText('Request failed at network level')
  await openHistory(page)
  await historyModal(page).locator('select.w-32').selectOption('error')
  const entry = historyModal(page).locator('.collapse')
  await expect(entry).toHaveCount(1)
  await expandEntry(entry)
  await expect(entry).toContainText('No response (network error)')
})

function exportBar(page) {
  return tryIt(page).locator('[data-export-bar]')
}

async function copyExport(page, format) {
  await exportBar(page).locator('[data-format-picker] summary').click()
  await exportBar(page).locator(`[data-format="${format}"]`).click()
  await exportBar(page).getByRole('button', { name: 'Copy', exact: true }).click()
  return clipboardText(page)
}

test('cURL export: secrets masked by default, plain on demand, {{var}} template mode', async ({
  page,
}) => {
  await sendOne(page)
  await expect(exportBar(page).locator('[data-format-picker] summary')).toContainText(
    'Debug (everything)',
  )
  let curl = await copyExport(page, 'curl')
  expect(curl).toContain('curl -X GET')
  expect(curl).toContain('••••')
  expect(curl).not.toContain('e2e-bearer-token')

  await exportBar(page)
    .locator('label', { hasText: 'mask secrets' })
    .locator('input[type="checkbox"]')
    .uncheck()
  curl = await copyExport(page, 'curl')
  expect(curl).toContain('Bearer e2e-bearer-token')

  await exportBar(page)
    .locator('label', { hasText: 'keep {{variables}}' })
    .locator('input[type="checkbox"]')
    .check()
  curl = await copyExport(page, 'curl')
  expect(curl).toContain('{{auth.bearerAuth}}')
})

test('Postman v2.1, Markdown, HAR and Debug exports are generated from the same entry', async ({
  page,
}) => {
  await sendOne(page)

  const postman = JSON.parse(await copyExport(page, 'postman'))
  expect(postman.info.schema).toContain('v2.1.0')
  expect(JSON.stringify(postman)).toContain('/v1/pets')

  const markdown = await copyExport(page, 'markdown')
  expect(markdown).toContain('```')
  expect(markdown).toContain('/v1/pets')
  expect(markdown).toContain('200')

  const har = JSON.parse(await copyExport(page, 'har'))
  expect(har.log.version).toBe('1.2')
  expect(har.log.entries).toHaveLength(1)
  const { time, timings } = har.log.entries[0]
  expect(timings.wait).toBeGreaterThan(0)
  expect(timings.send + timings.wait + timings.receive).toBe(time)

  const debug = await copyExport(page, 'debug')
  expect(debug).toContain('/v1/pets')
})

test('copy page as Markdown puts the endpoint doc in the clipboard', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  // Not `clickInDoc`: below lg it would reopen the panel over the menu it just opened.
  await closeMobilePanels(page)
  await page.locator('main details.dropdown > summary', { hasText: 'Copy page' }).click()
  await page.getByRole('button', { name: 'Copy as Markdown' }).click()
  const md = await clipboardText(page)
  expect(md).toContain('List all pets')
  expect(md).toContain('GET')
  expect(md).toContain('/pets')
})

test('view as Markdown shows the source the copy item would put in the clipboard', async ({
  page,
}) => {
  await gotoApp(page, '#/op/listPets')
  await closeMobilePanels(page)
  await page.locator('main details.dropdown > summary', { hasText: 'Copy page' }).click()
  await page.getByRole('button', { name: 'View as Markdown' }).click()
  const dialog = page.locator('dialog[data-markdown-source]')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('pre')).toContainText('# List all pets')
  await expect(dialog.locator('pre')).toContainText('GET')
  const downloadPromise = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download the file' }).click()
  expect((await downloadPromise).suggestedFilename()).toBe('listPets.md')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('open in ChatGPT opens a popup with the doc embedded in the prompt', async ({ page }) => {
  await page
    .context()
    .route('https://chatgpt.com/**', (r) =>
      r.fulfill({ status: 200, contentType: 'text/html', body: '<html>stub</html>' }),
    )
  await gotoApp(page, '#/op/listPets')
  await closeMobilePanels(page)
  await page.locator('main details.dropdown > summary', { hasText: 'Copy page' }).click()
  const popupPromise = page.waitForEvent('popup')
  await page.getByRole('button', { name: 'Open in ChatGPT' }).click()
  const popup = await popupPromise
  await popup.waitForURL(/chatgpt\.com/)
  const q = new URL(popup.url()).searchParams.get('q')
  expect(q).toContain('List all pets')
})

function respPanel(page) {
  return tryIt(page).locator('.api-code-panel').last()
}

function runSelector(page) {
  return tryIt(page).locator('details[data-run-selector]')
}

async function openRunSelector(page) {
  await runSelector(page).locator('summary').click()
  await expect(runSelector(page).locator('.dropdown-content')).toBeVisible()
}

function runItems(page) {
  return runSelector(page).locator('.dropdown-content li button')
}

test('past calls of the endpoint are listed in the response panel and shown without re-sending', async ({
  page,
}) => {
  await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expect(respPanel(page)).toContainText('Rex')
  const failing = await mockApi(page, { status: 503, body: { error: 'down' } })
  await send(page)
  await expect(respPanel(page)).toContainText('down')

  await openRunSelector(page)
  await expect(runItems(page)).toHaveCount(3)
  await expect(runItems(page).nth(0)).toContainText('Latest')
  await expect(runItems(page).nth(0)).toContainText('503')
  await expect(runItems(page).nth(1)).toContainText('200')
  await expect(runItems(page).nth(1)).not.toContainText('Latest')

  const sentBefore = failing.length
  await runItems(page).nth(1).click()
  await expect(respPanel(page)).toContainText('Archived call')
  await expect(respPanel(page)).toContainText('Rex')
  expect(failing.length).toBe(sentBefore)
})

test('selecting an archived call reloads the form, and the draft is restorable', async ({
  page,
}) => {
  await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  await panelField(page, 'limit').fill('7')
  await send(page)
  await expect(respPanel(page)).toContainText('Rex')
  await panelField(page, 'limit').fill('99')

  await openRunSelector(page)
  await runItems(page).nth(0).click()
  await expect(panelField(page, 'limit')).toHaveValue('7')
  await expect(respPanel(page)).toContainText('Rex')

  await tryIt(page).getByRole('button', { name: 'Back to my request' }).click()
  await expect(panelField(page, 'limit')).toHaveValue('99')
  await expect(tryIt(page)).not.toContainText('Archived call')

  await openRunSelector(page)
  await runItems(page).last().click()
  await expect(historyModal(page)).toBeVisible()
  await expect(historyModal(page).locator('select').first()).toHaveValue('listPets')
})

test('an archived network failure is shown as archived, not as a failure that just happened', async ({
  page,
}) => {
  await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expect(respPanel(page)).toContainText('Rex')
  await page.route(`${API_BASE}/**`, (r) => r.abort('failed'))
  await send(page)
  await expect(tryIt(page)).toContainText('Request failed at network level')

  await openRunSelector(page)
  await expect(runItems(page).nth(0)).toContainText('Network error')
  await runItems(page).nth(1).click()
  await expect(respPanel(page)).toContainText('Rex')

  await openRunSelector(page)
  await runItems(page).nth(0).click()
  await expect(tryIt(page)).toContainText('Archived call')
  await expect(tryIt(page)).toContainText('Request failed at network level')
})

test('reloading a past call syncs the body fields of the doc, not just the snippet', async ({
  page,
}) => {
  const docField = (name) =>
    page.locator(`api-endpoint-doc [aria-label="Try-it value for ${name}"]`)

  await mockApi(page)
  await gotoApp(page, '#/op/createPet')
  await editInDoc(page, async () => {
    await docField('name').fill('Rex')
    await docField('status').selectOption('sold')
  })
  await send(page)
  await expectResponded(page)

  await editInDoc(page, async () => {
    await docField('name').fill('Bella')
    await docField('status').selectOption('pending')
  })

  await openRunSelector(page)
  await runItems(page).nth(0).click()
  await expect(docField('name')).toHaveValue('Rex')
  await expect(docField('status')).toHaveValue('sold')
  await expect(tryIt(page)).toContainText('Rex')

  await tryIt(page).getByRole('button', { name: 'Back to my request' }).click()
  await expect(docField('name')).toHaveValue('Bella')
})

test('loading a request from the history modal syncs the doc body fields too', async ({ page }) => {
  const docField = (name) =>
    page.locator(`api-endpoint-doc [aria-label="Try-it value for ${name}"]`)

  await mockApi(page)
  await gotoApp(page, '#/op/createPet')
  await docField('name').fill('Rex')
  await send(page)
  await expectResponded(page)
  await docField('name').fill('Bella')

  await openHistory(page)
  await expandEntry(historyModal(page).locator('.collapse').first())
  await historyModal(page).getByRole('button', { name: 'Load in try-it' }).click()
  await expect(historyModal(page)).not.toBeVisible()
  await expect(docField('name')).toHaveValue('Rex')
})

test('a long response body is pretty-printed and folded behind Show more', async ({ page }) => {
  const pets = Array.from({ length: 20 }, (_, i) => ({ id: i, name: `pet-${i}` }))
  await mockApi(page, { body: pets })
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expectResponded(page)
  await openHistory(page)
  const entry = historyModal(page).locator('.collapse')
  await expandEntry(entry)

  const body = entry.locator('pre code.language-json')
  await expect(body).toContainText('"name": "pet-0"')
  const toggle = entry.locator('[data-body-toggle]')
  await expect(toggle).toHaveText('Show more')
  const box = entry.locator('pre:has(code.language-json)')
  const folded = await box.evaluate((el) => el.getBoundingClientRect().height)

  await toggle.click()
  await expect(toggle).toHaveText('Show less')
  expect(await box.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(folded)
})
