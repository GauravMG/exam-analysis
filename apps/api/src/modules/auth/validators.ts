import { z } from 'zod';

const COMMON_PASSWORDS = new Set(
  'password password1 password123 12345678 123456789 1234567890 qwerty123 qwertyuiop iloveyou1 admin123 welcome1 welcome123 abc12345 abcd1234 letmein1 monkey123 dragon123 football1 baseball1 sunshine1 princess1 passw0rd p@ssw0rd 11111111 00000000 asdf1234 zxcvbnm1 india123 india@123 test1234 qwerty12 1q2w3e4r 1qaz2wsx superman1 trustno1 master123 hello123 freedom1 whatever1 computer1 internet1 samsung1 mustang1 shadow123 michael1 charlie1 jordan23 pakistan1 changeme1'.split(
    ' ',
  ),
);

export const nameSchema = (label: string) =>
  z
    .string({ required_error: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`)
    .max(50, `${label} must be at most 50 characters.`)
    .regex(/^[\p{L}][\p{L} .'-]*$/u, `${label} may contain only letters, spaces, . ' and -.`);

export const emailSchema = z
  .string({ required_error: 'Email is required.' })
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long.')
  .email('Enter a valid email address.');

/** Normalises Indian/E.164 mobile numbers (PRD §5.3). Returns null if invalid. */
export function normalizeMobile(input: string, defaultCountry = '+91'): string | null {
  const cleaned = input.trim().replace(/[\s\-().]/g, '');
  if (cleaned.startsWith('+')) {
    if (defaultCountry === '+91' && cleaned.startsWith('+91')) {
      return /^\+91[6-9]\d{9}$/.test(cleaned) ? cleaned : null;
    }
    return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
  }
  let digits = cleaned;
  if (/^0\d{10}$/.test(digits)) digits = digits.slice(1);
  if (/^91[6-9]\d{9}$/.test(digits)) digits = digits.slice(2);
  if (defaultCountry === '+91') return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
  return /^\d{6,14}$/.test(digits) ? `${defaultCountry}${digits}` : null;
}

export const mobileSchema = z
  .string({ required_error: 'Mobile number is required.' })
  .trim()
  .min(1, 'Mobile number is required.')
  .transform((v, ctx) => {
    const n = normalizeMobile(v);
    if (!n) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid 10-digit mobile number.' });
      return z.NEVER;
    }
    return n;
  });

export function passwordIssues(password: string, ctx: { email?: string; mobile?: string } = {}): string[] {
  const issues: string[] = [];
  if (password.length < 8) issues.push('Password must be at least 8 characters.');
  if (password.length > 128) issues.push('Password must be at most 128 characters.');
  if (!/[A-Za-z]/.test(password)) issues.push('Password must contain at least one letter.');
  if (!/\d/.test(password)) issues.push('Password must contain at least one number.');
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) issues.push('This password is too common. Choose a less predictable password.');
  if (ctx.email && lower === ctx.email.toLowerCase()) issues.push('Password must not be your email address.');
  if (ctx.mobile && (password === ctx.mobile || password === ctx.mobile.replace(/^\+91/, ''))) issues.push('Password must not be your mobile number.');
  return issues;
}

export const newPasswordSchema = z
  .object({ password: z.string().max(200), confirmPassword: z.string().max(200) })
  .superRefine((v, ctx) => {
    for (const msg of passwordIssues(v.password)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['password'], message: msg });
    if (v.password !== v.confirmPassword) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['confirmPassword'], message: 'Passwords do not match.' });
  });

export const registerSchema = z.object({
  firstName: nameSchema('First name'),
  lastName: z
    .string()
    .trim()
    .max(50, 'Last name must be at most 50 characters.')
    .refine((v) => v === '' || /^[\p{L}][\p{L} .'-]*$/u.test(v), "Last name may contain only letters, spaces, . ' and -.")
    .optional()
    .transform((v) => (v ? v : null)),
  email: emailSchema,
  mobile: mobileSchema,
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'You must accept the Terms and Privacy Policy.' }) }),
});

export const maskEmail = (email: string) => {
  const [local, domain] = email.split('@');
  const [dName, ...tld] = domain.split('.');
  return `${local.slice(0, 1)}***@${dName.slice(0, 1)}***.${tld.join('.')}`;
};
