import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const fx = (n: string) => join(ROOT, 'src', 'io', '__fixtures__', n);
const SHOTS = join(ROOT, 'screenshots');

// Metadata APIs are mocked so tests are deterministic and offline-safe.
async function mockMetadata(page: Page) {
  await page.route(/googleapis\.com\/books/, (r) =>
    r.fulfill({
      json: {
        items: [
          {
            id: 'gb1',
            volumeInfo: {
              title: 'Funny Story', authors: ['Emily Henry'], publisher: 'Berkley', publishedDate: '2024-04-23', pageCount: 400,
              categories: ['Fiction / Romance'], description: 'A shimmering, joyful new novel.',
              industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780593441282' }],
            },
          },
        ],
      },
    }),
  );
  await page.route(/openlibrary\.org\/search/, (r) => r.fulfill({ json: { docs: [] } }));
  await page.route(/covers\.openlibrary\.org|books\.google/, (r) => r.fulfill({ status: 404, body: '' }));
}

test.beforeEach(async ({ page }) => {
  await mockMetadata(page);
});

test('full mission: seed events, add, read, pre-order, events, import, export, offline', async ({ page, context }) => {
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'ERASE' : undefined));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
  // Seeded events show up
  await expect(page.getByText('Love-In-Books Hollywood')).toBeVisible();
  await expect(page.getByText('Black Romance Book Fest')).toBeVisible();

  // Add via search
  await page.getByRole('navigation').getByRole('link', { name: 'Add', exact: true }).click();
  await page.getByPlaceholder('Title, author or ISBN').fill('funny story');
  await page.getByRole('button', { name: 'Search books' }).click();
  await page.getByText('Funny Story').first().click();
  await page.getByRole('button', { name: 'Reading', exact: true }).click();
  await page.getByText('I have a copy').click();
  await page.getByRole('button', { name: 'Add book' }).click();
  await expect(page.getByRole('heading', { name: 'Funny Story' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Emily Henry' })).toBeVisible();

  // Timed session (paper), then stop at page 120
  await page.getByRole('button', { name: /Start reading session/ }).click();
  await page.getByRole('button', { name: /Start timer/ }).click();
  await expect(page.getByRole('button', { name: /Stop/ })).toBeVisible();
  await page.getByRole('button', { name: /Stop/ }).click();
  await page.getByLabel(/Where did you stop/).fill('120');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText(/30%/).first()).toBeVisible();

  // Past immersive session with edited times
  await page.getByRole('button', { name: /Past session/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Immersive' }).click();
  await sheet.getByRole('button', { name: '%' }).click();
  await sheet.getByLabel('From', { exact: true }).fill('30');
  await sheet.getByLabel('To', { exact: true }).fill('55');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Immersive ·').first()).toBeVisible();
  await expect(page.getByText('55%').first()).toBeVisible();

  // Pre-order
  await page.getByRole('button', { name: 'Add to Pre-orders' }).click();
  await page.getByRole('dialog').getByPlaceholder(/Barnes & Noble/).fill('Indie bookstore');
  await page.getByRole('dialog').getByLabel('Price').fill('32.50');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/Indie bookstore/)).toBeVisible();

  // Book-level spice + my notes
  await page.getByRole('button', { name: 'Spice 4 of 5' }).click();
  await expect(page.getByText('4/5')).toBeVisible();
  await page.getByLabel('My notes').fill('Jas says the ending is perfect');
  await page.getByLabel('My notes').blur();

  // Chapter notes, grouped by chapter; group "+ Note" keeps the chapter
  await page.getByRole('button', { name: 'Add to Chapter notes' }).click();
  let note = page.getByRole('dialog');
  await note.getByLabel('Chapter', { exact: true }).fill('Ch 3');
  await note.getByLabel('Text', { exact: true }).fill('Daphne and Miles at the lake');
  await note.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: /Chapter 3 · 1/ })).toBeVisible();
  await page.getByRole('button', { name: 'Add note to Chapter 3' }).click();
  note = page.getByRole('dialog');
  await expect(note.getByLabel('Chapter', { exact: true })).toHaveValue('3');
  await note.getByLabel('Text', { exact: true }).fill('Best banter in the book');
  await note.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: /Chapter 3 · 2/ })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('My notes')).toHaveValue('Jas says the ending is perfect');
  await page.screenshot({ path: join(SHOTS, 'book-detail-light.png'), fullPage: true });

  // Events: create, add lineup author that's already in the library, bring a book
  await page.getByRole('navigation').getByRole('link', { name: 'Events', exact: true }).click();
  await page.getByRole('link', { name: 'New event' }).click();
  await page.getByLabel('Name').fill('Love & Books Spring Signing');
  await page.getByLabel('Start date').fill('2027-03-06');
  await page.getByLabel('City').fill('Los Angeles, CA');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Add author to lineup' }).click();
  await page.getByRole('dialog').getByLabel('Author name').fill('Emily');
  await page.getByRole('dialog').getByRole('button', { name: 'Emily Henry' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText(/1 in catalog/)).toBeVisible();
  await page.getByRole('button', { name: 'Add book to bring or buy' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Funny Story/ }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText(/Buy|Bring/).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Pre-orders from this lineup' }).getByRole('link', { name: /Funny Story/ })).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'event-detail-light.png'), fullPage: true });

  // Same author on a second (seeded) lineup creates an overlap
  await page.getByRole('navigation').getByRole('link', { name: 'Events', exact: true }).click();
  await page.getByText('Black Romance Book Fest').click();
  await expect(page.getByText(/Jun 11/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Add author to lineup' }).click();
  await page.getByRole('dialog').getByLabel('Author name').fill('Emily');
  await page.getByRole('dialog').getByRole('button', { name: 'Emily Henry' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText(/Also at/)).toBeVisible();

  // Lineups & overlaps
  await page.getByRole('navigation').getByRole('link', { name: 'Events', exact: true }).click();
  await page.getByRole('link', { name: /Lineups & overlaps/ }).click();
  await page.getByRole('button', { name: /Overlaps 2/ }).click();
  await expect(page.getByRole('region', { name: 'Authors' }).getByRole('link', { name: /Emily Henry/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Authors' }).getByRole('link', { name: /Kelly R\. Nelson/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Pre-orders for these events' }).getByRole('link', { name: /Funny Story/ })).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'lineups-light.png'), fullPage: true });

  // Authors tab: her authors by default, event lineups one tap away
  await page.goto('/#/authors');
  await expect(page.getByRole('button', { name: /^Mine 1$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Emily Henry/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Kennedy Ryan/ })).toHaveCount(0);
  await page.getByRole('button', { name: /At events/ }).click();
  await expect(page.getByRole('link', { name: /Kennedy Ryan/ })).toBeVisible();

  // Import Goodreads CSV
  await page.goto('/#/io');
  await page.locator('input[type=file]').setInputFiles(fx('goodreads.csv'));
  await expect(page.getByText('Import from Goodreads')).toBeVisible();
  await page.getByRole('button', { name: /Import 4 books/ }).click();
  await expect(page.getByText(/Imported: 4 new/)).toBeVisible();

  // Generic CSV goes through the column mapper
  await page.locator('input[type=file]').setInputFiles(fx('hardcover-like.csv'));
  await expect(page.getByText('Match the columns')).toBeVisible();
  await page.getByRole('button', { name: /Preview 2 rows/ }).click();
  await page.getByRole('button', { name: /Import 2 books/ }).click();
  await expect(page.getByText(/Imported: 2 new/)).toBeVisible();

  // Backup download
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save full backup' }).click();
  const file = await dl;
  const backup = JSON.parse(readFileSync((await file.path())!, 'utf8'));
  expect(backup.format).toBe('01-book-app-backup');
  expect(backup.data.books.length).toBe(7);

  // Library + stats
  await page.goto('/#/library');
  await expect(page.getByText('7 of 7 books')).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'library-light.png') });
  await page.goto('/#/me');
  await expect(page.getByText('How you read')).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'me-light.png'), fullPage: true });
  await page.goto('/#/map');
  await expect(page.getByText(/nodes/)).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'map-light.png') });

  // Offline: service worker serves the app shell
  await page.goto('/');
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 }).catch(() => {});
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Currently reading')).toBeVisible();
  await page.goto('/#/events');
  await expect(page.getByText('Love & Books Spring Signing')).toBeVisible();
  await context.setOffline(false);
});

test('dark mode screenshots', async ({ browser }) => {
  const ctx = await browser.newContext({ ...test.info().project.use, colorScheme: 'dark' });
  const page = await ctx.newPage();
  await mockMetadata(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: join(SHOTS, 'home-dark.png') });
  await page.goto('/#/events');
  await expect(page.getByText(/Cali Author Takeover/)).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'events-dark.png') });
  await ctx.close();
});

test('pre-order planner: import, triage, budget, reminders, ordered, offline', async ({ page, context }, info) => {
  page.on('dialog', (d) => d.accept());
  // This flow starts from an empty planner: keep the shipped catalog out of it.
  await context.route(/catalog\/preorders-2027\.json/, (r) => r.fulfill({ status: 404, body: '' }));
  // Deadlines relative to today so the "closing soon" windows stay meaningful.
  const day = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
  };
  const csv = [
    'Book Title,Author Name,Event,Price ($),Special Edition,Signed?,Order Deadline,Order Form,Sold By,Status',
    `Before I Let Go,Kennedy Ryan,BRBF,$25.00,Sprayed edges hardcover,yes,${day(5)},https://example.com/bilg,Author shop,`,
    `Reel,Kennedy Ryan,,$22.50,Paperback,yes,${day(20)},https://example.com/reel,Author shop,`,
    `Summer Breeze Special,Kelly R. Nelson,BRBF; CAT,$30,Special cover,no,${day(60)},,Kelly R. Nelson Storyteller,`,
    `Numbered Hardcover,A.C. Arthur,BRBF,45,Signed numbered,,${day(10)},,Event bookseller,Sold out`,
    `Too Late,Aria Daze,BRBF,18,,,${day(-3)},,,`,
  ].join('\n');
  const file = info.outputPath('event-preorders.csv');
  (await import('node:fs')).writeFileSync(file, csv);

  await page.goto('/');
  await expect(page.getByText('Black Romance Book Fest')).toBeVisible();
  await page.goto('/#/events');
  await page.getByRole('link', { name: /Pre-order planner/ }).click();
  await expect(page.getByText('Nothing to plan yet')).toBeVisible();

  // Import: rows without an event use the chosen one (BRBF)
  await page.getByRole('button', { name: 'Import file' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: 'Black Romance Book Fest' }).click();
  await dlg.getByLabel('Choose a file of items').setInputFiles(file);
  await expect(dlg.getByText(/Match the columns/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Import 5 items' }).click();
  await expect(dlg.getByText('Imported: 5 new, 0 updated')).toBeVisible();
  await dlg.getByRole('button', { name: 'Done' }).click();

  const items = page.getByRole('region', { name: 'Available items' });
  // Open only (default): sold-out and past-deadline items hidden
  await expect(items.getByText('3 of 5 shown')).toBeVisible();
  await expect(items.getByRole('article', { name: 'Too Late' })).toHaveCount(0);
  // Item at two events shows under both when grouped by event
  await expect(items.getByRole('article', { name: 'Summer Breeze Special' })).toHaveCount(2);

  // Group by author
  await page.getByRole('region', { name: 'Filters' }).getByRole('button', { name: 'Author', exact: true }).click();
  await expect(items.getByRole('heading', { name: /Kennedy Ryan/ })).toBeVisible();
  await expect(items.getByRole('heading', { name: /Kelly R\. Nelson/ })).toBeVisible();

  // Closing within 30 days
  await page.getByRole('button', { name: 'Closing ≤30d' }).click();
  await expect(items.getByText('2 of 5 shown')).toBeVisible();
  await page.getByRole('button', { name: 'Want: Before I Let Go' }).click();
  await page.getByRole('button', { name: 'Maybe: Reel' }).click();
  await page.getByRole('button', { name: 'Closing ≤30d' }).click();
  await page.getByRole('button', { name: 'Skip: Summer Breeze Special' }).click();
  await expect(items.getByText('2 of 5 shown')).toBeVisible();

  // Budget per event with a cap
  const brbf = page.getByTestId('budget-BRBF');
  await expect(brbf).toContainText('$25 want');
  await expect(brbf).toContainText('$22.50 maybe');
  await brbf.getByRole('button', { name: 'Set cap' }).click();
  await brbf.getByLabel('Budget cap').fill('40');
  await brbf.getByRole('button', { name: 'Save' }).click();
  await expect(brbf).toContainText('$15 left');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(SHOTS, 'planner-light.png'), fullPage: true });

  // Home flags the wanted item closing this week
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Order deadlines' })).toBeVisible();
  await expect(page.getByText('Before I Let Go')).toBeVisible();

  // Event page lists what's open there
  await page.goto('/#/events');
  await page.getByText('Black Romance Book Fest').click();
  await expect(page.getByRole('heading', { name: 'Available to pre-order (2)' })).toBeVisible();
  await page.getByRole('region', { name: 'Available to pre-order' }).getByRole('link', { name: 'Planner' }).click();

  // Deadline reminders: calendar file with alarms
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Deadline reminders' }).click();
  const ics = readFileSync((await (await dl).path())!, 'utf8');
  expect(ics).toContain('BEGIN:VALARM');
  expect(ics).toContain('Before I Let Go');
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);

  // One tap "I ordered it": creates the book + an ordered pre-order picked up at BRBF
  await page.getByRole('button', { name: 'I ordered Before I Let Go' }).click();
  await expect(brbf).toContainText('$25 ordered');
  await expect(brbf).toContainText('$15 left');
  await items.getByRole('article', { name: 'Before I Let Go' }).getByRole('link', { name: 'Ordered' }).click();
  await expect(page.getByRole('heading', { name: 'Before I Let Go' })).toBeVisible();
  await expect(page.getByText('Pick up at Black Romance Book Fest')).toBeVisible();
  await expect(page.getByText(/Author shop/).first()).toBeVisible();

  // Author page shows what's available from them
  await page.getByRole('link', { name: 'Kennedy Ryan' }).first().click();
  await expect(page.getByRole('region', { name: 'Available at events' }).getByText('Reel')).toBeVisible();

  // Offline: the planner still opens with its data
  await page.goto('/');
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 }).catch(() => {});
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 });
  await context.setOffline(true);
  await page.goto('/#/events/planner');
  await expect(page.getByRole('heading', { name: 'Pre-order planner' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Reel' })).toBeVisible();
  await context.setOffline(false);
});

test('shipped 2027 order-form catalog: loads, filters, pages, merch orders', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Black Romance Book Fest')).toBeVisible();
  await page.goto('/#/events');
  await expect(page.getByRole('link', { name: /Pre-order planner/ })).toContainText(/2[0-9]{3} available/, { timeout: 20000 });
  await page.getByRole('link', { name: /Pre-order planner/ }).click();

  const filters = page.getByRole('region', { name: 'Filters' });
  const items = page.getByRole('region', { name: 'Available items' });
  await expect(filters.getByRole('button', { name: 'Books 1891' })).toBeVisible();
  await expect(filters.getByRole('button', { name: 'Bundles 336' })).toBeVisible();
  await expect(filters.getByRole('button', { name: 'Merch 233' })).toBeVisible();
  // Thousands of items render a page at a time
  await expect(items.getByRole('article')).toHaveCount(60);
  await items.getByRole('button', { name: /Show more/ }).click();
  await expect(items.getByRole('article')).toHaveCount(180);

  // Same book at two events: one entry per event's order form, each with its own deadline
  await page.getByLabel('Search items').fill('Between A Soul Tie');
  await expect(items.getByRole('article', { name: 'Between A Soul Tie' })).toHaveCount(2);
  await expect(items.getByText(/Order by Feb 21/)).toBeVisible();
  await expect(items.getByText(/Order by Apr 12/)).toBeVisible();
  // Each event's entry opens that event's order form
  const soulTie = items.getByRole('article', { name: 'Between A Soul Tie' });
  await expect(soulTie.filter({ hasText: 'Feb 21' }).getByRole('link', { name: 'Order form for Between A Soul Tie' })).toHaveAttribute('href', 'https://beventi.co/orderform/heitx9uhqr');
  await expect(soulTie.filter({ hasText: 'Apr 12' }).getByRole('link', { name: 'Order form for Between A Soul Tie' })).toHaveAttribute('href', 'https://beventi.co/orderform/ux8xmux6zq');
  // Seller "A.Blossom" is the BRBF lineup's "A. Blossom"
  await filters.getByRole('button', { name: 'Author', exact: true }).click();
  await expect(items.getByRole('heading', { name: /A\. Blossom/ })).toBeVisible();
  await filters.getByRole('button', { name: 'Event', exact: true }).click();

  // Books only hides merch; merch shows its price range and orders without creating a book
  await page.getByLabel('Search items').fill('Leak it tshirt');
  await expect(items.getByRole('article', { name: 'Leak it tshirt' })).toHaveCount(2);
  await expect(items.getByText('$35').first()).toBeVisible();
  await filters.getByRole('button', { name: 'Merch 233' }).click();
  await expect(items.getByRole('article', { name: 'Leak it tshirt' })).toHaveCount(0);
  await filters.getByRole('button', { name: 'Merch 233' }).click();
  await items.getByRole('button', { name: 'I ordered Leak it tshirt' }).first().click();
  await expect(items.getByRole('button', { name: 'Ordered: Leak it tshirt' })).toBeVisible();
  await expect(page.getByTestId('budget-LBH')).toContainText('$35 ordered');

  // Column-style sorting: tap Price, tap again for high to low; the choice sticks after a reload
  await page.getByLabel('Search items').fill('');
  const sort = page.getByRole('group', { name: 'Sort' });
  await sort.getByRole('button', { name: 'Sort by Price' }).click();
  await expect(sort.getByRole('button', { name: 'Sort by Price, ascending' })).toBeVisible();
  await sort.getByRole('button', { name: 'Sort by Price, ascending' }).click();
  await expect(sort.getByRole('button', { name: 'Sort by Price, descending' })).toBeVisible();
  await filters.getByRole('button', { name: 'None', exact: true }).click();
  await expect(items.getByRole('article').first()).toContainText('$999');
  await page.reload();
  await expect(page.getByRole('group', { name: 'Sort' }).getByRole('button', { name: 'Sort by Price, descending' })).toBeVisible();
  await expect(items.getByRole('article').first()).toContainText('$999');

  // Track picks: Want / Maybe land on My list with totals and the next deadline
  await page.getByLabel('Search items').fill('Between A Soul Tie');
  // Love-In-Books form (Feb 21) for the want, BRBF form (Apr 12) for the maybe
  await items.getByRole('article', { name: 'Between A Soul Tie' }).filter({ hasText: 'Feb 21' }).getByRole('button', { name: 'Want: Between A Soul Tie' }).click();
  await page.getByLabel('Search items').fill('Bodyguard My Heart');
  await items.getByRole('article', { name: 'Bodyguard My Heart' }).filter({ hasText: 'Apr 12' }).getByRole('button', { name: 'Maybe: Bodyguard My Heart' }).click();
  await page.getByLabel('Search items').fill('');
  await page.getByRole('tab', { name: /My list 3/ }).click();
  await expect(page).toHaveURL(/view=mine/);
  const mine = page.getByRole('region', { name: 'My list' });
  await expect(mine.getByRole('heading', { name: /^Want/ })).toContainText('1 · $20');
  await expect(mine.getByRole('heading', { name: /^Maybe/ })).toContainText('1 · $21');
  await expect(mine.getByRole('heading', { name: /^Ordered/ })).toContainText('1 · $35');
  await expect(mine.getByLabel('Next deadline')).toContainText('Between A Soul Tie');
  await expect(mine.getByRole('link', { name: 'Order now: Between A Soul Tie' })).toHaveAttribute('href', 'https://beventi.co/orderform/heitx9uhqr');
  await page.screenshot({ path: join(SHOTS, 'planner-mylist-light.png'), fullPage: true });
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Share list' }).click();
  const csv = readFileSync((await (await dl).path())!, 'utf8');
  expect(csv.split('\r\n')[0]).toBe('List,Title,Author,Event,Kind,Format / edition,Signed,Price,Order by,Seller,Order link');
  expect(csv).toContain('Want,Between A Soul Tie,A. Blossom,Love-In-Books Hollywood');
  expect(csv).toContain('Ordered,Leak it tshirt');
  // Home points straight at her list
  await page.goto('/');
  await page.goto('/#/events');
  await expect(page.getByRole('link', { name: /Pre-order planner/ })).toContainText('3 on your list');
  await page.goto('/#/events/planner');
  await page.getByRole('tab', { name: /Browse/ }).click();
  await page.getByLabel('Search items').fill('');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(SHOTS, 'planner-catalog-light.png') });
  await page.goto('/#/library');
  await expect(page.getByText(/0 of 0 books|No books yet|Your shelves are empty/).first()).toBeVisible();

  // Event and author pages show what's open there
  await page.goto('/#/events');
  await page.getByText('Black Romance Book Fest').click();
  await expect(page.getByRole('heading', { name: /Available to pre-order \(1[0-9]{3}\)/ })).toBeVisible();
});
