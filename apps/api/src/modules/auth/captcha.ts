/**
 * CAPTCHA hook (PRD §7.2). MVP uses a no-op verifier; set `auth.captchaProvider`
 * and implement a provider (e.g. Turnstile/reCAPTCHA) to enable later.
 */
export interface CaptchaVerifier {
  verify(token: string | undefined, ip: string | undefined): Promise<boolean>;
}

export const noopCaptcha: CaptchaVerifier = { verify: async () => true };
export let captcha: CaptchaVerifier = noopCaptcha;
export const setCaptchaVerifier = (v: CaptchaVerifier) => {
  captcha = v;
};
