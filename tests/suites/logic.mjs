/**
 * Three-valued logic suite: explicit TRUE / FALSE / UNKNOWN conditions,
 * strict age validation, boolean-only possession, and context separation.
 * Unknown must never silently become false.
 */
import {
  rules, applies, parseAge, conditionStates, checkDemand, evaluateRequirements,
  GUIDED_DEMO_CONTEXT, ORDINARY_USER_CONTEXT, compareFields, CONTEXT_BOOLEANS,
} from '../../lib/civic/engine.mjs';

export function run(add) {
  // Strict age validation: everything invalid is UNKNOWN (null), never 0 or 28.
  const ageCases = [
    ['', null], [' ', null], ['  ', null], ['28.5', null], ['-3', null], ['abc', null],
    ['121', null], ['1e2', null], ['0x1C', null], [null, null], [undefined, null],
    [true, null], [{}, null], ['০', 0], ['০৬', 6], ['২৮', 28], ['28', 28], [5, 5], ['05', 5], ['120', 120],
  ];
  for (const [input, expected] of ageCases) {
    add(`LOG-AGE-${JSON.stringify(input)}`, 'three-valued age validation', expected, parseAge(input),
      'invalid ages are UNKNOWN, never coerced to 0 or a default');
  }

  // Unknown conditions never become false.
  const r13 = rules.find((r) => r.id === 'R13');
  const r07 = rules.find((r) => r.id === 'R07');
  add('LOG-UNK-01', 'three-valued conditions', null, applies(r13, {}), 'lost=undefined must stay UNKNOWN');
  add('LOG-UNK-02', 'three-valued conditions', null, applies(r13, { lost: undefined }), 'lost=undefined must stay UNKNOWN');
  add('LOG-UNK-03', 'three-valued conditions', null, applies(r07, {}), 'notLost with unknown lost must stay UNKNOWN');
  add('LOG-UNK-04', 'three-valued conditions', null, applies(r13, { lost: 'yes' }), 'a string is never accepted as a boolean');
  add('LOG-UNK-05', 'three-valued conditions', null, applies(r13, { lost: 1 }), 'a number is never accepted as a boolean');
  add('LOG-UNK-06', 'three-valued conditions', true, applies(r13, { lost: true }), 'explicit TRUE');
  add('LOG-UNK-07', 'three-valued conditions', false, applies(r13, { lost: false }), 'explicit FALSE');
  add('LOG-UNK-08', 'three-valued conditions', null, applies(r13, ORDINARY_USER_CONTEXT), 'ordinary user context keeps conditions UNKNOWN');

  // conditionStates surface every state explicitly.
  const emptyStates = conditionStates({});
  add('LOG-STATE-01', 'three-valued conditions', true,
    CONTEXT_BOOLEANS.every((k) => emptyStates[k] === 'UNKNOWN') && emptyStates.age === 'UNKNOWN',
    'empty context reports every condition as UNKNOWN');
  const guidedStates = conditionStates(GUIDED_DEMO_CONTEXT);
  add('LOG-STATE-02', 'three-valued conditions', true,
    CONTEXT_BOOLEANS.filter((k) => k !== 'govEmployee').every((k) => guidedStates[k] === 'FALSE') && guidedStates.age === '28',
    'guided sample context states every value explicitly');
  add('LOG-STATE-03', 'three-valued conditions', true, conditionStates({ lost: 'yes' }).lost === 'UNKNOWN',
    'string values are reported as UNKNOWN, not coerced');
  add('LOG-STATE-04', 'three-valued conditions', true, conditionStates({ age: '২৮' }).age === '28',
    'Bengali numerals are normalized before validation');

  // Possession requires an explicit boolean (condition set so the rule applies).
  const offlineContext = { ...GUIDED_DEMO_CONTEXT, offline: true };
  const withTruthyString = evaluateRequirements(offlineContext, { receipt: 'yes' }).find((r) => r.id === 'R02');
  const withTrue = evaluateRequirements(offlineContext, { receipt: true }).find((r) => r.id === 'R02');
  add('LOG-POS-01', 'boolean-only possession', 'Missing information', withTruthyString.status,
    'a truthy string is not possession');
  add('LOG-POS-02', 'boolean-only possession', 'Requirement satisfied', withTrue.status,
    'explicit true is possession');

  // checkDemand surfaces the tri-state instead of assuming it.
  const demand = checkDemand('Original GD for lost passport', {});
  add('LOG-CHECK-01', 'three-valued demand check', 'Conditionally supported', demand.status,
    'status strings stay stable for the historical benchmark');
  add('LOG-CHECK-02', 'three-valued demand check', 'UNKNOWN', demand.conditionState,
    'unknown condition state is explicit in the response');
  add('LOG-CHECK-03', 'three-valued demand check', true, Array.isArray(demand.unknownConditions) && demand.unknownConditions.includes('lost'),
    'unknown conditions are listed for the caller');
  const guidedDemand = checkDemand('Original GD for lost passport', GUIDED_DEMO_CONTEXT);
  add('LOG-CHECK-04', 'three-valued demand check', 'FALSE', guidedDemand.conditionState, 'guided context states the condition');

  // Field comparison stays conservative: only name and DOB, never document
  // numbers, and no fuzzy identity equivalence.
  const cmp = compareFields({ name: 'A', dob: '1998-04-12', nid: '123' }, { name: 'A', dob: '1998-04-12', nid: '456' }, true);
  add('LOG-CMP-01', 'conservative field comparison', true,
    cmp.length === 2 && cmp.every((f) => ['name', 'dob'].includes(f.field)) && cmp.every((f) => f.status === 'Consistent'),
    'document numbers are never compared as identity');

  // Context separation is structural, not cosmetic.
  add('LOG-CTX-01', 'context separation', true, GUIDED_DEMO_CONTEXT !== ORDINARY_USER_CONTEXT && ORDINARY_USER_CONTEXT.age === '',
    'guided and ordinary contexts are separate definitions');
  add('LOG-CTX-02', 'context separation', true, applies(rules.find((r) => r.id === 'R03'), ORDINARY_USER_CONTEXT) === null,
    'ordinary users start with an UNKNOWN age boundary');
}
