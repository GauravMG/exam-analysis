import { expect, test, type Page } from '@playwright/test';

const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';
const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
/** Credentials of the account registered in the first test (re-used for a clean purchase). */
const registered = { identifier: '', password: 'Exam#Pass2026' };
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

async function latestToken(email: string) {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const data = (await res.json()) as { messages: { ID: string }[] };
    if (data.messages?.length) {
      const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${data.messages[0].ID}`)).json()) as { Text: string };
      const m = msg.Text.match(/token=([A-Za-z0-9_-]+)/);
      if (m) return m[1];
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('setup email not received');
}

async function login(page: Page, identifier: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email or mobile number').fill(identifier);
  await page.locator('#password').fill(password);
  await page.getByRole('main').getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

test('public catalog, registration, password setup and login', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /realistic mock tests/i })).toBeVisible();
  await shot(page, '01-home');
  await page.getByRole('link', { name: 'Exams', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Exams & mock tests' })).toBeVisible();
  await expect(page.getByText('SSC CGL Mock Test – 2025 Batch 1')).toBeVisible();
  await shot(page, '02-exam-list');
  await page.getByText('SSC CGL Mock Test – 2025 Batch 1').click();
  await expect(page.getByRole('heading', { name: 'Exam pattern' })).toBeVisible();
  await shot(page, '03-exam-detail');

  const email = `e2e.${Date.now()}@test.local`;
  const mobile = `9${String(Date.now()).slice(-9)}`;
  await page.goto('/register');
  await page.getByLabel('First name').fill('Esha');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Mobile number').fill(mobile);
  await page.getByRole('checkbox').check();
  await page.getByRole('main').getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  const token = await latestToken(email);
  await page.goto(`/set-password?token=${token}`);
  await page.locator('#password').fill('Exam#Pass2026');
  await page.locator('#confirmPassword').fill('Exam#Pass2026');
  await page.getByRole('button', { name: 'Set password' }).click();
  await expect(page).toHaveURL(/\/login/);
  registered.identifier = email;
  await login(page, mobile, 'Exam#Pass2026');
  await expect(page.getByRole('heading', { name: /Hello, Esha/ })).toBeVisible();
  await shot(page, '04-dashboard-new-user');
});

test('candidate takes the all-question-types quiz, refreshes mid-exam, submits and sees the result', async ({ page }) => {
  await login(page, 'candidate@examprep.local', 'Candidate@123');
  await expect(page).toHaveURL(/dashboard/);
  await page.goto('/exams/rrb-ntpc-practice-quiz-all-question-types/instructions');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Start Exam' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await shot(page, '05-engine-q1');

  // Answer the first question whatever its type, then move on through all 10
  for (let i = 0; i < 10; i++) {
    const radios = page.locator('main input[type=radio]');
    const checks = page.locator('main input[type=checkbox]');
    const selects = page.locator('main select');
    const numeric = page.locator('main input[inputmode=decimal]');
    const blanks = page.locator('main input[aria-label^="Blank"]');
    if (await radios.count()) await radios.nth(1).check();
    else if (await checks.count()) await checks.first().check();
    else if (await numeric.count()) await numeric.fill('12');
    else if (await blanks.count()) await blanks.first().fill('modern');
    else if (await selects.count()) for (let s = 0; s < (await selects.count()); s++) await selects.nth(s).selectOption({ index: s + 1 });
    if (i === 3) await page.getByRole('button', { name: 'Mark for Review & Next' }).click();
    else if (i < 9) await page.getByRole('button', { name: /Save & Next/ }).click();
  }
  await expect(page.getByText('All answers saved')).toBeVisible({ timeout: 15000 });
  await shot(page, '06-engine-answered');

  // Refresh: answers, marks and timer are restored from the server
  await page.reload();
  await expect(page.getByRole('timer')).toBeVisible();
  const answered = page.locator('[aria-label*=": Answered"]');
  await expect(answered.first()).toBeVisible();
  const marked = page.locator('[aria-label*="marked for review"]');
  expect(await marked.count()).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Submit' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('You have attempted');
  await shot(page, '07-submit-confirm');
  await page.getByRole('dialog').getByRole('button', { name: 'Submit' }).click();
  await expect(page).toHaveURL(/\/results\//);
  await expect(page.getByText('Your score')).toBeVisible();
  await shot(page, '08-result');
  await page.getByRole('link', { name: 'Question-wise review' }).click();
  await expect(page.getByRole('heading', { name: 'Question-wise review' })).toBeVisible();
  await shot(page, '09-review');
});

test('paid exam checkout with the mock payment provider', async ({ page }) => {
  test.skip(!registered.identifier, 'needs the account registered in the first test');
  await login(page, registered.identifier, registered.password);
  await page.goto('/exams/ibps-po-prelims-mock-1');
  await page.getByRole('button', { name: /Buy Now|Complete purchase/ }).click();
  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible();
  await page.getByPlaceholder('e.g. WELCOME50').fill('WELCOME50');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText(/Discount \(WELCOME50\)/)).toBeVisible();
  await shot(page, '10-checkout');
  await page.getByRole('button', { name: /^Pay / }).click();
  await expect(page.getByText('Demo payment gateway')).toBeVisible();
  await page.getByRole('button', { name: 'Simulate successful payment' }).click();
  await expect(page.getByText('Payment successful')).toBeVisible();
  await shot(page, '11-payment-success');
});

test('admin portal: dashboard, exam editor, question bank, import, reports', async ({ page }) => {
  await login(page, 'admin@examprep.local', 'Admin@12345');
  await expect(page).toHaveURL(/\/admin/);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('Registrations & attempts – last 30 days')).toBeVisible();
  await shot(page, '12-admin-dashboard');
  await page.getByRole('link', { name: 'Exams' }).click();
  await page.getByText('SSC CGL Mock Test – 2025 Batch 1').click();
  await expect(page.getByText('Publish checklist')).toBeVisible();
  await page.getByRole('tab', { name: /Sections & questions/ }).click();
  await expect(page.getByText('General Intelligence').first()).toBeVisible();
  await shot(page, '13-exam-structure');
  await page.getByRole('tab', { name: 'Results', exact: true }).click();
  await expect(page.getByText('Result publication')).toBeVisible();
  await shot(page, '14-exam-results');
  await page.getByRole('link', { name: 'Question Bank' }).click();
  await expect(page.getByRole('heading', { name: 'Question bank' })).toBeVisible();
  await page.getByRole('link', { name: 'New question' }).click();
  // let the editor finish mounting (React StrictMode double-renders in dev) before typing
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Question text').fill('What is $2^5$?');
  await page.getByPlaceholder('Option A').fill('16');
  await page.getByPlaceholder('Option B').fill('32');
  await page.getByPlaceholder('Option C').fill('64');
  await page.getByPlaceholder('Option D').fill('8');
  await page.locator('input[name=correct]').nth(1).check();
  await shot(page, '15-question-editor');
  await page.getByRole('button', { name: 'Create question' }).click();
  await expect(page.getByText('Question created')).toBeVisible();
  await page.getByRole('link', { name: 'CSV Import' }).click();
  await expect(page.getByRole('heading', { name: 'CSV question import' })).toBeVisible();
  await page.getByRole('link', { name: 'Reports & Analytics' }).click();
  await expect(page.getByText('Exam performance – data')).toBeVisible();
  await shot(page, '16-reports');
});
