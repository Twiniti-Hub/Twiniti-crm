const PRODUCTION_SIGN_UP_URL = "https://loop.twiniti.ai/sign-up";

export function resolveSignUpUrl(rawSignupUrl?: string): string {
  const candidate =
    arguments.length > 0 ? rawSignupUrl : import.meta.env?.VITE_APP_SIGNUP_URL;
  const configured = candidate?.trim();
  return configured || PRODUCTION_SIGN_UP_URL;
}