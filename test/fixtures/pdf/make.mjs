// Recreates the two PDFs printed by Chromium. Needs Playwright and a Japanese font. All content is fictional.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const {chromium} = createRequire(import.meta.url)('playwright');
const style = `<style>body{font:12pt sans-serif;line-height:1.5}h1{font-size:22pt}h2{font-size:16pt}
.two{columns:2;column-gap:30px;text-align:justify}.new{break-before:page}td,th{padding:4px 24px 4px 0;text-align:left}</style>`;
const docs = {
  'supplier-agreement.pdf': `<h1>Supplier agreement (fictional)</h1>
<h2>Delivery</h2><p>Northwind delivers roasted coffee to the Lisbon warehouse every second Tuesday. If a delivery is more than five working days late, the buyer may cancel that order without paying a fee.</p>
<h2>Prices</h2><table><tr><th>Product</th><th>Price per kg</th><th>Minimum order</th></tr>
<tr><td>House blend</td><td>14.50 EUR</td><td>20 kg</td></tr><tr><td>Decaf</td><td>17.25 EUR</td><td>10 kg</td></tr></table>
<h2 class="new">Ending the agreement</h2><div class="two"><p>Either side may end this agreement with ninety days of written notice. The notice must be sent by registered mail to the address on the first page.</p>
<p>Unpaid invoices remain due after the agreement ends. The supplier collects its grinders within thirty days and pays for their transport.</p></div>`,
  '出張旅費規程.pdf': `<h1>出張旅費規程（架空の会社）</h1><h2>宿泊費</h2><p>国内出張の宿泊費は一泊につき12,000円を上限として実費を支給する。上限を超える場合は、出発の前日までに所属部長の承認を得なければならない。なお、親族の家に宿泊した場合は一泊につき3,000円を支給する。</p>
<h2 class="new">日当</h2><p>日当は、国内出張では一日2,500円、海外出張では一日6,000円とする。移動だけの日は半額とする。</p>`,
};
const browser = await chromium.launch();
for (const [name, html] of Object.entries(docs)) {
  const page = await browser.newPage();
  await page.setContent(`<meta charset="utf-8">${style}${html}`);
  await page.pdf({path: fileURLToPath(new URL(encodeURIComponent(name), import.meta.url)), format: 'A4', margin: {top: '20mm', bottom: '20mm', left: '20mm', right: '20mm'}});
}
await browser.close();
