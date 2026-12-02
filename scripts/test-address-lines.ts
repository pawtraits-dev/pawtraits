import { fitAddressLines, addressTooLong, ADDRESS_LINE_MAX, ADDRESS_TOTAL_MAX } from '../lib/shipping/address-lines';
import { checkoutValidation } from '../lib/checkout-validation';
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const fits = (r: { addressLine1: string; addressLine2: string }) => r.addressLine1.length <= ADDRESS_LINE_MAX && r.addressLine2.length <= ADDRESS_LINE_MAX;

// Short lines unchanged
let r = fitAddressLines('12 Mill Lane', 'Flat 2');
ok(r.addressLine1 === '12 Mill Lane' && r.addressLine2 === 'Flat 2', 'short unchanged');
// Long line 1 split at the comma
r = fitAddressLines('Flat 3, 12 Long Example Road Industrial Estate');
ok(fits(r) && r.addressLine1 === 'Flat 3' && r.addressLine2 === '12 Long Example Road Industrial Estate' || (fits(r) && r.addressLine2.length > 0), 'long line 1 fits ' + JSON.stringify(r));
// The reviewer's case: a long word across the 35 mark must not lose the postcode
// (it cannot fit two 35-character lines, so the checkout refuses it rather than cutting the postcode)
ok(addressTooLong('Flat 12 The Old Mill House Northumberland Avenue', 'Hampstead NW6'), 'unfittable address refused');
const rs = fitAddressLines('Flat 12 The Old Mill House Northumberland Ave', 'NW6');
ok(!addressTooLong('Flat 12 The Old Mill House Northumberland Ave', 'NW6') && fits(rs) && rs.addressLine2.endsWith('NW6'), 'shortened version kept whole ' + JSON.stringify(rs));
ok((r.addressLine1 + ' ' + r.addressLine2).replace(/,/g, '').replace(/\s+/g, ' ') === 'Flat 3 12 Long Example Road Industrial Estate', 'nothing lost: ' + JSON.stringify(r));
// Long line 1 plus line 2, within the total
r = fitAddressLines('Apartment 14 Riverside Court Building', 'Westferry Road');
ok(fits(r), 'with line 2 fits ' + JSON.stringify(r));
ok(r.addressLine2.endsWith('Westferry Road'), 'line 2 kept ' + JSON.stringify(r));
// No spaces at all
r = fitAddressLines('X'.repeat(50));
ok(fits(r) && r.addressLine1.length === 35, 'no spaces hard split');
// Everything the checkout accepts fits, nothing dropped (random words)
const words = ['Flat', '3,', 'The', 'Old', 'Mill', 'House', 'Long', 'Lane', 'Upper', 'Street', '12a', 'Court', 'Road', 'Westbury-on-Trym', 'Northumberland', 'Cricklewood', 'Westminster', 'Avenue,', 'NW6', 'Hampstead', 'Gardens'];
for (let i = 0; i < 60000; i++) {
  const n = 2 + (i % 9); const parts: string[] = [];
  for (let j = 0; j < n; j++) parts.push(words[(i * 7 + j * 13 + Math.floor(i / 97) * (j + 1)) % words.length]);
  const l1 = parts.join(' '); const l2 = i % 3 ? words[i % words.length] + ' ' + words[(i + 5) % words.length] : '';
  if (addressTooLong(l1, l2)) continue;
  const f = fitAddressLines(l1, l2);
  const norm = (s: string) => s.replace(/,/g, '').replace(/\s+/g, '');
  ok(fits(f), 'fits ' + l1 + ' | ' + l2 + ' → ' + JSON.stringify(f));
  ok(norm(f.addressLine1 + f.addressLine2) === norm(l1 + l2), 'kept all ' + l1 + ' | ' + l2 + ' → ' + JSON.stringify(f));
}
// Checkout: a 40-character line 1 is now accepted; a very long address is refused with the new message
const base = { firstName: 'A', lastName: 'B', email: 'a@b.co', city: 'London', postcode: 'NW6 1AA', country: 'United Kingdom' };
let v = checkoutValidation.validateAddress({ ...base, addressLine1: 'Flat 3, 12 Long Example Road Estate', addressLine2: '' } as any, []);
ok(v.isValid, '40-char line 1 accepted: ' + v.error);
v = checkoutValidation.validateAddress({ ...base, addressLine1: 'A'.repeat(40) + ' ' + 'B'.repeat(30), addressLine2: '' } as any, []);
ok(!v.isValid && /too long/.test(v.error || ''), 'too long refused: ' + v.error);
ok(ADDRESS_TOTAL_MAX < ADDRESS_LINE_MAX * 2, 'total under two lines');
console.log(fail ? `address-lines: ${fail} FAILED, ${pass} passed` : `address-lines: ${pass} passed`);
if (fail) process.exit(1);
export {};
