import assert from 'node:assert/strict'

export async function checkIncidentScreens(page, url) {
  const button = name => page.getByRole('button', { name, exact: true })
  const mode = value => page.getByLabel('Demo response').selectOption(value)
  const serviceLink = page.getByRole('link', { name: 'Courses API', exact: true })
  async function probe(httpStatus, reason) {
    const response = page.waitForResponse(r => r.url().endsWith('/checks') && r.request().method() === 'POST')
    await button('Run now').click()
    const result = await response
    assert.equal(result.status(), 201)
    const data = (await result.json()).data
    const { check } = data
    assert.equal(check.httpStatus, httpStatus)
    assert.equal(check.reason, reason)
    assert.equal(check.passed, reason === null)
    await page.getByRole('article').first().getByText(check.id, { exact: true }).waitFor()
    return data
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await mode('wrong_type')
  const wrong = () => probe(200, 'WRONG_TYPE')
  assert.equal((await wrong()).incident, null)
  await page.locator('.latest').getByText('Expected courses to be an array, received null').waitFor()
  assert.equal((await wrong()).incident, null)
  const third = await wrong()
  assert.equal(third.incident.status, 'investigating')
  const incident = page.getByRole('link', { name: /failed three checks/ })
  await incident.waitFor()
  await page.locator('.chart svg').first().waitFor()
  // Frame just the workflow. Exclude the account header and the history IDs.
  const main = page.getByRole('main')
  const frame = await main.boundingBox()
  const end = await incident.boundingBox()
  await page.screenshot({ path: 'test-results/failed.png', animations: 'disabled',
    clip: { ...frame, height: end.y + end.height - frame.y + 16 } })
  await mode('healthy')
  const recovered = await probe(200, null)
  assert.equal(recovered.incident.id, third.incident.id)
  assert.equal(recovered.incident.status, 'monitoring')
  await incident.click()
  await page.getByLabel('Reason').fill('Verified the passing response')
  await button('Confirm resolution').click()
  await page.getByText('Verified the passing response').waitFor()
  await serviceLink.click()
  await page.getByRole('link', { name: 'View all or report incident' }).click()
  await button('Report incident').click()
  await page.getByLabel('Title', { exact: true }).fill('Investigate delayed catalog')
  await page.getByLabel('Private description').fill('Reports from test users')
  const pickService = page.getByRole('combobox', { name: 'Service', exact: true })
  assert.equal(await pickService.inputValue(), url.split('/').at(-1))
  await button('Create incident').click()
  await page.getByLabel('Private note').fill('Confirmed with the team')
  await button('Add note').click()
  await page.getByText('Confirmed with the team').waitFor()
  await page.getByRole('combobox', { name: 'Severity', exact: true }).selectOption('high')
  await button('Change severity').click()
  await page.getByText('Severity changed.').waitFor()
  for (const status of ['identified', 'monitoring', 'resolved']) {
    await page.getByLabel('Move to').selectOption(status)
    await page.getByLabel('Reason').fill('Tested transition to ' + status)
    await button('Update status').click()
    await page.getByText('Tested transition to ' + status).waitFor()
    if (status === 'identified') {
      await page.screenshot({ path: 'test-results/incident.png', fullPage: true })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.screenshot({ path: 'test-results/incident-mobile.png', fullPage: true })
      assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
    }
  }
  await serviceLink.click()
  await page.waitForURL(url)
  await button('Edit').click()
  await page.getByLabel('Service name').fill('Courses renamed')
  await button('Save changes').click()
  await page.getByRole('heading', { name: 'Courses renamed' }).waitFor()
  await mode('wrong_type')
  await button('Pause').click()
  await button('Resume').waitFor()
  assert.equal(await button('Run now').isDisabled(), true)
  await button('Resume').click()
  await button('Pause').waitFor()
  console.log('Private UI verified wrong-type HTTP 200, automatic recovery and closure, manual forms, rename, pause and resume.')
}
