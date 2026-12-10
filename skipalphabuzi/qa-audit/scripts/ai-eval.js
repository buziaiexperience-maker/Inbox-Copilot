// Deterministic evaluation of the rules-based classifiers against auditor-labeled samples.
// Labels were assigned by the auditor and are flagged for human review (see AI evaluation report).
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync('/tmp/sab-eval-'); process.env.DEMO = '0';
const { rulesClassify } = await import('../../src/outreach.js');
const { classify } = await import('../../src/industries.js');
const { domainOf, normName } = await import('../../src/discovery.js');
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../eval/${f}`, import.meta.url)));
// The product only has 5 classes; map richer labels onto the class the product SHOULD choose.
const productClass = { pricing_question: 'positive', referral: 'neutral', objection_timing: 'neutral', objection_budget: 'negative', objection: 'negative', info_request: 'neutral' };
let ok = 0, rich = 0; const bad = [];
const replies = load('replies.json');
for (const [text, label] of replies) {
  const got = rulesClassify(text).classification;
  const want = productClass[label] || label;
  if (got === want) ok++; else bad.push(`  "${text}" -> got ${got}, expected ${want} (${label})`);
  if (got === label) rich++;
}
console.log(`REPLY CLASSIFIER (rules engine): ${ok}/${replies.length} correct on product classes (${Math.round(ok / replies.length * 100)}%); ${rich}/${replies.length} on the richer intent taxonomy`);
console.log(bad.join('\n'));
const harmful = replies.filter(([t, l]) => ['unsubscribe', 'negative'].includes(productClass[l] || l) && rulesClassify(t).classification === 'positive');
console.log(`Opt-out/decline replies classified POSITIVE (harmful): ${harmful.length}`); harmful.forEach(([t]) => console.log(`  "${t}"`));
const missedUnsub = replies.filter(([t, l]) => l === 'unsubscribe' && rulesClassify(t).classification !== 'unsubscribe');
console.log(`Unsubscribe requests not recognised: ${missedUnsub.length}/${replies.filter(([, l]) => l === 'unsubscribe').length}`); missedUnsub.forEach(([t]) => console.log(`  "${t}" -> ${rulesClassify(t).classification}`));

let iok = 0; const ibad = [];
const biz = load('businesses.json');
for (const [input, label] of biz) {
  const r = classify(input); const want = [].concat(label);
  if (want.includes(r.industry)) iok++; else ibad.push(`  ${JSON.stringify(input)} -> ${r.industry}/${r.subindustry} (${r.basis}), expected ${want.join('|')}`);
}
console.log(`\nINDUSTRY CLASSIFIER: ${iok}/${biz.length} correct (${Math.round(iok / biz.length * 100)}%)`); console.log(ibad.join('\n'));

console.log('\nDEDUPE DOMAIN KEY (businesses sharing these keys are merged into ONE record):');
for (const u of ['https://www.facebook.com/joesplumbing', 'https://facebook.com/smilebrightdental', 'https://www.instagram.com/a_salon', 'https://sites.google.com/view/acme', 'https://linktr.ee/bakery', 'https://www.sportclips.com/nc/raleigh-north', 'https://www.sportclips.com/nc/garner'])
  console.log(`  ${u} -> ${domainOf(u)}`);
console.log(`  normName("The Plumbing Co.") = "${normName('The Plumbing Co.')}"; normName("Plumbing") = "${normName('Plumbing')}"`);
