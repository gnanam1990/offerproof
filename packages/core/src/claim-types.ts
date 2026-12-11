/** The fixed list of things Offerproof can check. A claim outside this list is dropped at extraction. */
export const CLAIM_TYPES = [
  'COMPANY_EXISTS',
  'COMPANY_NUMBER_MATCHES_NAME',
  'COMPANY_ACTIVE',
  'COMPANY_ADDRESS_MATCHES',
  'SENDER_DOMAIN_BELONGS_TO_COMPANY',
  'SENDER_DOMAIN_AGE',
  'SENDER_EMAIL_DELIVERABLE',
  'COMPANY_NOT_SANCTIONED',
  'COMPANY_HAS_PUBLIC_PRESENCE',
  'RECRUITER_ACCOUNT_EXISTS',
  'OFFER_ASKS_FOR_PAYMENT',
  'EMPLOYER_EXISTED_IN_PERIOD',
  'CONTRIBUTED_TO_REPO',
  'CONTROLS_GITHUB_ACCOUNT',
  'REFEREE_CONFIRMS_PERIOD',
] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

/**
 * Claims about the candidate's own history. A lookup for one of these needs a live consent that names the type;
 * the database enforces it (see the lookups trigger in the first migration).
 */
export const PERSON_CLAIM_TYPES = [
  'EMPLOYER_EXISTED_IN_PERIOD',
  'CONTRIBUTED_TO_REPO',
  'CONTROLS_GITHUB_ACCOUNT',
  'REFEREE_CONFIRMS_PERIOD',
] as const satisfies readonly ClaimType[];
export type PersonClaimType = (typeof PERSON_CLAIM_TYPES)[number];

/** Claims decided from the document text alone. They never cause a paid lookup. */
export const RULE_ONLY_CLAIM_TYPES = ['OFFER_ASKS_FOR_PAYMENT'] as const satisfies readonly ClaimType[];

export const isClaimType = (value: string): value is ClaimType => (CLAIM_TYPES as readonly string[]).includes(value);
export const isPersonClaimType = (type: ClaimType): type is PersonClaimType =>
  (PERSON_CLAIM_TYPES as readonly string[]).includes(type);
export const isRuleOnlyClaimType = (type: ClaimType): boolean =>
  (RULE_ONLY_CLAIM_TYPES as readonly string[]).includes(type);

/** The only words a result may use. There is no overall score. */
export const VERDICTS = ['SUPPORTED', 'CONTRADICTED', 'UNVERIFIABLE', 'NOT_CHECKED'] as const;
export type Verdict = (typeof VERDICTS)[number];
