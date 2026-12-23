import type { Locator } from '@playwright/test'
export async function pick(trigger: Locator, value: string | { label: string }) {
  const page = trigger.page()
  await trigger.click()
  const list = page.getByRole('listbox')
  const row =
    typeof value === 'string'
      ? list.locator('[role=option][data-value="' + value + '"]')
      : list.getByRole('option', { name: value.label, exact: true })
  await row.click()
  await list.waitFor({ state: 'hidden' })
}
