import { expect, test } from 'vitest';
import { CLAIM_TYPES, isPersonClaimType, isRuleOnlyClaimType, PERSON_CLAIM_TYPES, VERDICTS } from '../src/index.js';

test('the claim type list is the fixed v1 list, without duplicates', () => {
  expect(new Set(CLAIM_TYPES).size).toBe(CLAIM_TYPES.length);
  expect(CLAIM_TYPES).toHaveLength(15);
});

test('claims about the candidate are person claims; claims about a company are not', () => {
  expect([...PERSON_CLAIM_TYPES].sort()).toEqual(
    ['CONTRIBUTED_TO_REPO', 'CONTROLS_GITHUB_ACCOUNT', 'EMPLOYER_EXISTED_IN_PERIOD', 'REFEREE_CONFIRMS_PERIOD'].sort(),
  );
  expect(isPersonClaimType('CONTRIBUTED_TO_REPO')).toBe(true);
  expect(isPersonClaimType('COMPANY_EXISTS')).toBe(false);
});

test('only the payment-request claim is decided without a lookup', () => {
  expect(CLAIM_TYPES.filter(isRuleOnlyClaimType)).toEqual(['OFFER_ASKS_FOR_PAYMENT']);
});

test('the verdict vocabulary is fixed', () => {
  expect(VERDICTS).toEqual(['SUPPORTED', 'CONTRADICTED', 'UNVERIFIABLE', 'NOT_CHECKED']);
});
