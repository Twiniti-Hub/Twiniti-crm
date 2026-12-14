/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_URL_US?: string;
  readonly VITE_APP_URL_EU?: string;
  readonly VITE_APP_URL_UK?: string;
  readonly VITE_ENVIRONMENT_LABEL?: string;
  readonly VITE_GOOGLE_ANALYTICS_ID?: string;
  readonly VITE_MICROSOFT_CLARITY_ID?: string;
  readonly VITE_APP_SIGNUP_URL?: string;
  readonly Google_Analytics?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
